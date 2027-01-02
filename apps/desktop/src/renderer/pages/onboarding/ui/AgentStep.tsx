import { botAvatar, botDescriptionLimit, botNameLimit, botTitleLimit } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import { type FormEvent, useState } from "react";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { AgentAvatar, AgentAvatarBadge } from "../../../shared/ui/agent-avatar";
import {
  type AgentEditor,
  failedField,
  ModelRows,
  RandomAvatarButton,
  requiredText,
  TextInput,
  useInitialDraft,
  useTakenAvatars,
} from "../../../widgets/agent-form";
import { useSetupNavigation } from "../model/navigation";
import { usePreviewModel } from "../model/preview-model";
import { useRecruiter } from "../model/recruiter";
import {
  AddedAgentsView,
  AddedAgentView,
  AgentFormView,
  OwnAgentView,
  RecruiterLoadingView,
  RecruiterView,
} from "./AgentStepView";
import { SetupPage } from "./SetupPage";
import { SetupFooterView, SetupNoticeView } from "./SetupPageView";
import {
  PreviewAgentView,
  PreviewComposerView,
  PreviewMessageBoxView,
  PreviewRowView,
} from "./SetupPreviewView";

const formId = "setup-agent";

export function AgentStep() {
  const { view } = useDesktopState();
  const [mode, setMode] = useState<"choose" | "create">();
  const { next } = useSetupNavigation("agent");
  const added =
    view.status === "ready" && view.snapshot.bots.some((bot) => bot.archivedAt === null);

  if (mode === "create")
    return <CreateAgent onBack={() => setMode(added ? undefined : "choose")} onDone={next} />;

  return added && mode === undefined ? (
    <AddedAgents onCreate={() => setMode("create")} />
  ) : (
    <ChooseAgent onChoosing={() => setMode("choose")} onCreate={() => setMode("create")} />
  );
}

function AddedAgents({ onCreate }: { onCreate(): void }) {
  const { view } = useDesktopState();
  const { next, back } = useSetupNavigation("agent");
  const agents =
    view.status === "ready" ? view.snapshot.bots.filter((bot) => bot.archivedAt === null) : [];

  const [first] = agents;

  return (
    <SetupPage
      title="Your team has started"
      description="Mention an agent with @ in a mission, or open it from the sidebar to chat."
      preview={{
        main: first && (
          <PreviewAgentView
            avatar={<AgentAvatarBadge avatar={botAvatar(first)} large className="size-36" />}
            name={first.name}
            description={first.description || first.title}
          />
        ),
      }}
      footer={
        <SetupFooterView onBack={back}>
          <Button type="button" onClick={next}>
            Continue
          </Button>
        </SetupFooterView>
      }
    >
      <AddedAgentsView onAdd={onCreate}>
        {agents.map((agent) => (
          <AddedAgentView
            key={agent.id}
            avatar={<AgentAvatar avatar={botAvatar(agent)} className="size-8 shrink-0" />}
            name={agent.name}
            title={agent.title}
          />
        ))}
      </AddedAgentsView>
    </SetupPage>
  );
}

function ChooseAgent({ onChoosing, onCreate }: { onChoosing(): void; onCreate(): void }) {
  const { load, retry } = useRecruiter();
  const { next, back } = useSetupNavigation("agent");
  const model = usePreviewModel();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const agent = load.status === "ready" ? load.agent : undefined;

  async function add() {
    if (!agent || busy) return;
    onChoosing();
    setBusy(true);
    setFailure(undefined);

    try {
      await desktop.changeMarketplace({
        type: "install-marketplace-entry",
        kind: "agent",
        slug: agent.slug,
        name: agent.name,
      });

      next();
    } catch (cause) {
      setFailure(userMessage(cause));
      setBusy(false);
    }
  }

  return (
    <SetupPage
      title="Bring in your first agent"
      description="Each agent has one job, its own instructions and its own model. You can add as many as you need."
      preview={{
        main: agent ? (
          <PreviewAgentView
            avatar={
              <AgentAvatarBadge avatar={agent.avatar} mood="idle" large className="size-36" />
            }
            name={agent.name}
            description="Which job would you most like to stop doing?"
          />
        ) : (
          <PreviewComposerView model={model} />
        ),
        agent: !busy && (
          <PreviewRowView
            icon={agent && <AgentAvatar avatar={agent.avatar} className="size-4 shrink-0" />}
            label={agent?.name ?? "Your agent"}
            pending
          />
        ),
      }}
      footer={
        <SetupFooterView onBack={back} onSkip={busy ? undefined : next}>
          <Button type="button" disabled={!agent} loading={busy} onClick={() => void add()}>
            Add Recruiter
          </Button>
        </SetupFooterView>
      }
    >
      {agent ? (
        <RecruiterView
          avatar={<AgentAvatarBadge avatar={agent.avatar} large className="size-24" />}
          name={agent.name}
          error={failure}
        />
      ) : load.status === "error" ? (
        <SetupNoticeView
          title="Couldn’t download Recruiter"
          message={load.message}
          action={
            <Button type="button" size="sm" variant="outline" onClick={retry}>
              Try again
            </Button>
          }
        />
      ) : (
        <RecruiterLoadingView />
      )}
      <OwnAgentView disabled={busy} onCreate={onCreate} />
    </SetupPage>
  );
}

