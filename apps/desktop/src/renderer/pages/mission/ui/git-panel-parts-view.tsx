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
import { Speck } from "@chef/ui/components/speck";
import { LoadingText } from "@chef/ui/components/spinner";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconAi } from "@pixilui/icons/react/ai";
import { IconArrowDown } from "@pixilui/icons/react/arrow-down";
import { IconArrowUp } from "@pixilui/icons/react/arrow-up";
import { IconCloudUpload } from "@pixilui/icons/react/cloud-upload";
import { IconDisclosure } from "@pixilui/icons/react/disclosure";
import { IconGitBranch } from "@pixilui/icons/react/git-branch";
import { IconMore } from "@pixilui/icons/react/more";
import { IconPullRequest } from "@pixilui/icons/react/pull-request";
import { useId, type FormEvent, type ReactNode, type Ref } from "react";

import { PullRequestStateIcon, type PullRequestState } from "./pull-request-parts-view";

type Kind = "stage" | "unstage" | "discard" | "commit" | "push" | "pull" | "fetch";

const modifier = navigator.platform.startsWith("Mac") ? "⌘" : "Ctrl";
const subjectLimit = 72;

const busyLabels: Partial<Record<Kind, string>> = {
  push: "Pushing…",
  pull: "Pulling…",
  fetch: "Fetching…",
};

function syncAction({
  name,
  upstream,
  publishable,
  ahead,
  behind,
}: {
  name: string | null;
  upstream: string | null;
  publishable: boolean;
  ahead: number;
  behind: number;
}): { kind: "push" | "pull"; label: string } | null {
  if (!name) return null;

  if (!upstream) return publishable ? { kind: "push", label: "Publish branch" } : null;

  if (behind > 0) return { kind: "pull", label: `Pull ${behind}` };
  if (ahead > 0) return { kind: "push", label: `Push ${ahead}` };

  return null;
}

export function BranchCardView({
  name,
  upstream,
  publishable,
  ahead,
  behind,
  lastCommit,
  pullRequest,
  pending,
  disabled,
  refresh,
  onAction,
}: {
  name: string | null;
  upstream: string | null;
  publishable: boolean;
  ahead: number;
  behind: number;
  lastCommit?: ReactNode;
  pullRequest?: ReactNode;
  pending?: Kind;
  disabled: boolean;
  refresh?: ReactNode;
  onAction(kind: "push" | "pull" | "fetch"): void;
}) {
  const sync = syncAction({ name, upstream, publishable, ahead, behind });
  const SyncIcon = !sync
    ? null
    : !upstream
      ? IconCloudUpload
      : sync.kind === "pull"
        ? IconArrowDown
        : IconArrowUp;

  const syncing = pending === "push" || pending === "pull" || pending === "fetch";

  return (
    <div className="divide-y rounded-control border">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
        <div className="min-w-0 flex-1 flex flex-col gap-0.5">
          <div className="flex min-w-0 items-center gap-2 text-body">
            <IconGitBranch aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            {name ? (
              <WithTooltip label={name}>
                <span className="truncate font-mono text-caption weight-semibold">{name}</span>
              </WithTooltip>
            ) : (
              <span className="truncate text-muted-foreground">Detached HEAD</span>
            )}
            {upstream ? (
              <span className="flex min-w-0 shrink-0 items-center gap-2 text-caption text-muted-foreground">
                <span aria-hidden="true">→</span>
                <span className="sr-only">tracking</span>
                <WithTooltip label={upstream}>
                  <span className="truncate font-mono">
                    {name && upstream.endsWith(`/${name}`)
                      ? upstream.slice(0, -name.length - 1)
                      : upstream}
                  </span>
                </WithTooltip>
                {ahead > 0 || behind > 0 ? (
                  <span
                    role="img"
                    aria-label={`${ahead} to push, ${behind} to pull`}
                    className="flex shrink-0 items-center gap-1.5 tabular-nums"
                  >
                    {ahead > 0 && (
                      <span className="inline-flex items-center">
                        <IconArrowUp aria-hidden="true" className="size-3" />
                        {ahead}
                      </span>
                    )}
                    {behind > 0 && (
                      <span className="inline-flex items-center">
                        <IconArrowDown aria-hidden="true" className="size-3" />
                        {behind}
                      </span>
                    )}
                  </span>
                ) : (
                  <span className="shrink-0">· Up to date</span>
                )}
              </span>
            ) : (
              name && (
                <span className="shrink-0 text-caption text-muted-foreground">· Not published</span>
              )
            )}
          </div>
          {lastCommit}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {syncing && pending !== sync?.kind && (
            <span className="flex items-center gap-1.5 px-1 text-caption text-muted-foreground">
              <Speck state="busy" />
              {busyLabels[pending]}
            </span>
          )}
          {sync && SyncIcon && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              loading={pending === sync.kind}
              disabled={disabled}
              onClick={() => onAction(sync.kind)}
            >
              <SyncIcon data-icon="inline-start" aria-hidden="true" />
              {sync.label}
            </Button>
          )}
          <DropdownMenu>
            <WithTooltip label="More Git actions">
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="More Git actions"
                    disabled={disabled}
                  />
                }
              >
                <IconMore aria-hidden="true" />
              </DropdownMenuTrigger>
            </WithTooltip>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem
                disabled={!upstream && !publishable}
                onClick={() => onAction("fetch")}
              >
                Fetch
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!upstream} onClick={() => onAction("pull")}>
                Pull
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!name || (!upstream && !publishable)}
                onClick={() => onAction("push")}
              >
                {upstream ? "Push" : "Publish branch"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {refresh}
        </div>
      </div>
      {pullRequest}
    </div>
  );
}

