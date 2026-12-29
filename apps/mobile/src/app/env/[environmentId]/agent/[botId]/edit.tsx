import { avatarOf, colorName, lookOf, palette, shapeName } from "@chef/avatars";
import {
  type AgentAvatarId,
  avatarEyes,
  avatarPresetIds,
  avatarShapes,
  type Bot,
  botAvatar,
} from "@chef/domain";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";

import { modelLabel, traitsText, useModels } from "../../../../../model/models";
import { useRemote, useSend } from "../../../../../model/remote";
import { liveProjects, useEnvironment } from "../../../../../model/use-environments";
import {
  AvatarOptionView,
  AvatarSheetView,
  ColorOptionView,
  EditAgentView,
  MissingAgentView,
} from "../../../../../screens/env/environmentId/agent/botId/edit-view";
import { AvatarImage } from "../../../../../ui/avatar";
import { ModelSheet } from "../../../../../ui/model-sheet";
import { MultiPickSheet } from "../../../../../ui/pick-sheet";
import { goBack } from "../../../../../ui/screen";
import { toast } from "../../../../../ui/toast";

type Draft = Pick<
  Bot,
  | "name"
  | "title"
  | "description"
  | "instructions"
  | "model"
  | "effort"
  | "approvalMode"
  | "availability"
  | "skills"
  | "mcpServers"
> & { readonly avatar: AgentAvatarId };

const any = <Item,>(items: ReadonlyArray<Item>, fallback: Item): Item =>
  items[Math.floor(Math.random() * items.length)] ?? fallback;

const randomAvatar = (): AgentAvatarId => any(avatarPresetIds, "fox");

const blank = (): Draft => ({
  name: "",
  title: "",
  description: "",
  instructions: "",
  model: null,
  effort: null,
  approvalMode: "auto",
  availability: { type: "everywhere" },
  skills: { type: "all" },
  mcpServers: [],
  avatar: randomAvatar(),
});

function AvatarSheet({
  open,
  avatar,
  onClose,
  onChange,
}: {
  readonly open: boolean;
  readonly avatar: AgentAvatarId;
  readonly onClose: () => void;
  readonly onChange: (avatar: AgentAvatarId) => void;
}) {
  const look = lookOf(avatar);

  return (
    <AvatarSheetView
      open={open}
      avatar={<AvatarImage avatar={avatar} size={120} />}
      onRandom={() =>
        onChange(
          avatarOf({
            shape: any(avatarShapes, "circle"),
            color: any(palette, { name: "", color: look.color }).color,
            eyes: any(avatarEyes, "round"),
          }),
        )
      }
      onClose={onClose}
      shapes={avatarShapes.map((shape) => (
        <AvatarOptionView
          key={shape}
          label={shapeName(shape)}
          chosen={look.shape === shape}
          onPick={() => onChange(avatarOf({ ...look, shape }))}
        >
          <AvatarImage avatar={avatarOf({ ...look, shape })} size={46} />
        </AvatarOptionView>
      ))}
      colors={palette.map(({ color }) => (
        <ColorOptionView
          key={color}
          label={colorName(color)}
          color={color}
          chosen={look.color === color}
          onPick={() => onChange(avatarOf({ ...look, color }))}
        />
      ))}
      eyes={avatarEyes.map((eyes) => (
        <AvatarOptionView
          key={eyes}
          label={eyes}
          chosen={look.eyes === eyes}
          onPick={() => onChange(avatarOf({ ...look, eyes }))}
        >
          <AvatarImage avatar={avatarOf({ ...look, eyes })} size={46} />
        </AvatarOptionView>
      ))}
    />
  );
}

