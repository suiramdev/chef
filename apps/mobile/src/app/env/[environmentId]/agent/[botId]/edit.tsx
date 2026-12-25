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
import { Pressable, StyleSheet, View } from "react-native";

import { themed } from "../../../../../lib/theme";
import { modelLabel, traitsText, useModels } from "../../../../../model/models";
import { useRemote, useSend } from "../../../../../model/remote";
import { liveProjects, useEnvironment } from "../../../../../model/use-environments";
import { AvatarImage } from "../../../../../ui/avatar";
import { Button, Switch } from "../../../../../ui/controls";
import { Empty } from "../../../../../ui/feedback";
import { Field } from "../../../../../ui/field";
import { Group, Row, SectionHeader } from "../../../../../ui/list";
import { ModelSheet } from "../../../../../ui/model-sheet";
import { MultiPickSheet } from "../../../../../ui/pick-sheet";
import { goBack, NavBar, Screen } from "../../../../../ui/screen";
import { Sheet } from "../../../../../ui/sheet";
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
  const styles = useStyles();
  const look = lookOf(avatar);

  return (
    <Sheet
      open={open}
      title="Avatar"
      onClose={onClose}
      footer={<Button label="Done" onPress={onClose} />}
    >
      <View style={styles.preview}>
        <AvatarImage avatar={avatar} size={120} />
        <Button
          label="Random"
          icon="shuffle"
          size="sm"
          tone="secondary"
          onPress={() =>
            onChange(
              avatarOf({
                shape: any(avatarShapes, "circle"),
                color: any(palette, { name: "", color: look.color }).color,
                eyes: any(avatarEyes, "round"),
              }),
            )
          }
        />
      </View>
      <SectionHeader title="Shape" />
      <View style={styles.shapes}>
        {avatarShapes.map((shape) => (
          <Pressable
            key={shape}
            accessibilityRole="radio"
            accessibilityLabel={shapeName(shape)}
            accessibilityState={{ checked: look.shape === shape }}
            onPress={() => onChange(avatarOf({ ...look, shape }))}
            style={[styles.shape, look.shape === shape && styles.chosen]}
          >
            <AvatarImage avatar={avatarOf({ ...look, shape })} size={46} />
          </Pressable>
        ))}
      </View>
      <SectionHeader title="Color" />
      <View style={styles.colors}>
        {palette.map(({ color }) => (
          <Pressable
            key={color}
            accessibilityRole="radio"
            accessibilityLabel={colorName(color)}
            accessibilityState={{ checked: look.color === color }}
            hitSlop={5}
            onPress={() => onChange(avatarOf({ ...look, color }))}
            style={[styles.ring, look.color === color && styles.chosen]}
          >
            <View style={[styles.color, { backgroundColor: color }]} />
          </Pressable>
        ))}
      </View>
      <SectionHeader title="Eyes" />
      <View style={styles.shapes}>
        {avatarEyes.map((eyes) => (
          <Pressable
            key={eyes}
            accessibilityRole="radio"
            accessibilityLabel={eyes}
            accessibilityState={{ checked: look.eyes === eyes }}
            onPress={() => onChange(avatarOf({ ...look, eyes }))}
            style={[styles.shape, look.eyes === eyes && styles.chosen]}
          >
            <AvatarImage avatar={avatarOf({ ...look, eyes })} size={46} />
          </Pressable>
        ))}
      </View>
    </Sheet>
  );
}

export default function EditAgentScreen() {
  const styles = useStyles();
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

  if (!environment || (!creating && !bot))
    return (
      <Screen header={<NavBar title="Agent" close />}>
        <Empty icon="chef-hat" title="Agent not found" />
      </Screen>
    );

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
    <Screen
      header={
        <NavBar
          title={creating ? "New agent" : "Edit agent"}
          subtitle={environment.label}
          close
          actions={
            <Button
              label="Save"
              size="sm"
              busy={busy}
              disabled={incomplete || environment.state !== "connected"}
              onPress={() => void save()}
            />
          }
        />
      }
    >
      <View style={styles.preview}>
        <AvatarImage avatar={draft.avatar} size={92} />
        <Button
          label="Change avatar"
          size="sm"
          tone="secondary"
          onPress={() => setSheet("avatar")}
        />
      </View>
      <View style={styles.form}>
        <Field
          label="Name"
          value={draft.name}
          maxLength={64}
          onChangeText={(name) => change({ name })}
          placeholder="Dev"
          help={draft.name.trim() ? `You mention it as @${draft.name.trim()}` : undefined}
        />
        <Field
          label="Title"
          value={draft.title}
          maxLength={120}
          onChangeText={(title) => change({ title })}
          placeholder="Software developer"
        />
        <Field
          label="Description"
          value={draft.description}
          maxLength={1024}
          onChangeText={(description) => change({ description })}
          placeholder="What it’s for"
        />
        <Field
          label="Instructions"
          area
          value={draft.instructions}
          maxLength={16384}
          onChangeText={(instructions) => change({ instructions })}
          placeholder="How it works, and what it must not do"
        />
      </View>
      <Group>
        <Row
          title="Model"
          value={[
            modelLabel(catalog, draft.model),
            traitsText({ auto: false, effort: draft.effort }),
          ]
            .filter(Boolean)
            .join(", ")}
          trail="choose"
          onPress={() => setSheet("model")}
        />
        <Row
          title="Always ask before acting"
          detail="Off follows the mission’s setting"
          control={
            <Switch
              label="Always ask before acting"
              value={draft.approvalMode === "ask"}
              onChange={(ask) => change({ approvalMode: ask ? "ask" : "auto" })}
            />
          }
        />
      </Group>
      <View style={styles.gap} />
      <Group>
        <Row
          title="Where it works"
          value={
            draft.availability.type === "everywhere"
              ? "All projects"
              : draft.availability.type === "outside-projects"
                ? "Outside projects"
                : `${pickedProjects.length} of ${projects.length}`
          }
          trail="forward"
          onPress={() => setSheet("projects")}
        />
        <Row
          title="Skills"
          value={draft.skills.type === "all" ? "All" : `${pickedSkills.length}`}
          trail="forward"
          onPress={() => setSheet("skills")}
        />
        <Row
          title="Connectors"
          value={draft.mcpServers.length === 0 ? "None" : String(draft.mcpServers.length)}
          trail="forward"
          onPress={() => setSheet("connectors")}
        />
      </Group>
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
    </Screen>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    preview: { alignItems: "center", gap: 10, paddingTop: 4, paddingBottom: 14 },
    form: { paddingHorizontal: 16, gap: 16, paddingBottom: 18 },
    gap: { height: 12 },
    shapes: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 16 },
    shape: {
      width: "22.7%",
      height: 64,
      borderRadius: 14,
      borderWidth: 2,
      borderColor: "transparent",
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: colors.active,
    },
    chosen: { borderColor: colors.foreground },
    colors: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 16 },
    ring: { padding: 3, borderRadius: 21, borderWidth: 2, borderColor: "transparent" },
    color: { width: 32, height: 32, borderRadius: 16 },
  }),
);
