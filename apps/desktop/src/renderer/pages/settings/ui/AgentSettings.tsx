import {
  botAvatar,
  botDescriptionLimit,
  botInstructionsLimit,
  botNameLimit,
  botTitleLimit,
  type AgentAvatarId,
  type Bot,
} from "@chef/domain";
import { useNavigate } from "@tanstack/react-router";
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
import {
  AgentNotFound,
  AgentSettingsView,
  ApprovalsSectionView,
  AvailabilitySectionView,
  ConnectorsSectionView,
  InstructionsSectionView,
  ModelSectionView,
  ProfileSectionView,
  SkillsSectionView,
} from "./AgentSettingsView";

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

export function AgentSettings({ agentId }: { agentId: string }) {
  const { view } = useDesktopState();

  if (view.status !== "ready") return null;
  const agent = view.snapshot.bots.find((bot) => bot.id === agentId && bot.archivedAt === null);

  if (!agent) return <AgentNotFound />;

  return <EditAgent key={agent.id} agent={agent} />;
}

function EditAgent({ agent }: { agent: Bot }) {
  const editor = useSavedEditor(agent);
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState(false);

  return (
    <AgentSettingsView
      agentId={agent.id}
      name={agent.name}
      title={agent.title}
      saveStatus={saveStatusText[editor.status]}
      avatar={<AgentHeaderIcon avatar={editor.value.avatar} />}
      fields={<AgentFields editor={editor} agentId={agent.id} />}
      memory={<AgentMemorySection agent={agent} />}
      deleteDialog={
        <DeleteAgentDialog
          agent={agent}
          open={deleting}
          onOpenChange={setDeleting}
          onDeleted={() => void navigate({ to: "/settings/agents", replace: true })}
        />
      }
      onDelete={() => setDeleting(true)}
    />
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
    <ProfileSectionView
      avatarPicker={
        <AvatarPicker
          value={editor.value.avatar}
          taken={taken}
          disabled={editor.disabled}
          onValueChange={(avatar) => editor.change({ avatar })}
        />
      }
    >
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
    </ProfileSectionView>
  );
}

function InstructionsSection({ editor }: { editor: AgentEditor }) {
  return (
    <InstructionsSectionView>
      <TextInput
        editor={editor}
        field="instructions"
        label="Instructions"
        hiddenLabel
        multiline={{ rows: 10, className: "max-h-[32rem]" }}
        maxLength={botInstructionsLimit}
        placeholder="How it works, what it should always or never do."
      />
    </InstructionsSectionView>
  );
}

function ModelSection({ editor }: { editor: AgentEditor }) {
  return (
    <ModelSectionView>
      <ModelRows editor={editor} />
    </ModelSectionView>
  );
}

function ApprovalsSection({ editor }: { editor: AgentEditor }) {
  return (
    <ApprovalsSectionView
      alwaysAsk={editor.value.approvalMode === "ask"}
      disabled={editor.disabled}
      onAlwaysAskChange={(alwaysAsk) => editor.change({ approvalMode: alwaysAsk ? "ask" : "auto" })}
    />
  );
}

function AvailabilitySection({ editor }: { editor: AgentEditor }) {
  const choices = useProjectChoices(editor);

  return (
    <AvailabilitySectionView empty={choices.items.length === 0}>
      <CheckList label="Projects" choices={choices} disabled={editor.disabled} />
    </AvailabilitySectionView>
  );
}

function SkillsSection({ editor }: { editor: AgentEditor }) {
  const { load, refresh } = useInstalledSkills();
  const choices = useSkillChoices(editor, load);

  if (load.status === "loading") return <SkillsSectionView state="loading" />;

  if (load.status === "error")
    return (
      <SkillsSectionView state="error">
        <SkillsError message={load.message} onRetry={() => void refresh()} />
      </SkillsSectionView>
    );

  return (
    <SkillsSectionView state={choices.items.length === 0 ? "empty" : "ready"}>
      <CheckList label="Skills" choices={choices} disabled={editor.disabled} />
    </SkillsSectionView>
  );
}

function McpSection({ editor }: { editor: AgentEditor }) {
  const choices = useConnectorChoices(editor);

  return (
    <ConnectorsSectionView empty={choices.items.length === 0}>
      <CheckList label="Connectors" choices={choices} disabled={editor.disabled} />
    </ConnectorsSectionView>
  );
}