export function FoundPullRequestView({
  request,
  reference,
  title,
  state,
  checks,
  onShow,
}: {
  request: string;
  reference: string;
  title: string;
  state: PullRequestState;
  checks?: ReactNode;
  onShow(): void;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2 px-3 py-2 text-body">
      <span className="flex shrink-0 [&_svg]:size-4">
        <PullRequestStateIcon state={state} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate weight-semibold">
          <span className="text-muted-foreground tabular-nums">{reference}</span> {title}
        </span>
        {checks && <span className="block text-caption text-muted-foreground">{checks}</span>}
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

export function NoPullRequestView({ request, onShow }: { request: string; onShow(): void }) {
  return (
    <div className="flex min-w-0 items-center gap-2 px-3 py-2 text-body">
      <IconPullRequest aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate text-muted-foreground">{`No ${request} yet`}</span>
      <Button type="button" variant="outline" size="sm" onClick={onShow}>
        {`Create ${request}`}
      </Button>
    </div>
  );
}

export function CommitBoxView({
  inputRef,
  message,
  staged,
  unstaged,
  canPush,
  canAmend,
  committing = false,
  writing = false,
  writeError,
  disabled,
  onMessageChange,
  onCommit,
  onGenerate,
  onStop,
}: {
  inputRef?: Ref<HTMLTextAreaElement>;
  message: string;
  staged: number;
  unstaged: number;
  canPush: boolean;
  canAmend: boolean;
  committing?: boolean;
  writing?: boolean;
  writeError?: string;
  disabled: boolean;
  onMessageChange(message: string): void;
  onCommit(options: { amend: boolean; push: boolean }): void;
  onGenerate(): void;
  onStop(): void;
}) {
  const id = useId();
  const all = staged === 0;
  const files = all ? unstaged : staged;
  const ready = !disabled && !committing && !writing && files > 0 && message.trim() !== "";
  const subject = message.split("\n", 1)[0]!.trim().length;
  const generateNote = message.trim()
    ? "Rewrite this message from the changes, keeping what you wrote"
    : "Write a message from the changes with AI";

  function submit(event: FormEvent) {
    event.preventDefault();

    if (ready) onCommit({ amend: false, push: false });
  }

  return (
    <form aria-label="Commit" onSubmit={submit} className="flex flex-col gap-2">
      <label htmlFor={`${id}-message`} className="sr-only">
        Commit message
      </label>
      <InputGroup>
        <InputGroupTextarea
          ref={inputRef}
          id={`${id}-message`}
          aria-describedby={`${id}-hint`}
          aria-busy={writing || undefined}
          placeholder="Summary on the first line, details below"
          value={message}
          readOnly={writing || committing}
          onChange={(event) => onMessageChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) submit(event);
          }}
          className="max-h-60 min-h-16"
        />
        <InputGroupAddon align="block-end">
          {writing ? (
            <>
              <span
                data-working
                role="status"
                className="flex min-w-0 items-center gap-1.5 text-caption"
              >
                <LoadingText>Writing a commit message…</LoadingText>
              </span>
              <InputGroupButton size="xs" onClick={onStop}>
                Stop
              </InputGroupButton>
            </>
          ) : (
            <WithTooltip label={generateNote}>
              <InputGroupButton
                size="xs"
                aria-label="Generate commit message"
                aria-description={generateNote}
                disabled={committing || files === 0}
                onClick={onGenerate}
              >
                <IconAi data-icon="inline-start" aria-hidden="true" />
                Generate
              </InputGroupButton>
            </WithTooltip>
          )}
          {subject > 50 && (
            <WithTooltip label={`Keep the first line under ${subjectLimit} characters`}>
              <span
                className={`ml-auto text-caption tabular-nums ${subject > subjectLimit ? "text-destructive" : "text-muted-foreground"}`}
              >
                {subject}/{subjectLimit}
              </span>
            </WithTooltip>
          )}
        </InputGroupAddon>
      </InputGroup>
      <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
        <p
          id={`${id}-hint`}
          className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted-foreground"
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
          <Button type="submit" size="sm" loading={committing} disabled={!ready}>
            {all ? "Commit all" : "Commit"}
          </Button>
          <DropdownMenu>
            <WithTooltip label="More commit actions">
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
                <IconDisclosure aria-hidden="true" />
              </DropdownMenuTrigger>
            </WithTooltip>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem
                disabled={!ready || !canPush}
                onClick={() => onCommit({ amend: false, push: true })}
              >
                {all ? "Commit all and push" : "Commit and push"}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                disabled={!canAmend}
                onClick={() => onCommit({ amend: true, push: false })}
              >
                {message.trim() ? "Amend last commit" : "Amend last commit, keep message"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </ButtonGroup>
      </div>
      {writeError && (
        <p role="alert" className="text-caption text-destructive">
          {writeError}
        </p>
      )}
    </form>
  );
}

export function LastCommitView({
  hash,
  subject,
  message,
  pushed,
}: {
  hash: string;
  subject: string;
  message: string;
  pushed: boolean;
}) {
  return (
    <WithTooltip
      label={<span className="min-w-0 whitespace-pre-line wrap-anywhere">{message}</span>}
    >
      <p className="flex min-w-0 items-center gap-1.5 pl-6 text-caption text-muted-foreground">
        <span className="sr-only">Last commit: </span>
        <span className="shrink-0 font-mono">{hash.slice(0, 7)}</span>
        <span className="min-w-0 truncate">{subject}</span>
        {!pushed && <span className="shrink-0">· not pushed</span>}
      </p>
    </WithTooltip>
  );
}

export function DiscardDialogView({
  open,
  count,
  newFiles,
  fileName,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  count: number;
  newFiles: number;
  fileName?: string;
  onCancel(): void;
  onConfirm(): void;
}) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {fileName !== undefined
              ? `Discard changes to ${fileName}?`
              : `Discard ${count} changes?`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {newFiles > 0
              ? `${newFiles === 1 && fileName !== undefined ? "This new file is" : `${newFiles} new ${newFiles === 1 ? "file is" : "files are"}`} deleted. This can't be undone.`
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
