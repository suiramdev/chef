import { assistsDrafts, type AssistantChoice } from "@chef/client-runtime/drafts";
import { formatCompactRelativeTime } from "@chef/client-runtime/relative-time";
import {
  defaultDraftTitle,
  draftTitleLimit,
  type Draft,
  type DraftAssist,
  type Project,
} from "@chef/domain";
import type { MarkdownDocumentHandle } from "@chef/ui/components/markdown-document";
import { useEffect, useImperativeHandle, useRef, useState, type Ref, type RefObject } from "react";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { isLaunchable, unwrittenDraftMessage, useLaunchDraft } from "../model/launch";
import { AskAiBar, type AskAiPhase, type AskAiRequest } from "./AskAiBar";
import { DeleteDraftDialog } from "./DeleteDraftDialog";
import {
  DraftEditorHeaderView,
  DraftEditorView,
  DraftHistoryView,
  type Assist,
} from "./DraftEditorView";

type Content = { title: string; body: string };

type SaveState = { status: "saved" | "saving" } | { status: "error"; message: string };

export type DraftEditorHandle = {
  launch(): void;
  discard(): void;
};

const saveDelay = 500;

function contentOf(title: string, body: string): Content {
  return { title: title.trim() || defaultDraftTitle, body };
}

function sameContent(a: Content | null, b: Content) {
  return a !== null && a.title === b.title && a.body === b.body;
}

function phaseOf(job: DraftAssist | undefined, askError: string | null): AskAiPhase {
  switch (job?.status) {
    case "working":
      return { kind: "working", instruction: job.instruction };
    case "applied":
      return { kind: "applied", instruction: job.instruction, retitled: job.retitled };
    case "failed":
      return { kind: "compose", error: job.message };
    case undefined:
      return { kind: "compose", error: askError };
  }
}

function assistOf(working: boolean, landed: boolean): Assist {
  if (working) return "working";
  if (landed) return "landed";

  return "idle";
}

function ago(timestamp: string, now: number) {
  const relative = formatCompactRelativeTime(timestamp, Math.max(now, Date.parse(timestamp)));

  return relative === "now" ? "just now" : `${relative} ago`;
}

