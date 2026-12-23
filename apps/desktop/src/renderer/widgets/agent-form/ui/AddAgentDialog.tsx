import {
  allSkills,
  botDescriptionLimit,
  botInstructionsLimit,
  botNameLimit,
  botTitleLimit,
} from "@chef/domain";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@chef/ui/components/alert-dialog";
import { Button } from "@chef/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import { FieldGroup } from "@chef/ui/components/field";
import { Skeleton } from "@chef/ui/components/skeleton";
import { Spinner } from "@chef/ui/components/spinner";
import { Switch } from "@chef/ui/components/switch";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { AgentAvatarBadge } from "../../../shared/ui/agent-avatar";
import { CommandError } from "../../../shared/ui/command-error";
import { SettingsCard, SettingsRow } from "../../../shared/ui/settings-card";
import { useAddAgentStore } from "../model/add-agent";
import {
  useConnectorChoices,
  useInstalledSkills,
  useProjectChoices,
  useSkillChoices,
  type Choices,
} from "../model/choices";
import {
  failedField,
  requiredText,
  same,
  useTakenAvatars,
  type AgentDraft,
  type AgentEditor,
  type TextField,
} from "../model/editor";
import { AvatarGrid, randomAvatar, RandomAvatarButton } from "./AvatarPicker";
import { CheckList, SkillsError } from "./CheckList";
import { ModelRows } from "./ModelRows";
import { TextInput } from "./TextInput";

const editorId = "new-agent";

const steps = ["Who it is", "What it does", "What it can use"] as const;

const lastStep = steps.length - 1;

const capabilityKeys = [
  "model",
  "effort",
  "approvalMode",
  "availability",
  "skills",
  "mcpServers",
] as const;

const stepPanelId = (step: number) => `${editorId}-step-${step}`;

const stepFocus = [`${editorId}-name`, `${editorId}-description`, stepPanelId(lastStep)] as const;

export function AddAgentDialog() {
  const { view } = useDesktopState();
  const visit = useAddAgentStore((state) => state.visit);

  return view.status === "ready" && visit > 0 ? <NewAgent key={visit} /> : null;
}

function useInitialDraft(): AgentDraft {
  const taken = useTakenAvatars();
  const { view } = useDesktopState();
  const [initial] = useState<AgentDraft>(() => ({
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
    mcpServers:
      view.status === "ready" ? view.snapshot.mcpServers.map((server) => server.name) : [],
  }));

  return initial;
}

function useOpenWhenListed(created: string | undefined, close: () => void) {
  const navigate = useNavigate();
  const { view } = useDesktopState();
  const listed =
    created !== undefined &&
    view.status === "ready" &&
    view.snapshot.bots.some((bot) => bot.id === created);

  useEffect(() => {
    if (!created || !listed) return;
    close();
    void navigate({ to: "/settings/agents/$agentId", params: { agentId: created } });
  }, [close, created, listed, navigate]);
}

