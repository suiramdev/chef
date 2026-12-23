import { IconArrowUpRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowUpRight";
import { IconChevronLeft } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronLeft";
import { IconPlugin1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlugin1";
import { IconShield } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconShield";
import { IconTrashCan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconTrashCan";
import {
  botAvatar,
  botDescriptionLimit,
  botInstructionsLimit,
  botNameLimit,
  botTitleLimit,
  type AgentAvatarId,
  type Bot,
} from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import { FieldGroup } from "@chef/ui/components/field";
import { Skeleton } from "@chef/ui/components/skeleton";
import { Switch } from "@chef/ui/components/switch";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { DeleteAgentDialog } from "../../../features/manage-agent";
import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { AgentAvatarBadge } from "../../../shared/ui/agent-avatar";
import {
  AvatarPicker,
  CheckList,
  failedField,
  ModelRows,
  requiredText,
  same,
  SkillsError,
  TextInput,
  useConnectorChoices,
  useInstalledSkills,
  useProjectChoices,
  useSkillChoices,
  useTakenAvatars,
  type AgentDraft,
  type AgentEditor,
  type TextField,
} from "../../../widgets/agent-form";
import { AgentMemorySection } from "./AgentMemory";
import { SettingsPage, SettingsRow, SettingsSection, SettingsCard } from "./SettingsLayout";

const draftOf = (agent: Bot): AgentDraft => ({
  name: agent.name,
  title: agent.title,
  description: agent.description,
  instructions: agent.instructions,
  avatar: botAvatar(agent),
  model: agent.model,
  effort: agent.effort,
  approvalMode: agent.approvalMode,
  availability: agent.availability,
  skills: agent.skills,
  mcpServers: agent.mcpServers,
});

const draftKeys: ReadonlyArray<keyof AgentDraft> = [
  "name",
  "title",
  "description",
  "instructions",
  "avatar",
  "model",
  "effort",
  "approvalMode",
  "availability",
  "skills",
  "mcpServers",
];

const textFields: ReadonlyArray<TextField> = ["name", "title", "description", "instructions"];

function pickDefinedKeys(
  patch: Partial<AgentDraft>,
  kept: (key: keyof AgentDraft) => boolean,
): Partial<AgentDraft> {
  const result: Partial<AgentDraft> = {};

  for (const key of draftKeys)
    if (patch[key] !== undefined && kept(key)) Object.assign(result, { [key]: patch[key] });

  return result;
}

type SaveStatus = "idle" | "saving" | "saved" | "failed";

const saveStatusText: Record<SaveStatus, string> = {
  idle: "Changes save automatically.",
  saving: "Saving…",
  saved: "All changes saved.",
  failed: "The last change wasn’t saved.",
};

// SAFETY: what a text field adds to a save: nothing when it is unchanged, "blank" when a required field was emptied, which keeps its saved value.
function textPatch(
  field: TextField,
  text: string | undefined,
  stored: AgentDraft,
): Partial<AgentDraft> | "blank" | null {
  if (text === undefined) return null;
  const value = text.trim();

  if (!value && requiredText[field]) return "blank";

  return value === stored[field] ? null : { [field]: value };
}

function useOptimisticOverlay(agent: Bot) {
  const [pending, setPending] = useState<Partial<AgentDraft>>({});

  useEffect(() => {
    const current = draftOf(agent);

    setPending((layered) => {
      const kept = pickDefinedKeys(layered, (key) => !same(layered[key], current[key]));

      return Object.keys(kept).length === Object.keys(layered).length ? layered : kept;
    });
  }, [agent]);

  return [pending, setPending] as const;
}

function useSaveOnUnmount(
  typed: Partial<Record<TextField, string>>,
  stored: AgentDraft,
  save: (patch: Partial<AgentDraft>) => Promise<void>,
) {
  const latest = useRef({ typed, stored, save });

  latest.current = { typed, stored, save };

  useEffect(
    () => () => {
      const { typed: left, stored: saved, save: persist } = latest.current;
      const patch: Partial<AgentDraft> = {};

      for (const field of textFields) {
        const change = textPatch(field, left[field], saved);

        if (change && change !== "blank") Object.assign(patch, change);
      }

      if (Object.keys(patch).length > 0) void persist(patch);
    },
    [],
  );
}

function useSavedEditor(agent: Bot): AgentEditor & { status: SaveStatus } {
  const stored = draftOf(agent);
  const [typed, setTyped] = useState<Partial<Record<TextField, string>>>({});
  const [pending, setPending] = useOptimisticOverlay(agent);
  const [problem, setProblem] = useState<{ field: TextField; message: string }>();
  const [saving, setSaving] = useState(0);
  const [outcome, setOutcome] = useState<"idle" | "saved" | "failed">("idle");

  async function save(patch: Partial<AgentDraft>) {
    setPending((current) => ({ ...current, ...patch }));
    setSaving((count) => count + 1);

    try {
      await desktop.changeBot({
        type: "update-bot",
        botId: agent.id,
        ...patch,
      });

      setOutcome("saved");
    } catch (failure) {
      setOutcome("failed");
      setPending((current) =>
        pickDefinedKeys(
          current,
          (key) => patch[key] === undefined || !same(current[key], patch[key]),
        ),
      );

      const field = failure instanceof Error ? failedField(failure) : undefined;
      const text = field ? patch[field] : undefined;

      if (field && text !== undefined) {
        setTyped((current) => ({ ...current, [field]: text }));
        setProblem({ message: userMessage(failure), field });
        document.getElementById(`agent-${field}`)?.focus();
      } else toast.error(userMessage(failure));
    } finally {
      setSaving((count) => count - 1);
    }
  }

  useSaveOnUnmount(typed, stored, save);

  return {
    id: "agent",
    value: { ...stored, ...pending, ...typed },
    autosaves: true,
    disabled: false,
    status: saving > 0 ? "saving" : outcome,
    problems: problem ? { [problem.field]: problem.message } : {},
    change: (patch) => void save(patch),
    type: (field, text) => {
      setTyped((current) => ({ ...current, [field]: text }));

      if (problem?.field === field) setProblem(undefined);
    },
    commit: (field) => {
      const change = textPatch(field, typed[field], stored);

      if (change === "blank") {
        setProblem({ message: requiredText[field]!, field });

        return;
      }

      setTyped((current) =>
        Object.fromEntries(Object.entries(current).filter(([key]) => key !== field)),
      );

      if (change) void save(change);
    },
  };
}

function AgentHeaderIcon({ avatar }: { avatar: AgentAvatarId }) {
  return <AgentAvatarBadge avatar={avatar} mood="idle" className="size-10 shrink-0" />;
}

const backToAgents = (
  <Button
    variant="ghost"
    size="sm"
    render={<Link to="/settings/agents" aria-label="Back to agents" />}
    className="text-muted-foreground"
  >
    <IconChevronLeft aria-hidden="true" />
    Agents
  </Button>
);

export function AgentSettings({ agentId }: { agentId: string }) {
  const { view } = useDesktopState();

  if (view.status !== "ready") return null;
  const agent = view.snapshot.bots.find((bot) => bot.id === agentId && bot.archivedAt === null);

  if (!agent)
    return (
      <SettingsPage back={backToAgents} title="Agent not found">
        <p role="alert" className="text-sm text-muted-foreground">
          This agent was deleted or never existed. Find your agents in the list.
        </p>
      </SettingsPage>
    );

  return <EditAgent key={agent.id} agent={agent} />;
}

function EditAgent({ agent }: { agent: Bot }) {
  const editor = useSavedEditor(agent);
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState(false);

  return (
    <SettingsPage
      back={backToAgents}
      eyebrow="Agents"
      title={agent.name}
      description={
        <>
          {agent.title}
          <span role="status" className="block text-xs">
            {saveStatusText[editor.status]}
          </span>
        </>
      }
      icon={<AgentHeaderIcon avatar={editor.value.avatar} />}
      actions={
        <Button
          variant="outline"
          size="sm"
          render={<Link to="/agents/$agentId" params={{ agentId: agent.id }} />}
        >
          <IconArrowUpRight aria-hidden="true" />
          Open agent
        </Button>
      }
    >
      <form
        noValidate
        aria-label={`${agent.name} settings`}
        className="space-y-10"
        onSubmit={(event) => event.preventDefault()}
      >
        <AgentFields editor={editor} agentId={agent.id} />
      </form>
      <AgentMemorySection agent={agent} />
      <SettingsSection title="Delete agent">
        <SettingsCard>
          <SettingsRow
            icon={<IconTrashCan />}
            title={`Delete ${agent.name}`}
            description="It can no longer be mentioned or asked for help. Its replies stay in your missions."
          >
            <Button
              type="button"
              variant="destructive"
              size="sm"
              className="shrink-0"
              onClick={() => setDeleting(true)}
            >
              Delete agent
            </Button>
          </SettingsRow>
        </SettingsCard>
        <DeleteAgentDialog
          agent={agent}
          open={deleting}
          onOpenChange={setDeleting}
          onDeleted={() => void navigate({ to: "/settings/agents", replace: true })}
        />
      </SettingsSection>
    </SettingsPage>
  );
}

function AgentFields({ editor, agentId }: { editor: AgentEditor; agentId?: string }) {
  return (
    <>
      <ProfileSection editor={editor} agentId={agentId} />
      <InstructionsSection editor={editor} />
      <ModelSection editor={editor} />
      <ApprovalsSection editor={editor} />
      <AvailabilitySection editor={editor} />
      <SkillsSection editor={editor} />
      <McpSection editor={editor} />
    </>
  );
}

function ProfileSection({ editor, agentId }: { editor: AgentEditor; agentId?: string }) {
  const taken = useTakenAvatars(agentId);

  return (
    <SettingsSection
      title="Profile"
      description="How the agent shows up in missions and to the other agents."
    >
      <SettingsCard className="p-4">
        <div className="space-y-6">
          <AvatarPicker
            value={editor.value.avatar}
            taken={taken}
            disabled={editor.disabled}
            onValueChange={(avatar) => editor.change({ avatar })}
          />
          <FieldGroup>
            <TextInput
              editor={editor}
              field="name"
              label="Name"
              hint="What you type after @ to address it. Each agent has its own name."
              maxLength={botNameLimit}
              placeholder="For example, Dev"
            />
            <TextInput
              editor={editor}
              field="title"
              label="Title"
              maxLength={botTitleLimit}
              placeholder="For example, Software developer"
            />
            <TextInput
              editor={editor}
              field="description"
              label="Description"
              hint="Other agents read it to decide when to ask this one for help."
              multiline={{ rows: 2 }}
              maxLength={botDescriptionLimit}
              placeholder="For example, Implements features and fixes bugs across the codebase."
            />
          </FieldGroup>
        </div>
      </SettingsCard>
    </SettingsSection>
  );
}

function InstructionsSection({ editor }: { editor: AgentEditor }) {
  return (
    <SettingsSection
      title="Instructions"
      description="Added to the agent’s system prompt for every message it answers."
    >
      <TextInput
        editor={editor}
        field="instructions"
        label="Instructions"
        hiddenLabel
        multiline={{ rows: 10, className: "max-h-[32rem]" }}
        maxLength={botInstructionsLimit}
        placeholder="How it works, what it should always or never do."
      />
    </SettingsSection>
  );
}

function ModelSection({ editor }: { editor: AgentEditor }) {
  return (
    <SettingsSection
      title="Model"
      description="Default follows Pi’s default model and effort, set in Settings › Models."
    >
      <SettingsCard>
        <ModelRows editor={editor} />
      </SettingsCard>
    </SettingsSection>
  );
}

function ApprovalsSection({ editor }: { editor: AgentEditor }) {
  return (
    <SettingsSection title="Approvals">
      <SettingsCard>
        <SettingsRow
          icon={<IconShield />}
          title={<label htmlFor="agent-always-ask">Always ask before acting</label>}
          description={
            <span id="agent-always-ask-hint">
              Asks you before every command, file edit or agent change, even when the mission
              approves automatically.
            </span>
          }
        >
          <Switch
            id="agent-always-ask"
            checked={editor.value.approvalMode === "ask"}
            disabled={editor.disabled}
            aria-describedby="agent-always-ask-hint"
            onCheckedChange={(checked) => editor.change({ approvalMode: checked ? "ask" : "auto" })}
          />
        </SettingsRow>
      </SettingsCard>
    </SettingsSection>
  );
}

const note = "text-sm text-muted-foreground";

function AvailabilitySection({ editor }: { editor: AgentEditor }) {
  const choices = useProjectChoices(editor);

  return (
    <SettingsSection
      title="Where it works"
      description="The projects whose missions can mention this agent. With every project checked, it also works in projects you add later and in missions outside projects. With none checked, it works only outside projects."
    >
      {choices.items.length === 0 ? (
        <p className={note}>No projects yet. Add one in Settings › Projects.</p>
      ) : (
        <SettingsCard>
          <CheckList label="Projects" choices={choices} disabled={editor.disabled} />
        </SettingsCard>
      )}
    </SettingsSection>
  );
}

function SkillsSection({ editor }: { editor: AgentEditor }) {
  const { load, refresh } = useInstalledSkills();
  const choices = useSkillChoices(editor, load);

  return (
    <SettingsSection
      title="Skills"
      description="Instructions the agent loads when a task needs them. With every skill checked, the agent also gets ones you add later."
      action={
        <Button variant="ghost" size="sm" render={<Link to="/marketplace/skills" />}>
          Browse skills
        </Button>
      }
    >
      {load.status === "loading" ? (
        <SettingsCard aria-busy="true" aria-label="Loading skills" className="p-4">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="mt-3 h-4 w-56" />
        </SettingsCard>
      ) : load.status === "error" ? (
        <SkillsError message={load.message} onRetry={() => void refresh()} />
      ) : choices.items.length === 0 ? (
        <p className={note}>No skills yet. Add one from the Marketplace.</p>
      ) : (
        <SettingsCard>
          <CheckList label="Skills" choices={choices} disabled={editor.disabled} />
        </SettingsCard>
      )}
    </SettingsSection>
  );
}

function McpSection({ editor }: { editor: AgentEditor }) {
  const choices = useConnectorChoices(editor);

  return (
    <SettingsSection
      title="Connectors"
      description="The connectors whose tools this agent can use. Pi itself uses every connector that’s turned on."
    >
      <SettingsCard>
        {choices.items.length === 0 ? (
          <SettingsRow
            icon={<IconPlugin1 />}
            title="No connectors yet"
            description="Add one in Marketplace › Connectors to give agents tools like a browser or an issue tracker."
          />
        ) : (
          <CheckList label="Connectors" choices={choices} disabled={editor.disabled} />
        )}
      </SettingsCard>
    </SettingsSection>
  );
}
