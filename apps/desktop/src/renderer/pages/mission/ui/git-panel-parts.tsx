import { IconArrowDown } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowDown";
import { IconArrowUp } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowUp";
import { IconBranch } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBranch";
import { IconChevronDownSmall } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronDownSmall";
import { IconCloudUpload } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCloudUpload";
import { IconDotGrid1x3Horizontal } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDotGrid1x3Horizontal";
import { IconPullRequest } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPullRequest";
import { IconSparklesTwo } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSparklesTwo";
import type { WorkspaceBranch, WorkspaceGitAction, WorkspacePullRequest } from "@chef/domain";
import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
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
import { ButtonGroup } from "@chef/ui/components/button-group";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@chef/ui/components/input-group";
import { Kbd, KbdGroup } from "@chef/ui/components/kbd";
import { Spinner } from "@chef/ui/components/spinner";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { changeRequestReference, forgeCopy } from "../../../shared/lib/forge-copy";
import type { FileChange } from "./ChangedFileRow";
import {
  ChecksSummary,
  creatableBranches,
  isOpen,
  PullRequestStateIcon,
} from "./pull-request-parts";

type Kind = WorkspaceGitAction["kind"];

const modifier = navigator.platform.startsWith("Mac") ? "⌘" : "Ctrl";
const subjectLimit = 72;

const busyLabels: Partial<Record<Kind, string>> = {
  push: "Pushing…",
  pull: "Pulling…",
  fetch: "Fetching…",
};

function syncAction(branch: WorkspaceBranch): { kind: "push" | "pull"; label: string } | null {
  if (!branch.name) return null;

  if (!branch.upstream)
    return branch.publishRemote ? { kind: "push", label: "Publish branch" } : null;

  if (branch.behind > 0) return { kind: "pull", label: `Pull ${branch.behind}` };
  if (branch.ahead > 0) return { kind: "push", label: `Push ${branch.ahead}` };

  return null;
}

export function BranchCard({
  branch,
  pullRequest,
  pending,
  disabled,
  refresh,
  onAction,
  onShowPullRequest,
}: {
  branch: WorkspaceBranch;
  pullRequest: WorkspacePullRequest | undefined;
  pending: Kind | undefined;
  disabled: boolean;
  refresh: ReactNode;
  onAction(kind: "push" | "pull" | "fetch"): void;
  onShowPullRequest(): void;
}) {
  const sync = syncAction(branch);
  const SyncIcon = !sync
    ? null
    : !branch.upstream
      ? IconCloudUpload
      : sync.kind === "pull"
        ? IconArrowDown
        : IconArrowUp;

  const syncing = pending === "push" || pending === "pull" || pending === "fetch";

  return (
    <div className="divide-y rounded-lg border">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex min-w-0 items-center gap-2 text-sm">
            <IconBranch aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            {branch.name ? (
              <span className="truncate font-mono text-xs font-medium" title={branch.name}>
                {branch.name}
              </span>
            ) : (
              <span className="truncate text-muted-foreground">Detached HEAD</span>
            )}
            {branch.upstream ? (
              <span className="flex min-w-0 shrink-0 items-center gap-2 text-xs text-muted-foreground">
                <span aria-hidden="true">→</span>
                <span className="sr-only">tracking</span>
                <span className="truncate font-mono" title={branch.upstream}>
                  {branch.name && branch.upstream.endsWith(`/${branch.name}`)
                    ? branch.upstream.slice(0, -branch.name.length - 1)
                    : branch.upstream}
                </span>
                {branch.ahead > 0 || branch.behind > 0 ? (
                  <span
                    role="img"
                    aria-label={`${branch.ahead} to push, ${branch.behind} to pull`}
                    className="flex shrink-0 items-center gap-1.5 tabular-nums"
                  >
                    {branch.ahead > 0 && (
                      <span className="inline-flex items-center">
                        <IconArrowUp aria-hidden="true" className="size-3" />
                        {branch.ahead}
                      </span>
                    )}
                    {branch.behind > 0 && (
                      <span className="inline-flex items-center">
                        <IconArrowDown aria-hidden="true" className="size-3" />
                        {branch.behind}
                      </span>
                    )}
                  </span>
                ) : (
                  <span className="shrink-0">· Up to date</span>
                )}
              </span>
            ) : (
              branch.name && (
                <span className="shrink-0 text-xs text-muted-foreground">· Not published</span>
              )
            )}
          </div>
          <LastCommit branch={branch} />
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {syncing && pending !== sync?.kind && (
            <span className="flex items-center gap-1.5 px-1 text-xs text-muted-foreground">
              <Spinner aria-hidden="true" />
              {busyLabels[pending]}
            </span>
          )}
          {sync && SyncIcon && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled}
              onClick={() => onAction(sync.kind)}
            >
              {syncing && pending === sync.kind ? (
                <Spinner data-icon="inline-start" aria-hidden="true" />
              ) : (
                <SyncIcon data-icon="inline-start" aria-hidden="true" />
              )}
              {syncing && pending === sync.kind ? busyLabels[sync.kind] : sync.label}
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="More Git actions"
                  title="More Git actions"
                  disabled={disabled}
                />
              }
            >
              <IconDotGrid1x3Horizontal aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem
                disabled={!branch.upstream && !branch.publishRemote}
                onClick={() => onAction("fetch")}
              >
                Fetch
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!branch.upstream} onClick={() => onAction("pull")}>
                Pull
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!branch.name || (!branch.upstream && !branch.publishRemote)}
                onClick={() => onAction("push")}
              >
                {branch.upstream ? "Push" : "Publish branch"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {refresh}
        </div>
      </div>
      <PullRequestRow entry={pullRequest} onShow={onShowPullRequest} />
    </div>
  );
}