export default function EditAgentScreen() {
  const params = useLocalSearchParams<{ environmentId: string; botId: string }>();
  const environment = useEnvironment(params.environmentId);
  const snapshot = environment?.snapshot ?? null;
  const creating = params.botId === "new";
  const bot = snapshot?.bots.find((entry) => entry.id === params.botId);
  const [draft, setDraft] = useState<Draft>(() =>
    bot ? { ...bot, avatar: botAvatar(bot) } : blank(),
  );

  const [sheet, setSheet] = useState<
    "avatar" | "model" | "projects" | "skills" | "connectors" | null
  >(null);

  const catalog = useModels(environment);
  const skills = useRemote(
    environment?.key,
    { type: "list-skills", scope: { type: "all-projects" } },
    "skills",
  );

  const { busy, send } = useSend(environment?.key);
  const change = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }));

  if (!environment || (!creating && !bot)) return <MissingAgentView />;

  const projects = liveProjects(snapshot);
  const installed = (skills.value?.skills ?? []).map((skill) => skill.name);
  const pickedSkills =
    draft.skills.type === "all"
      ? installed
      : draft.skills.type === "none"
        ? []
        : draft.skills.names;

  const pickedProjects =
    draft.availability.type === "everywhere"
      ? projects.map((project) => project.id)
      : draft.availability.type === "outside-projects"
        ? []
        : draft.availability.projectIds;

  const covers = (picked: ReadonlyArray<string>, all: ReadonlyArray<string>) =>
    all.every((entry) => picked.includes(entry));

  const save = async () => {
    const fields = {
      name: draft.name.trim(),
      title: draft.title.trim(),
      description: draft.description.trim(),
      instructions: draft.instructions.trim(),
      avatar: draft.avatar,
      model: draft.model,
      effort: draft.effort,
      approvalMode: draft.approvalMode,
      availability: draft.availability,
      skills: draft.skills,
      mcpServers: draft.mcpServers,
    };

    const reply = await send(
      creating
        ? { type: "create-bot", harnessId: "pi", ...fields }
        : { type: "update-bot", botId: params.botId, ...fields },
      "bot",
    );

    if (!reply) return;
    toast(creating ? `${reply.bot.name} is ready` : "Saved");

    if (creating)
      router.replace({
        pathname: "/env/[environmentId]/agent/[botId]",
        params: { environmentId: params.environmentId, botId: reply.bot.id },
      });
    else goBack();
  };

  const incomplete = draft.name.trim() === "" || draft.title.trim() === "";

  return (
    <EditAgentView
      creating={creating}
      server={environment.label}
      avatar={<AvatarImage avatar={draft.avatar} size={92} />}
      name={draft.name}
      title={draft.title}
      description={draft.description}
      instructions={draft.instructions}
      model={[modelLabel(catalog, draft.model), traitsText({ auto: false, effort: draft.effort })]
        .filter(Boolean)
        .join(", ")}
      asks={draft.approvalMode === "ask"}
      where={
        draft.availability.type === "everywhere"
          ? "All projects"
          : draft.availability.type === "outside-projects"
            ? "Outside projects"
            : `${pickedProjects.length} of ${projects.length}`
      }
      skills={draft.skills.type === "all" ? "All" : `${pickedSkills.length}`}
      connectors={draft.mcpServers.length === 0 ? "None" : String(draft.mcpServers.length)}
      saving={busy}
      disabled={incomplete || environment.state !== "connected"}
      onSave={() => void save()}
      onAvatar={() => setSheet("avatar")}
      onName={(name) => change({ name })}
      onTitle={(title) => change({ title })}
      onDescription={(description) => change({ description })}
      onInstructions={(instructions) => change({ instructions })}
      onModel={() => setSheet("model")}
      onAsks={(ask) => change({ approvalMode: ask ? "ask" : "auto" })}
      onWhere={() => setSheet("projects")}
      onSkills={() => setSheet("skills")}
      onConnectors={() => setSheet("connectors")}
    >
      <AvatarSheet
        open={sheet === "avatar"}
        avatar={draft.avatar}
        onClose={() => setSheet(null)}
        onChange={(avatar) => change({ avatar })}
      />
      <ModelSheet
        open={sheet === "model"}
        catalog={{ ...catalog, hasClassifier: false }}
        choice={{ model: draft.model, traits: { effort: draft.effort, auto: false } }}
        onClose={() => setSheet(null)}
        onChange={({ model, traits }) => change({ model, effort: traits.effort })}
      />
      <MultiPickSheet
        open={sheet === "projects"}
        title="Where it works"
        options={projects.map((project) => ({ value: project.id, label: project.name }))}
        values={pickedProjects}
        empty="This server has no projects."
        onClose={(projectIds) => {
          setSheet(null);
          change({
            availability:
              projectIds.length === 0
                ? { type: "outside-projects" }
                : covers(
                      projectIds,
                      projects.map((project) => project.id),
                    )
                  ? { type: "everywhere" }
                  : { type: "selected-projects", projectIds },
          });
        }}
      />
      <MultiPickSheet
        open={sheet === "skills"}
        title="Skills"
        search="Search skills"
        options={(skills.value?.skills ?? []).map((skill) => ({
          value: skill.name,
          label: skill.name,
          detail: skill.description.slice(0, 120),
        }))}
        values={pickedSkills}
        empty={skills.error ?? "No skills installed."}
        onClose={(names) => {
          setSheet(null);

          if (skills.value)
            change({
              skills:
                names.length === 0
                  ? { type: "none" }
                  : covers(names, installed)
                    ? { type: "all" }
                    : { type: "selected", names },
            });
        }}
      />
      <MultiPickSheet
        open={sheet === "connectors"}
        title="Connectors"
        options={(snapshot?.mcpServers ?? []).map((server) => ({
          value: server.name,
          label: server.name,
          detail: server.enabled ? server.description : "Turned off",
        }))}
        values={draft.mcpServers}
        empty="No connectors yet. Add one in the Marketplace."
        onClose={(mcpServers) => {
          setSheet(null);
          change({ mcpServers });
        }}
      />
    </EditAgentView>
  );
}
