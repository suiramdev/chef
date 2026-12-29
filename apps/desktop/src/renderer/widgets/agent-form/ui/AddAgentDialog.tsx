import {
  allSkills,
  botDescriptionLimit,
  botInstructionsLimit,
  botNameLimit,
  botTitleLimit,
} from "@chef/domain";
import { FieldGroup } from "@chef/ui/components/field";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { SettingsCard } from "../../../shared/ui/settings-card";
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
import { editorId, lastStep, stepFocus } from "../model/steps";
import {
  AddAgentDialogView,
  AlwaysAskRowView,
  EmptyChoicesView,
  FailedSkillsView,
  IdentityStepView,
  LoadingSkillsView,
} from "./AddAgentDialogView";
import { AvatarOptions, randomAvatar, RandomAvatarButton } from "./AvatarPicker";
import { CheckList } from "./CheckList";
import { ModelRows } from "./ModelRows";
import { TextInput } from "./TextInput";

const capabilityKeys = [
  "model",
  "effort",
  "approvalMode",
  "availability",
  "skills",
  "mcpServers",
] as const;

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
    <AddAgentDialogView
      open={open}
      step={step}
      busy={busy}
      customized={customized}
      failure={failure}
      discarding={discarding}
      onLeave={leave}
      onBack={() => goTo(step - 1)}
      onCreate={() => void create()}
      onSubmit={submit}
      onDiscardingChange={setDiscarding}
      onDiscard={() => {
        setDiscarding(false);
        close();
      }}
    >
      {step === 0 && <IdentityStep editor={editor} />}
      {step === 1 && <PurposeStep editor={editor} />}
      {step === 2 && <CapabilitiesStep editor={editor} />}
    </AddAgentDialogView>
  );
}

function IdentityStep({ editor }: { editor: AgentEditor }) {
  const taken = useTakenAvatars();
  const choice = {
    value: editor.value.avatar,
    disabled: editor.disabled,
    onValueChange: (avatar: AgentDraft["avatar"]) => editor.change({ avatar }),
  };

  return (
    <IdentityStepView
      avatar={editor.value.avatar}
      randomize={<RandomAvatarButton {...choice} taken={taken} />}
      options={<AvatarOptions {...choice} />}
    >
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
    </IdentityStepView>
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

function CapabilitiesStep({ editor }: { editor: AgentEditor }) {
  const { load, refresh } = useInstalledSkills();
  const projects = useProjectChoices(editor);
  const skills = useSkillChoices(editor, load);
  const connectors = useConnectorChoices(editor);

  return (
    <>
      <SettingsCard>
        <ModelRows editor={editor} />
        <AlwaysAskRowView
          id={`${editor.id}-always-ask`}
          checked={editor.value.approvalMode === "ask"}
          disabled={editor.disabled}
          onCheckedChange={(checked) => editor.change({ approvalMode: checked ? "ask" : "auto" })}
        />
      </SettingsCard>
      <SettingsCard>
        <CheckList
          label="Projects"
          choices={projects}
          disabled={editor.disabled}
          summary={summaryOf(projects, "Only outside projects")}
        >
          {projects.items.length === 0 ? (
            <EmptyChoicesView>No projects yet. It will work in the ones you add.</EmptyChoicesView>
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
            <LoadingSkillsView />
          ) : load.status === "error" ? (
            <FailedSkillsView message={load.message} onRetry={() => void refresh()} />
          ) : skills.items.length === 0 ? (
            <EmptyChoicesView>No skills yet. Add one from the Marketplace.</EmptyChoicesView>
          ) : undefined}
        </CheckList>
        <CheckList
          label="Connectors"
          choices={connectors}
          disabled={editor.disabled}
          summary={connectors.items.length === 0 ? "None" : summaryOf(connectors)}
        >
          {connectors.items.length === 0 ? (
            <EmptyChoicesView>No connectors yet. Add one from the Marketplace.</EmptyChoicesView>
          ) : undefined}
        </CheckList>
      </SettingsCard>
    </>
  );
}