function CreateAgent({ onBack, onDone }: { onBack(): void; onDone(): void }) {
  const { view } = useDesktopState();
  const taken = useTakenAvatars();
  const [draft, setDraft] = useState(useInitialDraft());
  const [problems, setProblems] = useState<AgentEditor["problems"]>({});
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const name = draft.name.trim();
  const description = draft.description.trim();
  const model = usePreviewModel(draft.model);

  const editor: AgentEditor = {
    id: formId,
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

  function show(found: AgentEditor["problems"]) {
    setProblems(found);
    document.getElementById(`${formId}-${found.name ? "name" : "title"}`)?.focus();
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (busy) return;

    const bots = view.status === "ready" ? view.snapshot.bots : [];
    const exists = bots.some(
      (bot) => bot.archivedAt === null && bot.name.toLowerCase() === name.toLowerCase(),
    );

    const found = {
      name: !name
        ? requiredText.name
        : exists
          ? `You already have an agent named ${name}. Choose another name.`
          : undefined,
      title: draft.title.trim() ? undefined : requiredText.title,
    };

    if (found.name || found.title) return show(found);

    setBusy(true);
    setFailure(undefined);

    try {
      await desktop.createBot({
        type: "create-bot",
        harnessId: "chef",
        ...draft,
        name,
        title: draft.title.trim(),
        description,
        instructions: description,
      });

      onDone();
    } catch (cause) {
      const field = cause instanceof Error ? failedField(cause) : undefined;

      setBusy(false);

      if (field) show({ [field]: userMessage(cause) });
      else setFailure(userMessage(cause));
    }
  }

  return (
    <SetupPage
      title="Create your first agent"
      description="Start small. You can give it skills, tools and longer instructions later."
      preview={{
        main: (
          <PreviewAgentView
            avatar={
              <AgentAvatarBadge avatar={draft.avatar} mood="idle" large className="size-36" />
            }
            name={name || "Your agent"}
            description={description || draft.title || "What it does shows here."}
          >
            <PreviewMessageBoxView model={model} placeholder={`Message ${name || "your agent"}`} />
          </PreviewAgentView>
        ),
        agent: !busy && (
          <PreviewRowView
            icon={<AgentAvatar avatar={draft.avatar} className="size-4 shrink-0" />}
            label={name || "Your agent"}
            pending
          />
        ),
      }}
      footer={
        <SetupFooterView onBack={onBack} onSkip={busy ? undefined : onDone}>
          <Button type="submit" form={formId} loading={busy}>
            Create agent
          </Button>
        </SetupFooterView>
      }
    >
      <AgentFormView
        id={formId}
        avatar={<AgentAvatarBadge avatar={draft.avatar} large className="size-20" />}
        randomize={
          <RandomAvatarButton
            value={draft.avatar}
            taken={taken}
            disabled={busy}
            onValueChange={(avatar) => editor.change({ avatar })}
          />
        }
        model={<ModelRows editor={editor} />}
        error={failure}
        onSubmit={(event) => void create(event)}
      >
        <TextInput
          editor={editor}
          field="name"
          label="Name"
          hint="What you type after @ to address it."
          maxLength={botNameLimit}
          placeholder="For example, Basil"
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
          label="What should it do?"
          multiline={{ rows: 3 }}
          maxLength={botDescriptionLimit}
          placeholder="For example, Writes the code for a mission, runs the tests and explains what changed."
        />
      </AgentFormView>
    </SetupPage>
  );
}