function PullRequestRow({
  entry,
  onShow,
}: {
  entry: WorkspacePullRequest | undefined;
  onShow(): void;
}) {
  if (!entry) return null;
  const { result, provider } = entry;
  const { request } = forgeCopy(provider);

  if (result.status === "found") {
    const { pullRequest } = result;
    const reference = changeRequestReference(provider, pullRequest.number);

    return (
      <div className="flex min-w-0 items-center gap-2 px-3 py-2 text-sm">
        <span className="flex shrink-0 [&_svg]:size-4">
          <PullRequestStateIcon pullRequest={pullRequest} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">
            <span className="text-muted-foreground tabular-nums">{reference}</span>{" "}
            {pullRequest.title}
          </span>
          {isOpen(pullRequest) && (
            <span className="block text-xs text-muted-foreground">
              <ChecksSummary checks={pullRequest.checks} loaded provider={provider} />
            </span>
          )}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={`View ${request} ${reference}`}
          onClick={onShow}
        >
          View
        </Button>
      </div>
    );
  }

  if (!creatableBranches(entry)) return null;

  return (
    <div className="flex min-w-0 items-center gap-2 px-3 py-2 text-sm">
      <IconPullRequest aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate text-muted-foreground">{`No ${request} yet`}</span>
      <Button type="button" variant="outline" size="sm" onClick={onShow}>
        {`Create ${request}`}
      </Button>
    </div>
  );
}