function NewAgent() {
  const { view } = useDesktopState();
  const open = useAddAgentStore((state) => state.open);
  const close = useAddAgentStore((state) => state.close);
  const initial = useInitialDraft();
  const [draft, setDraft] = useState(initial);
  const [step, setStep] = useState(0);
  const [problems, setProblems] = useState<AgentEditor["problems"]>({});
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<string>();
  const [discarding, setDiscarding] = useState(false);
  const focusNext = useRef<string>(undefined);

  useOpenWhenListed(created, close);

  useEffect(() => {
    if (!focusNext.current || busy) return;
    document.getElementById(focusNext.current)?.focus();
    focusNext.current = undefined;
  }, [busy, problems, step]);

  const editor: AgentEditor = {
    id: editorId,
    value: draft,
    autosaves: false,
    disabled: busy,
    problems,
    change: (patch) => setDraft((current) => ({ ...current, ...patch })),
    type: (field, text) => {
      setDraft((current) => ({ ...current, [field]: text }));
      setProblems((current) => ({ ...current, [field]: undefined }));
    },
    commit: () => {},
  };

  const customized = capabilityKeys.some((key) => !same(draft[key], initial[key]));

  function goTo(next: number) {
    focusNext.current = stepFocus[next];
    setFailure(undefined);
    setStep(next);
  }

  function show(found: AgentEditor["problems"], field: TextField) {
    focusNext.current = `${editorId}-${field}`;
    setProblems(found);
    setStep(0);
  }

  function check() {
    const name = draft.name.trim();
    const bots = view.status === "ready" ? view.snapshot.bots : [];
    const taken = bots.some(
      (bot) => bot.archivedAt === null && bot.name.toLowerCase() === name.toLowerCase(),
    );

    const found = {
      name: !name
        ? requiredText.name
        : taken
          ? `You already have an agent named ${name}. Choose another name.`
          : undefined,
      title: draft.title.trim() ? undefined : requiredText.title,
    };

    if (!found.name && !found.title) return true;
    show(found, found.name ? "name" : "title");

    return false;
  }

  async function create() {
    if (busy || !check()) return;
    setBusy(true);
    setFailure(undefined);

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
      setCreated(bot.id);
    } catch (cause) {
      const field = cause instanceof Error ? failedField(cause) : undefined;

      setBusy(false);

      if (field) show({ [field]: userMessage(cause) }, field);
      else setFailure(userMessage(cause));
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (step === lastStep) void create();
    else if (step > 0 || check()) goTo(step + 1);
  }

  function leave() {
    if (busy) return;
    if (same(draft, initial)) close();
    else setDiscarding(true);
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && leave()}>
      <DialogContent
        size="lg"
        className="flex h-152 max-h-full flex-col"
        showCloseButton={!busy}
        initialFocus={() => document.getElementById(stepFocus[0])}
      >
        <form
          noValidate
          aria-label="Add agent"
          className="flex min-h-0 flex-1 flex-col gap-4"
          onSubmit={submit}
        >
          <DialogHeader>
            <DialogTitle>Add agent</DialogTitle>
          </DialogHeader>
          <StepProgress current={step} />
          <div
            key={step}
            id={stepPanelId(step)}
            role="group"
            aria-label={`${steps[step]}, step ${step + 1} of ${steps.length}`}
            tabIndex={-1}
            className="-mx-6 min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-1 outline-none"
          >
            {step === 0 && <IdentityStep editor={editor} />}
            {step === 1 && <PurposeStep editor={editor} />}
            {step === 2 && <CapabilitiesStep editor={editor} />}
          </div>
          {failure && <CommandError message={failure} />}
          <DialogFooter>
            {step === 0 ? (
              <Button type="button" variant="outline" onClick={leave}>
                Cancel
              </Button>
            ) : (
              <Button
                type="button"
                variant="ghost"
                className="sm:mr-auto"
                disabled={busy}
                onClick={() => goTo(step - 1)}
              >
                Back
              </Button>
            )}
            {step === 1 && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                aria-busy={busy || undefined}
                onClick={() => void create()}
              >
                {busy && <Spinner data-icon="inline-start" aria-hidden />}
                {busy ? "Adding…" : customized ? "Add agent" : "Use defaults and add"}
              </Button>
            )}
            <Button
              type="submit"
              disabled={busy}
              aria-busy={(busy && step === lastStep) || undefined}
              onClick={(event) => {
                if (event.detail > 1) event.preventDefault();
              }}
            >
              {busy && step === lastStep && <Spinner data-icon="inline-start" aria-hidden />}
              {step < lastStep ? "Next" : busy ? "Adding…" : "Add agent"}
            </Button>
          </DialogFooter>
        </form>
        <AlertDialog open={discarding} onOpenChange={setDiscarding}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Discard this agent?</AlertDialogTitle>
              <AlertDialogDescription>What you filled in will be lost.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep editing</AlertDialogCancel>
              <Button
                type="button"
                variant="destructive"
                onClick={() => {
                  setDiscarding(false);
                  close();
                }}
              >
                Discard
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}

function StepProgress({ current }: { current: number }) {
  return (
    <ol aria-label="Steps" className="grid grid-cols-3 gap-2">
      {steps.map((label, index) => (
        <li
          key={label}
          aria-current={index === current ? "step" : undefined}
          className="space-y-2 text-xs text-muted-foreground aria-[current=step]:font-medium aria-[current=step]:text-foreground"
        >
          <span
            aria-hidden="true"
            className={`block h-0.5 rounded-full transition-colors duration-150 motion-reduce:transition-none ${index <= current ? "bg-primary" : "bg-border"}`}
          />
          <span className="block">{label}</span>
        </li>
      ))}
    </ol>
  );
}

