import { IconArrowLeft } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowLeft";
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
import type { ComposerEditorValue } from "@chef/ui/components/composer-editor";
import { Input } from "@chef/ui/components/input";
import { Spinner } from "@chef/ui/components/spinner";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState, type RefObject } from "react";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { formatCompactRelativeTime } from "../../../shared/lib/relative-time";
import {
  PromptComposer,
  promptContext,
  PromptSubmit,
  storedComposerValue,
} from "../../../shared/ui/prompt-composer";

type Content = { title: string; prompt: string; mentions: Draft["mentions"] };

type SaveState = { status: "saved" | "saving" } | { status: "error"; message: string };

const saveDelay = 500;

function contentOf(title: string, value: ComposerEditorValue): Content {
  return {
    title: title.trim() || defaultDraftTitle,
    prompt: value.text,
    mentions: promptContext(value, []).mentions,
  };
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
  const [value, setValue] = useState(() =>
    storedComposerValue(draft.prompt, draft.mentions, project.repositories),
  );

  const [save, setSave] = useState<SaveState>({ status: "saved" });
  const [launchError, setLaunchError] = useState<string>();
  const [launching, setLaunching] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [fresh] = useState(draft.title === defaultDraftTitle && draft.prompt === "");
  const pending = useRef<Content | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const snapshot = view.status === "ready" ? view.snapshot : undefined;
  const agentAccountId = snapshot?.agentAccounts.find((account) => account.enabled)?.id ?? null;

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

  function schedule(nextTitle: string, nextValue: ComposerEditorValue) {
    pending.current = contentOf(nextTitle, nextValue);
    setSave({ status: "saving" });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), saveDelay);
  }

  useEffect(
    () => () => {
      void flush();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  async function launch() {
    if (!value.text.trim()) {
      setLaunchError("Write a prompt before launching this draft.");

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
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Delete draft ${draft.title}`}
          onClick={() => setConfirmDelete(true)}
        >
          <IconTrashCan aria-hidden="true" />
        </Button>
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
            schedule(event.target.value, value);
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

      <PromptComposer
        value={value}
        onValueChange={(next) => {
          setValue(next);
          setLaunchError(undefined);
          schedule(title, next);
        }}
        attachments={[]}
        onAttachmentsChange={() => undefined}
        attachable={false}
        projectId={project.id}
        threadId={null}
        agentAccountId={agentAccountId}
        repositories={project.repositories}
        onSubmit={() => void launch()}
        formLabel="Draft prompt"
        label="Prompt"
        placeholder="Describe the feature. Mention files with @, threads with #, skills with /."
        submitVerb="launch"
        error={launchError}
        submit={
          <PromptSubmit
            label="Launch in a new thread"
            busy={launching}
            disabled={launching || view.status !== "ready"}
          />
        }
      />

      <p className="text-sm text-pretty text-muted-foreground">
        Launching opens a new thread with this prompt. Pick the provider, model and workspace, then
        send. The draft stays here.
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
              The draft and its prompt are removed for good. Threads it already started stay.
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