export function CommitBox({
  missionId,
  repositoryId,
  staged,
  unstaged,
  branch,
  pending,
  disabled,
  onCommit,
}: {
  missionId: string;
  repositoryId: string;
  staged: number;
  unstaged: number;
  branch: WorkspaceBranch;
  pending: Kind | undefined;
  disabled: boolean;
  onCommit(action: { message: string; amend: boolean; push: boolean }): Promise<boolean>;
}) {
  const id = useId();
  const [message, setMessage] = useState("");
  const [writing, setWriting] = useState(false);
  const [writeError, setWriteError] = useState<string>();
  const request = useRef<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const all = staged === 0;
  const files = all ? unstaged : staged;
  const committing = pending === "commit";
  const canPush = Boolean(branch.name && (branch.upstream || branch.publishRemote));
  const alreadyPushed = Boolean(branch.upstream) && branch.ahead === 0;
  const canAmend = branch.lastCommit !== null && !alreadyPushed;
  const ready = !disabled && !committing && !writing && files > 0 && message.trim() !== "";
  const subject = message.split("\n", 1)[0]!.trim().length;

  useEffect(
    () => () => {
      const active = request.current;

      request.current = null;

      if (active) void desktop.cancelCommitMessage(active).catch(() => undefined);
    },
    [],
  );

  async function commit(options: { amend: boolean; push: boolean }) {
    if (await onCommit({ message, ...options })) setMessage("");
  }

  function submit(event: FormEvent) {
    event.preventDefault();

    if (ready) void commit({ amend: false, push: false });
  }

  async function generate() {
    if (request.current) return;
    const requestId = crypto.randomUUID();

    request.current = requestId;
    setWriting(true);
    setWriteError(undefined);

    try {
      const written = await desktop.generateCommitMessage({
        requestId,
        missionId,
        repositoryId,
        draft: message,
      });

      if (request.current !== requestId) return;
      setMessage(written);
      requestAnimationFrame(() => {
        const field = input.current;

        if (!field) return;
        field.focus();
        field.setSelectionRange(field.value.length, field.value.length);
      });
    } catch (cause) {
      if (request.current === requestId) setWriteError(userMessage(cause));
    } finally {
      if (request.current === requestId) {
        request.current = null;
        setWriting(false);
      }
    }
  }

  function stop() {
    const active = request.current;

    request.current = null;
    setWriting(false);

    if (active) void desktop.cancelCommitMessage(active).catch(() => undefined);
  }

  return (
    <form aria-label="Commit" onSubmit={submit} className="space-y-2">
      <label htmlFor={`${id}-message`} className="sr-only">
        Commit message
      </label>
      <InputGroup>
        <InputGroupTextarea
          ref={input}
          id={`${id}-message`}
          aria-describedby={`${id}-hint`}
          aria-busy={writing || undefined}
          placeholder="Summary on the first line, details below"
          value={message}
          readOnly={writing || committing}
          onChange={(event) => setMessage(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) submit(event);
          }}
          className="max-h-60 min-h-16"
        />
        <InputGroupAddon align="block-end">
          {writing ? (
            <>
              <span role="status" className="flex min-w-0 items-center gap-1.5 text-xs">
                <IconSparklesTwo aria-hidden="true" className="size-3.5 shrink-0" />
                <ThinkingShimmer className="truncate">Writing a commit message…</ThinkingShimmer>
              </span>
              <InputGroupButton size="xs" onClick={stop}>
                Stop
              </InputGroupButton>
            </>
          ) : (
            <InputGroupButton
              size="xs"
              aria-label="Generate commit message"
              title={
                message.trim()
                  ? "Rewrite this message from the changes, keeping what you wrote"
                  : "Write a message from the changes with AI"
              }
              disabled={committing || files === 0}
              onClick={() => void generate()}
            >
              <IconSparklesTwo data-icon="inline-start" aria-hidden="true" />
              Generate
            </InputGroupButton>
          )}
          {subject > 50 && (
            <span
              title={`Keep the first line under ${subjectLimit} characters`}
              className={`ml-auto text-xs tabular-nums ${subject > subjectLimit ? "text-destructive" : "text-muted-foreground"}`}
            >
              {subject}/{subjectLimit}
            </span>
          )}
        </InputGroupAddon>
      </InputGroup>
      <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
        <p
          id={`${id}-hint`}
          className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground"
        >
          <span>
            {files === 0
              ? "Nothing to commit."
              : all
                ? `Nothing staged — commits all ${unstaged} ${unstaged === 1 ? "change" : "changes"}.`
                : `${staged} staged ${staged === 1 ? "change" : "changes"}.`}
          </span>
          {files > 0 && (
            <KbdGroup>
              <Kbd>{modifier}</Kbd>
              <Kbd>↵</Kbd>
              <span className="sr-only">to commit</span>
            </KbdGroup>
          )}
        </p>
        <ButtonGroup>
          <Button type="submit" size="sm" disabled={!ready}>
            {committing && <Spinner data-icon="inline-start" aria-hidden="true" />}
            {committing ? "Committing…" : all ? "Commit all" : "Commit"}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  size="icon-sm"
                  aria-label="More commit actions"
                  disabled={disabled || committing || writing}
                />
              }
            >
              <IconChevronDownSmall aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem
                disabled={!ready || !canPush}
                onClick={() => void commit({ amend: false, push: true })}
              >
                {all ? "Commit all and push" : "Commit and push"}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                disabled={!canAmend}
                onClick={() => void commit({ amend: true, push: false })}
              >
                {message.trim() ? "Amend last commit" : "Amend last commit, keep message"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </ButtonGroup>
      </div>
      {writeError && (
        <p role="alert" className="text-xs text-destructive">
          {writeError}
        </p>
      )}
    </form>
  );
}

function LastCommit({ branch }: { branch: WorkspaceBranch }) {
  if (!branch.lastCommit) return null;
  const pushed = Boolean(branch.upstream) && branch.ahead === 0;

  return (
    <p
      className="flex min-w-0 items-center gap-1.5 pl-6 text-xs text-muted-foreground"
      title={branch.lastCommit.message}
    >
      <span className="sr-only">Last commit: </span>
      <span className="shrink-0 font-mono">{branch.lastCommit.hash.slice(0, 7)}</span>
      <span className="min-w-0 truncate">{branch.lastCommit.subject}</span>
      {!pushed && <span className="shrink-0">· not pushed</span>}
    </p>
  );
}

export function DiscardDialog({
  files,
  onCancel,
  onConfirm,
}: {
  files: ReadonlyArray<FileChange> | undefined;
  onCancel(): void;
  onConfirm(): void;
}) {
  const deletes = files?.filter((file) => file.status === "untracked").length ?? 0;
  const only = files?.length === 1 ? files[0] : undefined;

  return (
    <AlertDialog
      open={files !== undefined}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {only
              ? `Discard changes to ${only.path.slice(only.path.lastIndexOf("/") + 1)}?`
              : `Discard ${files?.length ?? 0} changes?`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {deletes > 0
              ? `${deletes === 1 && only ? "This new file is" : `${deletes} new ${deletes === 1 ? "file is" : "files are"}`} deleted. This can't be undone.`
              : "Your working tree changes are lost. This can't be undone."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Button type="button" variant="destructive" onClick={onConfirm}>
            Discard
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