function IdentityStep({ editor }: { editor: AgentEditor }) {
  const labelId = useId();
  const taken = useTakenAvatars();
  const choice = {
    value: editor.value.avatar,
    disabled: editor.disabled,
    onValueChange: (avatar: AgentDraft["avatar"]) => editor.change({ avatar }),
  };

  return (
    <>
      <div className="flex items-start gap-4">
        <AgentAvatarBadge
          avatar={editor.value.avatar}
          mood="idle"
          large
          className="size-18 shrink-0"
        />
        <FieldGroup>
          <TextInput
            editor={editor}
            field="name"
            label="Name"
            hint="What you type after @ to address it."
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
        </FieldGroup>
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-4">
          <span id={labelId} className="text-sm font-medium">
            Avatar
          </span>
          <RandomAvatarButton {...choice} taken={taken} />
        </div>
        <AvatarGrid {...choice} labelledBy={labelId} className="grid-cols-6 sm:grid-cols-8" />
      </div>
    </>
  );
}

function PurposeStep({ editor }: { editor: AgentEditor }) {
  return (
    <FieldGroup>
      <TextInput
        editor={editor}
        field="description"
        label="Description"
        hint="Other agents read it to decide when to ask this one for help."
        multiline={{ rows: 2 }}
        maxLength={botDescriptionLimit}
        placeholder="For example, Implements features and fixes bugs across the codebase."
      />
      <TextInput
        editor={editor}
        field="instructions"
        label="Instructions"
        hint="Added to its system prompt for every message it answers."
        multiline={{ rows: 8, className: "min-h-52 max-h-64" }}
        maxLength={botInstructionsLimit}
        placeholder="How it works, what it should always or never do."
      />
    </FieldGroup>
  );
}

function summaryOf({ items, picked }: Choices, none = "None") {
  const count = items.filter((item) => picked.includes(item.key)).length;

  if (count === items.length) return "All";

  return count === 0 ? none : `${count} of ${items.length}`;
}

const emptyList = "border-t px-4 py-3 text-sm text-muted-foreground";

function CapabilitiesStep({ editor }: { editor: AgentEditor }) {
  const { load, refresh } = useInstalledSkills();
  const projects = useProjectChoices(editor);
  const skills = useSkillChoices(editor, load);
  const connectors = useConnectorChoices(editor);
  const alwaysAsk = `${editor.id}-always-ask`;

  return (
    <>
      <SettingsCard>
        <ModelRows editor={editor} />
        <SettingsRow
          title={<label htmlFor={alwaysAsk}>Always ask before acting</label>}
          description={
            <span id={`${alwaysAsk}-hint`}>Even when the mission approves automatically.</span>
          }
        >
          <Switch
            id={alwaysAsk}
            checked={editor.value.approvalMode === "ask"}
            disabled={editor.disabled}
            aria-describedby={`${alwaysAsk}-hint`}
            onCheckedChange={(checked) => editor.change({ approvalMode: checked ? "ask" : "auto" })}
          />
        </SettingsRow>
      </SettingsCard>
      <SettingsCard>
        <CheckList
          label="Projects"
          choices={projects}
          disabled={editor.disabled}
          summary={summaryOf(projects, "Only outside projects")}
        >
          {projects.items.length === 0 ? (
            <p className={emptyList}>No projects yet. It will work in the ones you add.</p>
          ) : undefined}
        </CheckList>
        <CheckList
          label="Skills"
          choices={skills}
          disabled={editor.disabled}
          summary={
            editor.value.skills.type === "all"
              ? "All"
              : load.status === "ready"
                ? summaryOf(skills)
                : ""
          }
        >
          {load.status === "loading" ? (
            <div aria-busy="true" aria-label="Loading skills" className="border-t p-4">
              <Skeleton className="h-4 w-40" />
            </div>
          ) : load.status === "error" ? (
            <div className="border-t p-3">
              <SkillsError message={load.message} onRetry={() => void refresh()} />
            </div>
          ) : skills.items.length === 0 ? (
            <p className={emptyList}>No skills yet. Add one from the Marketplace.</p>
          ) : undefined}
        </CheckList>
        <CheckList
          label="Connectors"
          choices={connectors}
          disabled={editor.disabled}
          summary={connectors.items.length === 0 ? "None" : summaryOf(connectors)}
        >
          {connectors.items.length === 0 ? (
            <p className={emptyList}>No connectors yet. Add one from the Marketplace.</p>
          ) : undefined}
        </CheckList>
      </SettingsCard>
    </>
  );
}
