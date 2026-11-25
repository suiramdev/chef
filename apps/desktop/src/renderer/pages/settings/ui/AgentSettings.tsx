import { IconArrowUpRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowUpRight";
import { IconChevronLeft } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronLeft";
import { IconPlugin1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlugin1";
import { IconShield } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconShield";
import { IconTrashCan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconTrashCan";
import {
  allSkills,
  botAvatar,
  botDescriptionLimit,
  botInstructionsLimit,
  botTitleLimit,
  type AgentAvatarId,
  type Bot,
  type BotAvailability,
  type BotSkills,
  type McpServer,
  type Project,
  type Skill,
} from "@chef/domain";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import { Checkbox } from "@chef/ui/components/checkbox";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldTitle,
} from "@chef/ui/components/field";
import { Input } from "@chef/ui/components/input";
import { RadioGroup, RadioGroupItem } from "@chef/ui/components/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { Skeleton } from "@chef/ui/components/skeleton";
import { Spinner } from "@chef/ui/components/spinner";
import { Switch } from "@chef/ui/components/switch";
import { Textarea } from "@chef/ui/components/textarea";
import { Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { effortLabels } from "../../../entities/agent-model";
import { DeleteAgentDialog } from "../../../features/manage-agent";
import { ModelSelector, useAccountModels } from "../../../features/select-model";
import { desktop, RequestError, useDesktopState, userMessage } from "../../../shared/api";
import { useEnvironmentStore } from "../../../shared/model";
import { AgentAvatarBadge } from "../../../shared/ui/agent-avatar";
import { AvatarPicker, randomAvatar } from "./AvatarPicker";
import { SettingsPage, SettingsRow, SettingsSection, settingsCard } from "./SettingsLayout";

const nameLimit = 64;

const DEFAULT = "default";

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
> & { avatar: AgentAvatarId };

type TextField = "name" | "title" | "description" | "instructions";

type Problem = { message: string; field?: TextField };

// SAFETY: one surface for both pages: creating keeps every change in the draft until Add agent; editing saves each change as it is made, and text fields when they lose focus.
interface AgentEditor {
  readonly value: Draft;
  readonly autosaves: boolean;
  readonly disabled: boolean;
  readonly problem?: Problem;
  change(patch: Partial<Draft>): void;
  type(field: TextField, text: string): void;
  commit(field: TextField): void;
}

const required: Partial<Record<TextField, string>> = {
  name: "Give this agent a name.",
  title: "Give this agent a title, for example Software developer.",
};

const draftOf = (agent: Bot): Draft => ({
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

const draftKeys: ReadonlyArray<keyof Draft> = [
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

const same = <T,>(left: T, right: T) => JSON.stringify(left) === JSON.stringify(right);

// SAFETY: rebuilds the patch key by key from the known fields, so a dropped key is gone rather than set to undefined.
function keep(patch: Partial<Draft>, kept: (key: keyof Draft) => boolean): Partial<Draft> {
  const result: Partial<Draft> = {};

  for (const key of draftKeys)
    if (patch[key] !== undefined && kept(key)) Object.assign(result, { [key]: patch[key] });

  return result;
}

const fieldOf = (failure: Error): TextField | undefined =>
  failure instanceof RequestError && (failure.field === "name" || failure.field === "title")
    ? failure.field
    : undefined;

function usePiAccountId() {
  const { view } = useDesktopState();

  return view.status === "ready"
    ? (view.snapshot.agentAccounts.find((account) => account.harnessId === "pi")?.id ?? null)
    : null;
}

function useTakenAvatars(agentId?: string) {
  const { view } = useDesktopState();

  return view.status === "ready"
    ? view.snapshot.bots.flatMap((bot) =>
        bot.id === agentId || bot.archivedAt !== null ? [] : [botAvatar(bot)],
      )
    : [];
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
  stored: Draft,
): Partial<Draft> | "blank" | null {
  if (text === undefined) return null;
  const value = text.trim();

  if (!value && required[field]) return "blank";

  return value === stored[field] ? null : { [field]: value };
}

function useSavedEditor(agent: Bot): AgentEditor & { status: SaveStatus } {
  const stored = draftOf(agent);
  const [typed, setTyped] = useState<Partial<Record<TextField, string>>>({});
  const [pending, setPending] = useState<Partial<Draft>>({});
  const [problem, setProblem] = useState<Problem>();
  const [saving, setSaving] = useState(0);
  const [outcome, setOutcome] = useState<"idle" | "saved" | "failed">("idle");
  const latest = useRef<{
    typed: Partial<Record<TextField, string>>;
    stored: Draft;
    save?: (patch: Partial<Draft>) => Promise<void>;
  }>({ typed, stored });

  // SAFETY: a saved value shows at once; it stays layered over the snapshot until the snapshot carries it, so a late push never flashes the old value back.
  useEffect(() => {
    const current = draftOf(agent);

    setPending((layered) => {
      const kept = keep(layered, (key) => !same(layered[key], current[key]));

      return Object.keys(kept).length === Object.keys(layered).length ? layered : kept;
    });
  }, [agent]);

  async function save(patch: Partial<Draft>) {
    setPending((current) => ({ ...current, ...patch }));
    setSaving((count) => count + 1);

    try {
      await desktop.changeBot({ type: "update-bot", botId: agent.id, ...patch });
      setOutcome("saved");
    } catch (failure) {
      setOutcome("failed");
      setPending((current) =>
        keep(current, (key) => patch[key] === undefined || !same(current[key], patch[key])),
      );

      const field = failure instanceof Error ? fieldOf(failure) : undefined;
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

  latest.current = { typed, stored, save };

  // SAFETY: leaving the page while a field still holds typed text saves it, like losing focus would.
  useEffect(
    () => () => {
      const { typed: left, stored: saved, save: persist } = latest.current;
      const patch: Partial<Draft> = {};

      for (const field of textFields) {
        const change = textPatch(field, left[field], saved);

        if (change && change !== "blank") Object.assign(patch, change);
      }

      if (persist && Object.keys(patch).length > 0) void persist(patch);
    },
    [],
  );

  return {
    value: { ...stored, ...pending, ...typed },
    autosaves: true,
    disabled: false,
    status: saving > 0 ? "saving" : outcome,
    problem,
    change: (patch) => void save(patch),
    type: (field, text) => {
      setTyped((current) => ({ ...current, [field]: text }));

      if (problem?.field === field) setProblem(undefined);
    },
    commit: (field) => {
      const change = textPatch(field, typed[field], stored);

      if (change === "blank") {
        setProblem({ message: required[field]!, field });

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
  return <AgentAvatarBadge avatar={avatar} className="size-10 shrink-0" />;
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
      <SettingsSection title="Delete agent">
        <div className={settingsCard}>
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
        </div>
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

export function NewAgentSettings() {
  const { view } = useDesktopState();

  if (view.status !== "ready") return null;

  return <NewAgent />;
}

function NewAgent() {
  const navigate = useNavigate();
  const { view } = useDesktopState();
  const taken = useTakenAvatars();
  const [draft, setDraft] = useState<Draft>(() => ({
    name: "",
    title: "",
    description: "",
    instructions: "",
    avatar: randomAvatar(taken),
    model: null,
    effort: null,
    approvalMode: "auto",
    availability: { type: "everywhere" },
    skills: allSkills,
    mcpServers: [],
  }));

  const [problem, setProblem] = useState<Problem>();
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<string>();
  const mounted = useRef(true);
  const listed =
    created !== undefined &&
    view.status === "ready" &&
    view.snapshot.bots.some((bot) => bot.id === created);

  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );

  // SAFETY: the new agent's page opens once the snapshot lists it, so it never flashes as not found.
  useEffect(() => {
    if (created && listed)
      void navigate({
        to: "/settings/agents/$agentId",
        params: { agentId: created },
        replace: true,
      });
  }, [created, listed, navigate]);

  const editor: AgentEditor = {
    value: draft,
    autosaves: false,
    disabled: busy,
    problem,
    change: (patch) => setDraft((current) => ({ ...current, ...patch })),
    type: (field, text) => {
      setDraft((current) => ({ ...current, [field]: text }));

      if (problem?.field === field) setProblem(undefined);
    },
    commit: () => {},
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (busy) return;
    const missing = (["name", "title"] as const).find((field) => !draft[field].trim());

    if (missing) {
      setProblem({ message: required[missing]!, field: missing });
      document.getElementById(`agent-${missing}`)?.focus();

      return;
    }

    setBusy(true);
    setProblem(undefined);

    try {
      const bot = await desktop.createBot({
        type: "create-bot",
        harnessId: "pi",
        ...draft,
        name: draft.name.trim(),
        title: draft.title.trim(),
        description: draft.description.trim(),
        instructions: draft.instructions.trim(),
      });

      toast.success(`${bot.name} added`);

      if (mounted.current) setCreated(bot.id);
    } catch (failure) {
      setBusy(false);

      if (!mounted.current) {
        toast.error(userMessage(failure));

        return;
      }

      const field = failure instanceof Error ? fieldOf(failure) : undefined;

      setProblem({ message: userMessage(failure), field });

      if (field) document.getElementById(`agent-${field}`)?.focus();
    }
  }

  return (
    <SettingsPage
      back={backToAgents}
      eyebrow="Agents"
      title="Add agent"
      description="Mention an agent with @ in a mission to give it the message. Agents also ask each other for help."
      icon={<AgentHeaderIcon avatar={draft.avatar} />}
    >
      <form
        noValidate
        aria-label="Add agent"
        className="space-y-10"
        onSubmit={(event) => void submit(event)}
      >
        <AgentFields editor={editor} />
        <div className="flex flex-wrap items-center justify-end gap-3 border-t pt-6">
          {problem && !problem.field && (
            <p role="alert" className="mr-auto text-sm text-destructive">
              {problem.message}
            </p>
          )}
          <Button variant="ghost" size="sm" render={<Link to="/settings/agents" />}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={busy} aria-busy={busy || undefined}>
            {busy && <Spinner data-icon="inline-start" aria-hidden />}
            Add agent
          </Button>
        </div>
      </form>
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

function TextInput({
  editor,
  field,
  label,
  hint,
  multiline,
  hiddenLabel = false,
  ...props
}: {
  editor: AgentEditor;
  field: TextField;
  label: string;
  hint?: string;
  hiddenLabel?: boolean;
  multiline?: { rows: number; className?: string };
  maxLength: number;
  placeholder: string;
}) {
  const invalid = editor.problem?.field === field;
  const describedBy = invalid ? `agent-${field}-error` : hint ? `agent-${field}-hint` : undefined;
  const shared = {
    id: `agent-${field}`,
    value: editor.value[field],
    disabled: editor.disabled,
    "aria-invalid": invalid || undefined,
    "aria-describedby": describedBy,
    onBlur: () => editor.commit(field),
    ...props,
  };

  return (
    <Field data-invalid={invalid || undefined}>
      {hiddenLabel ? (
        <label htmlFor={`agent-${field}`} className="sr-only">
          {label}
        </label>
      ) : (
        <FieldLabel htmlFor={`agent-${field}`}>{label}</FieldLabel>
      )}
      {multiline ? (
        <Textarea
          {...shared}
          rows={multiline.rows}
          className={multiline.className}
          onChange={(event) => editor.type(field, event.target.value)}
        />
      ) : (
        <Input
          {...shared}
          autoComplete="off"
          onChange={(event) => editor.type(field, event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || !editor.autosaves || event.nativeEvent.isComposing) return;
            event.preventDefault();
            editor.commit(field);
          }}
        />
      )}
      {invalid ? (
        <FieldError id={`agent-${field}-error`}>{editor.problem?.message}</FieldError>
      ) : (
        hint && <FieldDescription id={`agent-${field}-hint`}>{hint}</FieldDescription>
      )}
    </Field>
  );
}

function ProfileSection({ editor, agentId }: { editor: AgentEditor; agentId?: string }) {
  const taken = useTakenAvatars(agentId);

  return (
    <SettingsSection
      title="Profile"
      description="How the agent shows up in missions and to the other agents."
    >
      <div className="space-y-6 rounded-lg border bg-card p-4">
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
            maxLength={nameLimit}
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
  const id = useId();
  const accountId = usePiAccountId();
  const loadAccountModels = useEnvironmentStore((state) => state.loadAccountModels);
  const catalog = useAccountModels(accountId);
  const { model, effort } = editor.value;

  useEffect(() => {
    if (accountId) loadAccountModels(accountId);
  }, [accountId, loadAccountModels]);

  const selected =
    model === null ? catalog.default.model : catalog.all.find((item) => item.id === model);

  const levels = selected?.effortLevels ?? [];
  const effortItems = [
    { value: DEFAULT, label: model === null ? "Default" : "Model default" },
    ...levels.map((level) => ({ value: level, label: effortLabels[level] })),
    ...(effort && !levels.includes(effort) ? [{ value: effort, label: effortLabels[effort] }] : []),
  ];

  return (
    <SettingsSection
      title="Model"
      description="Default follows Pi’s default model and effort, set in Settings › Models."
    >
      <div className={settingsCard}>
        <SettingsRow
          title={<span id="agent-model-label">Model</span>}
          description="The model that writes this agent’s replies."
        >
          <div className="flex w-64 max-w-1/2 shrink-0 justify-end">
            <ModelSelector
              value={accountId ? { agentAccountId: accountId, model } : null}
              onValueChange={(choice, next) =>
                editor.change({
                  model: choice.model,
                  effort: effort && next?.effortLevels.includes(effort) ? effort : null,
                })
              }
              placeholder="Pi account unavailable"
              disabled={editor.disabled || accountId === null}
              triggerProps={{ "aria-labelledby": "agent-model-label" }}
            />
          </div>
        </SettingsRow>
        {(levels.length > 0 || effort) && (
          <SettingsRow
            title={<span id={`${id}-effort`}>Effort</span>}
            description="How long the model thinks before it answers. Lower effort answers faster."
          >
            <Select
              items={effortItems}
              value={effort ?? DEFAULT}
              disabled={editor.disabled}
              onValueChange={(value) =>
                editor.change({ effort: levels.find((level) => level === value) ?? null })
              }
            >
              <SelectTrigger className="w-40 shrink-0" aria-labelledby={`${id}-effort`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {effortItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </SettingsRow>
        )}
      </div>
    </SettingsSection>
  );
}

function ApprovalsSection({ editor }: { editor: AgentEditor }) {
  return (
    <SettingsSection title="Approvals">
      <div className={settingsCard}>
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
      </div>
    </SettingsSection>
  );
}

function Choice({
  id,
  value,
  label,
  description,
}: {
  id: string;
  value: string;
  label: string;
  description: string;
}) {
  return (
    <FieldLabel htmlFor={`${id}-${value}`}>
      <Field orientation="horizontal">
        <FieldContent>
          <FieldTitle>{label}</FieldTitle>
          <FieldDescription>{description}</FieldDescription>
        </FieldContent>
        <RadioGroupItem id={`${id}-${value}`} value={value} />
      </Field>
    </FieldLabel>
  );
}

type CheckItem = { key: string; label: string; description?: string; badge?: string };

function CheckList({
  label,
  items,
  checked,
  disabled,
  onCheckedChange,
}: {
  label: string;
  items: ReadonlyArray<CheckItem>;
  checked: ReadonlyArray<string>;
  disabled: boolean;
  onCheckedChange(key: string, checked: boolean): void;
}) {
  const id = useId();

  return (
    <ul aria-label={label} className={settingsCard}>
      {items.map((item, index) => (
        <li key={item.key} className="px-4 py-3">
          <Field orientation="horizontal">
            <Checkbox
              id={`${id}-${index}`}
              checked={checked.includes(item.key)}
              disabled={disabled}
              aria-describedby={item.description ? `${id}-${index}-description` : undefined}
              onCheckedChange={(next) => onCheckedChange(item.key, next)}
            />
            <FieldContent>
              <FieldLabel htmlFor={`${id}-${index}`}>
                <span className="break-all">{item.label}</span>
                {item.badge && <Badge variant="outline">{item.badge}</Badge>}
              </FieldLabel>
              {item.description && (
                <FieldDescription id={`${id}-${index}-description`}>
                  {item.description}
                </FieldDescription>
              )}
            </FieldContent>
          </Field>
        </li>
      ))}
    </ul>
  );
}

const toggled = (list: ReadonlyArray<string>, key: string, on: boolean) =>
  on ? [...list.filter((item) => item !== key), key] : list.filter((item) => item !== key);

const note = "text-sm text-muted-foreground";

const availabilityTypes: ReadonlyArray<BotAvailability["type"]> = [
  "everywhere",
  "outside-projects",
  "selected-projects",
];

function AvailabilitySection({ editor }: { editor: AgentEditor }) {
  const id = useId();
  const { view } = useDesktopState();
  const { availability } = editor.value;
  const projects: ReadonlyArray<Project> =
    view.status === "ready"
      ? view.snapshot.projects.filter((project) => project.archivedAt === null)
      : [];

  const picked = availability.type === "selected-projects" ? availability.projectIds : [];
  const remembered = useRef(picked);

  if (picked.length > 0) remembered.current = picked;

  const choose = (value: string) => {
    const type = availabilityTypes.find((item) => item === value);

    if (type)
      editor.change({
        availability:
          type === "selected-projects"
            ? { type, projectIds: remembered.current }
            : { type: type === "outside-projects" ? "outside-projects" : "everywhere" },
      });
  };

  return (
    <SettingsSection
      title="Where it works"
      description="The missions where you can mention this agent and other agents can ask it for help."
    >
      <div className="space-y-3">
        <RadioGroup
          aria-label="Where it works"
          value={availability.type}
          disabled={editor.disabled}
          onValueChange={choose}
        >
          <Choice
            id={id}
            value="everywhere"
            label="Everywhere"
            description="Every project, and missions outside projects."
          />
          <Choice
            id={id}
            value="outside-projects"
            label="Outside projects"
            description="Only missions that aren’t in a project."
          />
          <Choice
            id={id}
            value="selected-projects"
            label="Selected projects"
            description="Only missions in the projects you pick."
          />
        </RadioGroup>
        {availability.type === "selected-projects" &&
          (projects.length === 0 ? (
            <p className={note}>No projects yet. Add one in Settings › Projects.</p>
          ) : (
            <>
              <CheckList
                label="Projects"
                items={projects.map((project) => ({ key: project.id, label: project.name }))}
                checked={picked}
                disabled={editor.disabled}
                onCheckedChange={(projectId, on) =>
                  editor.change({
                    availability: {
                      type: "selected-projects",
                      projectIds: toggled(picked, projectId, on),
                    },
                  })
                }
              />
              {!projects.some((project) => picked.includes(project.id)) && (
                <p className={note}>
                  Pick at least one project. Until then, this agent works nowhere.
                </p>
              )}
            </>
          ))}
      </div>
    </SettingsSection>
  );
}

type SkillsLoad =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; skills: ReadonlyArray<Skill> };

function useInstalledSkills() {
  const [load, setLoad] = useState<SkillsLoad>({ status: "loading" });

  const refresh = useCallback(async () => {
    setLoad({ status: "loading" });

    try {
      setLoad({ status: "ready", skills: await desktop.listSkills() });
    } catch (failure) {
      setLoad({ status: "error", message: userMessage(failure) });
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { load, refresh };
}

const skillTypes: ReadonlyArray<BotSkills["type"]> = ["all", "none", "selected"];

function SkillsSection({ editor }: { editor: AgentEditor }) {
  const id = useId();
  const { load, refresh } = useInstalledSkills();
  const { skills } = editor.value;
  const picked = skills.type === "selected" ? skills.names : [];
  const remembered = useRef(picked);

  if (picked.length > 0) remembered.current = picked;

  const choose = (value: string) => {
    const type = skillTypes.find((item) => item === value);

    if (type)
      editor.change({
        skills:
          type === "selected"
            ? { type, names: remembered.current }
            : { type: type === "none" ? "none" : "all" },
      });
  };

  const installed = load.status === "ready" ? load.skills : [];
  const items: ReadonlyArray<CheckItem> = [
    ...installed.map((skill) => ({
      key: skill.name,
      label: skill.name,
      description: skill.description || undefined,
    })),
    ...picked
      .filter((name) => !installed.some((skill) => skill.name === name))
      .map((name) => ({ key: name, label: name, badge: "Not installed" })),
  ];

  return (
    <SettingsSection
      title="Skills"
      description="Instructions the agent loads when a task needs them. Manage them in Settings › Skills."
    >
      <div className="space-y-3">
        <RadioGroup
          aria-label="Skills"
          value={skills.type}
          disabled={editor.disabled}
          onValueChange={choose}
        >
          <Choice
            id={id}
            value="all"
            label="All skills"
            description="Every installed skill, including ones you add later."
          />
          <Choice id={id} value="none" label="No skills" description="Works without any skill." />
          <Choice
            id={id}
            value="selected"
            label="Selected skills"
            description="Only the skills you pick."
          />
        </RadioGroup>
        {skills.type === "selected" &&
          (load.status === "loading" ? (
            <div aria-busy="true" aria-label="Loading skills" className={`${settingsCard} p-4`}>
              <Skeleton className="h-4 w-40" />
              <Skeleton className="mt-3 h-4 w-56" />
            </div>
          ) : load.status === "error" ? (
            <Alert variant="destructive">
              <AlertTitle>Couldn’t load skills</AlertTitle>
              <AlertDescription>{load.message}</AlertDescription>
              <AlertAction>
                <Button type="button" variant="outline" size="sm" onClick={() => void refresh()}>
                  Try again
                </Button>
              </AlertAction>
            </Alert>
          ) : items.length === 0 ? (
            <p className={note}>
              No skills yet. Create one or add one from skills.sh in Settings › Skills.
            </p>
          ) : (
            <>
              <CheckList
                label="Skills"
                items={items}
                checked={picked}
                disabled={editor.disabled}
                onCheckedChange={(name, on) =>
                  editor.change({ skills: { type: "selected", names: toggled(picked, name, on) } })
                }
              />
              {picked.length === 0 && (
                <p className={note}>No skill picked yet, so this agent loads none.</p>
              )}
            </>
          ))}
      </div>
    </SettingsSection>
  );
}

function serverNote(server: McpServer | undefined) {
  if (!server) return "Not set up";
  if (!server.enabled) return "Turned off";

  return undefined;
}

function McpSection({ editor }: { editor: AgentEditor }) {
  const { view } = useDesktopState();
  const servers = view.status === "ready" ? view.snapshot.mcpServers : [];
  const { mcpServers } = editor.value;
  const items: ReadonlyArray<CheckItem> = [
    ...servers.map((server) => ({
      key: server.name,
      label: server.name,
      description: server.description || undefined,
      badge: serverNote(server),
    })),
    ...mcpServers
      .filter((name) => !servers.some((server) => server.name === name))
      .map((name) => ({ key: name, label: name, badge: serverNote(undefined) })),
  ];

  return (
    <SettingsSection
      title="MCP servers"
      description="The servers whose tools this agent can use. Pi itself uses every server that’s turned on."
    >
      {items.length === 0 ? (
        <div className={settingsCard}>
          <SettingsRow
            icon={<IconPlugin1 />}
            title="No MCP servers yet"
            description="Add one in Settings › MCP servers to give agents tools like a browser or an issue tracker."
          />
        </div>
      ) : (
        <CheckList
          label="MCP servers"
          items={items}
          checked={mcpServers}
          disabled={editor.disabled}
          onCheckedChange={(name, on) =>
            editor.change({ mcpServers: toggled(mcpServers, name, on) })
          }
        />
      )}
    </SettingsSection>
  );
}
