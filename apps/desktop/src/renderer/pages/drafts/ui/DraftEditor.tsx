import { IconArrowLeft } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowLeft";
import { IconArrowUp } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowUp";
import { IconSparklesTwo } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSparklesTwo";
import { IconTrashCan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconTrashCan";
import { defaultDraftTitle, draftTitleLimit, type Draft, type Project } from "@chef/domain";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@chef/ui/components/alert-dialog";
import { Button } from "@chef/ui/components/button";
import { Input } from "@chef/ui/components/input";
import { Kbd } from "@chef/ui/components/kbd";
import {
  MarkdownDocument,
  type MarkdownDocumentHandle,
} from "@chef/ui/components/markdown-document";
import { Spinner } from "@chef/ui/components/spinner";
import { Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useId, useRef, useState, type RefObject } from "react";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { formatCompactRelativeTime } from "../../../shared/lib/relative-time";
import { AskAiPanel, type AskAiScope } from "./AskAiPanel";

type Content = { title: string; body: string };

type SaveState = { status: "saved" | "saving" } | { status: "error"; message: string };

const saveDelay = 500;

const askShortcut = navigator.platform.startsWith("Mac") ? "⌘J" : "Ctrl+J";

function contentOf(title: string, body: string): Content {
  return { title: title.trim() || defaultDraftTitle, body };
}

export function DraftEditor({
  draft,
  project,
  now,
  headingRef,
  onClose,
  onDeleted,
}: {
  draft: Draft;
  project: Project;
  now: number;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onClose(): void;
  onDeleted(): void;
}) {
  const id = useId();
  const navigate = useNavigate();
  const { view, refresh } = useDesktopState();
  const [title, setTitle] = useState(draft.title);
  const [body, setBody] = useState(draft.body);
  const [ask, setAsk] = useState<AskAiScope | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const editor = useRef<MarkdownDocumentHandle>(null);

  const [save, setSave] = useState<SaveState>({ status: "saved" });
  const [launchError, setLaunchError] = useState<string>();
  const [launching, setLaunching] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [fresh] = useState(draft.title === defaultDraftTitle && draft.body === "");
  const pending = useRef<Content | null>(null);
  const applyingAi = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const snapshot = view.status === "ready" ? view.snapshot : undefined;
  const agentAccountId =
    snapshot?.agentAccounts.find((account) => account.enabled && account.harnessId === "claude")
      ?.id ?? null;

  const launchedThread = draft.launchedThreadId
    ? snapshot?.threads.find((thread) => thread.id === draft.launchedThreadId)
    : undefined;

  async function flush() {
    clearTimeout(timer.current);
    const next = pending.current;

    if (!next) return true;
    pending.current = null;
    setSave({ status: "saving" });

    try {
      await desktop.request({ type: "update-draft", draftId: draft.id, ...next });

      if (!pending.current) setSave({ status: "saved" });

      return true;
    } catch (failure) {
      pending.current ??= next;
      setSave({ status: "error", message: userMessage(failure) });

      return false;
    }
  }

  function schedule(nextTitle: string, nextBody: string) {
    pending.current = contentOf(nextTitle, nextBody);
    setSave({ status: "saving" });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), saveDelay);
  }

  useEffect(() => {
    const save = () => void flush();
    window.addEventListener("pagehide", save);

    return () => {
      window.removeEventListener("pagehide", save);
      save();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function openAsk() {
    if (ask) return;
    setAsk({ selection: editor.current?.markSelection() ?? null });
  }

  function closeAsk() {
    setAsk(null);
    requestAnimationFrame(() => editor.current?.focus());
  }

  function accept(markdown: string) {
    applyingAi.current = true;

    if (ask?.selection) editor.current?.replaceMarkedSelection(markdown);
    else editor.current?.setMarkdown(markdown);

    closeAsk();
  }

  const changeAiBusy = useCallback((busy: boolean) => setAiBusy(busy), []);

  async function launch() {
    if (!body.trim()) {
      setLaunchError("Write the draft before launching it.");

      return;
    }

    setLaunching(true);
    setLaunchError(undefined);

    if (!(await flush())) {
      setLaunching(false);

      return;
    }

    await refresh();
    await navigate({
      to: "/",
      search: { projectId: project.id },
      state: { newThreadDraftId: draft.id },
    });
  }

  async function remove() {
    setDeleting(true);
    clearTimeout(timer.current);
    pending.current = null;

    try {
      await desktop.request({ type: "delete-draft", draftId: draft.id });
      setConfirmDelete(false);
      onDeleted();
    } catch (failure) {
      setSave({ status: "error", message: userMessage(failure) });
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="flex flex-col gap-5 px-6 pt-6 pb-16">
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="sm" className="lg:hidden" onClick={onClose}>
          <IconArrowLeft aria-hidden="true" />
          Drafts
        </Button>
        <span className="text-xs text-muted-foreground" role="status">
          {save.status === "saving"
            ? "Saving…"
            : save.status === "saved"
              ? `Saved · edited ${formatCompactRelativeTime(draft.updatedAt, now)}`
              : ""}
        </span>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            aria-keyshortcuts={askShortcut === "⌘J" ? "Meta+J" : "Control+J"}
            disabled={ask !== null}
            onMouseDown={(event) => event.preventDefault()}
            onClick={openAsk}
          >
            <IconSparklesTwo aria-hidden="true" />
            Ask AI
            <Kbd>{askShortcut}</Kbd>
          </Button>
          <Button
            size="sm"
            disabled={launching || aiBusy || view.status !== "ready"}
            onClick={() => void launch()}
          >
            {launching ? <Spinner /> : <IconArrowUp aria-hidden="true" />}
            Launch
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Delete draft ${draft.title}`}
            onClick={() => setConfirmDelete(true)}
          >
            <IconTrashCan aria-hidden="true" />
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <h2 ref={headingRef} tabIndex={-1} className="sr-only">
          {draft.title}
        </h2>
        <label htmlFor={`${id}-title`} className="text-xs font-medium text-muted-foreground">
          {`Title · ${project.name}`}
        </label>
        <Input
          id={`${id}-title`}
          value={title}
          maxLength={draftTitleLimit}
          placeholder={defaultDraftTitle}
          onChange={(event) => {
            setTitle(event.target.value);
            schedule(event.target.value, body);
          }}
          onBlur={() => void flush()}
          autoFocus={fresh}
          onFocus={(event) => fresh && event.currentTarget.select()}
        />
      </div>

      {save.status === "error" && (
        <p role="alert" className="text-sm text-destructive">
          {`Couldn’t save this draft. ${save.message}`}
        </p>
      )}

      {launchError && (
        <p role="alert" className="text-sm text-destructive">
          {launchError}
        </p>
      )}

      {ask && (
        <AskAiPanel
          scope={ask}
          body={body}
          projectId={project.id}
          agentAccountId={agentAccountId}
          onBusyChange={changeAiBusy}
          onAccept={accept}
          onClose={closeAsk}
        />
      )}

      <div
        onKeyDown={(event) => {
          if (event.key.toLowerCase() !== "j" || !(event.metaKey || event.ctrlKey)) return;
          event.preventDefault();
          openAsk();
        }}
      >
        <MarkdownDocument
          ref={editor}
          defaultValue={draft.body}
          onChange={(next) => {
            setBody(next);
            setLaunchError(undefined);
            schedule(title, next);

            if (!applyingAi.current) return;
            applyingAi.current = false;
            void flush();
          }}
          readOnly={aiBusy}
          placeholder={`Describe the feature. Type / for blocks, ${askShortcut} to ask AI.`}
          aria-label="Draft"
        />
      </div>

      <p className="text-sm text-pretty text-muted-foreground">
        Launch opens a new thread with this draft as its prompt. Pick the provider, model and
        workspace, then send. The draft stays here.
      </p>

      {draft.launchedAt && (
        <p className="text-sm text-muted-foreground">
          {`Launched ${formatCompactRelativeTime(draft.launchedAt, now)} ago`}
          {launchedThread && (
            <>
              {" · "}
              <Link
                to="/threads/$threadId"
                params={{ threadId: launchedThread.id }}
                className="text-foreground underline-offset-4 hover:underline"
              >
                {`Open “${launchedThread.name}”`}
              </Link>
            </>
          )}
        </p>
      )}

      <AlertDialog
        open={confirmDelete}
        onOpenChange={(next) => !deleting && setConfirmDelete(next)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{draft.title}”?</AlertDialogTitle>
            <AlertDialogDescription>
              The draft is removed for good. Threads it already started stay.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deleting}
              onClick={() => void remove()}
            >
              {deleting && <Spinner />}Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