export function DraftEditor({
  ref,
  draft,
  project,
  now,
  headingRef,
  onClose,
  onDeleted,
}: {
  ref?: Ref<DraftEditorHandle>;
  draft: Draft;
  project: Project;
  now: number;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onClose(): void;
  onDeleted(): void;
}) {
  const launchDraft = useLaunchDraft();
  const { view } = useDesktopState();
  const editor = useRef<MarkdownDocumentHandle>(null);
  const [title, setTitle] = useState(draft.title === defaultDraftTitle ? "" : draft.title);
  const latestTitle = useRef(title);
  const [body, setBody] = useState(draft.body);
  const [ask, setAsk] = useState<{ selection: string | null } | null>(null);
  const [landed, setLanded] = useState(false);

  const [starting, setStarting] = useState<{
    requestId: string;
    instruction: string;
    revision: number | null;
  } | null>(null);

  const [askError, setAskError] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [save, setSave] = useState<SaveState>({ status: "saved" });
  const [launchError, setLaunchError] = useState<string>();
  const [launching, setLaunching] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [fresh] = useState(draft.title === defaultDraftTitle && draft.body === "");
  const pending = useRef<Content | null>(null);
  const persisted = useRef<Content | null>(contentOf(draft.title, draft.body));
  const saving = useRef(false);
  const echo = useRef(false);
  const sent = useRef<Content[]>([]);
  const startingId = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const snapshot = view.status === "ready" ? view.snapshot : undefined;
  const [assistant, setAssistant] = useState<AssistantChoice | null>(null);
  const assistants = snapshot?.agentAccounts.filter(assistsDrafts) ?? [];
  const fallback = assistants[0]?.id;

  const assistantChoice =
    assistant && assistants.some((account) => account.id === assistant.agentAccountId)
      ? assistant
      : fallback
        ? { agentAccountId: fallback, model: null, effort: null }
        : null;

  const stored = snapshot?.draftAssists.find((item) => item.draftId === draft.id);
  const job = stored?.requestId === dismissed ? undefined : stored;
  const starts =
    starting !== null &&
    (starting.revision === null || (snapshot?.revision ?? 0) < starting.revision);

  const phase: AskAiPhase = starts
    ? { kind: "working", instruction: starting.instruction }
    : phaseOf(job, askError);

  const working = phase.kind === "working";
  const shownAsk = ask ?? (job ? { selection: job.selection } : null);
  const assist = assistOf(working, landed);
  const seenAssist = useRef(stored);
  const seenContent = useRef<Content>({ title: draft.title, body: draft.body });

  const launchedMission = draft.launchedMissionId
    ? snapshot?.missions.find((mission) => mission.id === draft.launchedMissionId)
    : undefined;

  async function flush() {
    clearTimeout(timer.current);
    const next = pending.current;

    if (!next) return true;
    pending.current = null;
    persisted.current = next;
    sent.current = [...sent.current.slice(-19), next];
    saving.current = true;
    setSave({ status: "saving" });

    try {
      await desktop.request({ type: "update-draft", draftId: draft.id, ...next });

      if (!pending.current) setSave({ status: "saved" });

      return true;
    } catch (failure) {
      persisted.current = null;
      pending.current ??= next;
      setSave({ status: "error", message: userMessage(failure) });

      return false;
    } finally {
      saving.current = false;
    }
  }

  function schedule(nextTitle: string, nextBody: string) {
    const next = contentOf(nextTitle, nextBody);

    if (sameContent(persisted.current, next)) {
      clearTimeout(timer.current);
      pending.current = null;

      if (!saving.current) setSave({ status: "saved" });

      return;
    }

    pending.current = next;
    setSave({ status: "saving" });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), saveDelay);
  }

  useEffect(() => {
    const persist = () => void flush();
    window.addEventListener("pagehide", persist);

    return () => {
      window.removeEventListener("pagehide", persist);
      persist();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!landed) return;
    const settle = setTimeout(() => setLanded(false), 1000);

    return () => clearTimeout(settle);
  }, [landed]);

  // SAFETY: the daemon writes AI results into the stored draft. A stored change is shown unless unsaved edits would be lost or it echoes one of this editor's own saves, which can arrive late; a result that just landed is always shown.
  useEffect(() => {
    const before = seenAssist.current;
    seenAssist.current = stored;
    const applied =
      stored?.status === "applied" &&
      (before?.requestId !== stored.requestId || before.status !== "applied");

    if (applied) setLanded(true);
    const next = { title: draft.title, body: draft.body };
    const changed = !sameContent(seenContent.current, next);
    seenContent.current = next;

    if (!changed && !applied) return;
    if (pending.current || saving.current || sameContent(persisted.current, next)) return;
    if (!applied && sent.current.some((content) => sameContent(content, next))) return;
    persisted.current = next;
    show(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.title, draft.body, stored?.requestId, stored?.status]);

  function show(content: Content) {
    if (contentOf(latestTitle.current, "").title !== content.title)
      changeTitle(content.title === defaultDraftTitle ? "" : content.title);

    if (content.body === body) return;
    echo.current = true;
    setBody(content.body);
    editor.current?.setMarkdown(content.body);
  }

  function openAsk() {
    if (shownAsk || working) return;
    setAskError(null);
    setAsk({ selection: editor.current?.markSelection() ?? null });
  }

  function dismiss(requestId: string) {
    setDismissed(requestId);
    void desktop.cancelDraftImprovement(requestId).catch(() => undefined);
  }

  function closeAsk() {
    if (starts) dismiss(starting.requestId);
    else if (job) dismiss(job.requestId);

    startingId.current = null;
    setStarting(null);
    setAsk(null);
    setAskError(null);
    editor.current?.releaseSelection();
    requestAnimationFrame(() => editor.current?.focus());
  }

  function changeTitle(next: string) {
    latestTitle.current = next;
    setTitle(next);
  }

  async function runAi({ instruction, context }: AskAiRequest) {
    if (assistantChoice === null || startingId.current || working) return;
    const requestId = crypto.randomUUID();
    const selection = shownAsk?.selection ?? null;
    startingId.current = requestId;
    setAsk({ selection });
    setAskError(null);
    setStarting({ requestId, instruction, revision: null });

    try {
      if (!(await flush())) {
        startingId.current = null;
        setStarting(null);
        setAskError("Couldn’t save the draft, so the AI didn’t start. Try again.");

        return;
      }

      const started = await desktop.improveDraft({
        requestId,
        draftId: draft.id,
        projectId: project.id,
        agentAccountId: assistantChoice.agentAccountId,
        model: assistantChoice.model,
        effort: assistantChoice.effort,
        title: shownTitle,
        body,
        selection,
        instruction,
        context,
      });

      if (startingId.current !== requestId) {
        void desktop.cancelDraftImprovement(requestId).catch(() => undefined);

        return;
      }

      setStarting({ requestId, instruction, revision: started.revision });
    } catch (failure) {
      if (startingId.current !== requestId) return;
      setStarting(null);
      setAskError(userMessage(failure));
    } finally {
      if (startingId.current === requestId) startingId.current = null;
    }
  }

  function stopAi() {
    let requestId: string;

    if (starts) requestId = starting.requestId;
    else if (job?.status === "working") requestId = job.requestId;
    else return;

    setAsk(shownAsk);
    startingId.current = null;
    setStarting(null);
    dismiss(requestId);
  }

  function dismissError() {
    setAskError(null);

    if (job?.status !== "failed") return;
    setAsk(shownAsk);
    dismiss(job.requestId);
  }

  function undoAi() {
    if (job?.status === "applied") {
      show(job.previous);
      clearTimeout(timer.current);
      pending.current = job.previous;
      void flush();
    }

    closeAsk();
  }

  async function launch() {
    if (launching || working) return;

    if (!isLaunchable(body)) {
      setLaunchError(unwrittenDraftMessage);
      editor.current?.focus();

      return;
    }

    setLaunching(true);
    setLaunchError(undefined);

    if (!(await flush())) {
      setLaunching(false);

      return;
    }

    await launchDraft(draft);
  }

  function discard() {
    clearTimeout(timer.current);
    pending.current = null;
  }

  useImperativeHandle(ref, () => ({ launch: () => void launch(), discard }));

  const shownTitle = title.trim() || defaultDraftTitle;
  const retitled = stored?.status === "applied" && stored.retitled;
  const titleAssist: Assist =
    (assist === "working" && shownAsk?.selection === null) || (assist === "landed" && retitled)
      ? assist
      : "idle";

  return (
    <DraftEditorView
      headingRef={headingRef}
      documentRef={editor}
      heading={shownTitle}
      title={title}
      titleLimit={draftTitleLimit}
      titlePlaceholder={defaultDraftTitle}
      titleAssist={titleAssist}
      focusTitle={fresh}
      error={
        launchError ?? (save.status === "error" ? `Couldn’t save. ${save.message}` : undefined)
      }
      initialBody={draft.body}
      assist={assist}
      onAsk={openAsk}
      onTitleChange={(next) => {
        changeTitle(next);
        schedule(next, body);
      }}
      onTitleBlur={() => void flush()}
      onBodyChange={(next) => {
        setBody(next);

        if (echo.current) {
          echo.current = false;

          return;
        }

        setLaunchError(undefined);
        schedule(latestTitle.current, next);
      }}
      onFocusBody={(position) => editor.current?.focus(position)}
      header={
        <DraftEditorHeaderView
          projectName={project.name}
          title={shownTitle}
          save={save.status}
          working={working}
          launching={launching}
          launchable={!launching && !working && view.status === "ready"}
          onClose={onClose}
          onAsk={openAsk}
          onLaunch={() => void launch()}
          onDelete={() => setConfirmDelete(true)}
        />
      }
      history={
        <DraftHistoryView
          edited={ago(draft.updatedAt, now)}
          launched={draft.launchedAt ? ago(draft.launchedAt, now) : undefined}
          missionId={launchedMission?.id}
          missionName={launchedMission?.name}
        />
      }
      askBar={
        shownAsk && (
          <AskAiBar
            phase={phase}
            instruction={job?.instruction ?? ""}
            selection={shownAsk.selection}
            project={project}
            assistant={assistantChoice}
            onAssistantChange={setAssistant}
            onRun={(request) => void runAi(request)}
            onStop={stopAi}
            onDismissError={dismissError}
            onUndo={undoAi}
            onClose={closeAsk}
          />
        )
      }
      dialog={
        <DeleteDraftDialog
          draft={draft}
          title={shownTitle}
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          onDeleting={discard}
          onDeleted={onDeleted}
        />
      }
    />
  );
}
