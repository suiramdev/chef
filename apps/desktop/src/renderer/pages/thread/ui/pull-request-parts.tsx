import { IconCircleCheck } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleCheck";
import { IconCircleDotted } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleDotted";
import { IconCircleMinus } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleMinus";
import { IconCircleX } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleX";
import { IconMerged } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconMerged";
import { IconPullRequest } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPullRequest";
import { IconPullRequestClosedSimple } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPullRequestClosedSimple";
import { IconSparklesTwo } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSparklesTwo";
import type {
  GitHubBranch,
  PullRequest,
  PullRequestCheck,
  Repository,
  WorkspacePullRequest,
} from "@chef/domain";
import { pullRequestDescriptionLimit } from "@chef/protocol";
import { Button } from "@chef/ui/components/button";
import { Input } from "@chef/ui/components/input";
import { Spinner } from "@chef/ui/components/spinner";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";

import { desktop, RequestError, userMessage } from "../../../shared/api";
import { changeRequestReference, forgeCopy } from "../../../shared/lib/forge-copy";
import { conflictFixPrompt, type ThreadPrompt } from "../model/use-thread-prompt";
import { MarkdownEditor } from "./MarkdownEditor";

type Provider = WorkspacePullRequest["provider"];

export const stateLabels: Record<PullRequest["state"], string> = {
  open: "Open",
  draft: "Draft",
  merged: "Merged",
  closed: "Closed",
};

const checkLabels: Record<PullRequestCheck["state"], string> = {
  pending: "Pending",
  success: "Passed",
  failure: "Failed",
  skipped: "Skipped",
};

const checkIcons: Record<PullRequestCheck["state"], typeof IconCircleCheck> = {
  pending: IconCircleDotted,
  success: IconCircleCheck,
  failure: IconCircleX,
  skipped: IconCircleMinus,
};

const checkColors: Record<PullRequestCheck["state"], string> = {
  pending: "text-diff-modified-foreground",
  success: "text-diff-added-foreground",
  failure: "text-destructive",
  skipped: "text-muted-foreground",
};

function overallCheck(checks: ReadonlyArray<PullRequestCheck>): PullRequestCheck["state"] {
  if (checks.some((check) => check.state === "failure")) return "failure";
  if (checks.some((check) => check.state === "pending")) return "pending";

  return checks.some((check) => check.state === "success") ? "success" : "skipped";
}

export function checksSummary(checks: ReadonlyArray<PullRequestCheck>): string {
  if (checks.length === 0) return "No checks reported";
  const count = (state: PullRequestCheck["state"]) =>
    checks.filter((check) => check.state === state).length;

  return [
    count("failure") && `${count("failure")} failed`,
    count("pending") && `${count("pending")} pending`,
    count("success") && `${count("success")} passed`,
    count("skipped") && `${count("skipped")} skipped`,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function isOpen(pullRequest: PullRequest): boolean {
  return pullRequest.state === "open" || pullRequest.state === "draft";
}

export function PullRequestStateIcon({ pullRequest }: { pullRequest: PullRequest }) {
  const Icon =
    pullRequest.state === "merged"
      ? IconMerged
      : pullRequest.state === "closed"
        ? IconPullRequestClosedSimple
        : IconPullRequest;

  const color =
    pullRequest.state === "open"
      ? "text-diff-added-foreground"
      : pullRequest.state === "closed"
        ? "text-destructive"
        : "text-muted-foreground";

  return <Icon aria-hidden="true" className={`shrink-0 ${color}`} />;
}

export function ChecksSummary({
  checks,
  loaded,
  provider,
}: {
  checks: ReadonlyArray<PullRequestCheck>;
  loaded: boolean;
  provider: Provider;
}) {
  if (!loaded)
    return <span>{`Checks load when you refresh the ${forgeCopy(provider).request}.`}</span>;

  if (checks.length === 0) return <span>No checks reported</span>;

  const state = overallCheck(checks);
  const Icon = checkIcons[state];

  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      <Icon aria-hidden="true" className={`size-3.5 shrink-0 ${checkColors[state]}`} />
      <span className="truncate">{`Checks: ${checksSummary(checks)}`}</span>
    </span>
  );
}

export function ChecksList({
  pullRequest,
  provider,
}: {
  pullRequest: PullRequest;
  provider: Provider;
}) {
  return (
    <ul
      aria-label={`Checks for ${changeRequestReference(provider, pullRequest.number)}`}
      className="divide-y rounded-lg border"
    >
      {pullRequest.checks.map((check, index) => {
        const Icon = checkIcons[check.state];

        return (
          <li
            key={`${index}:${check.name}`}
            className="flex min-w-0 items-center gap-2.5 px-3 py-2 text-sm"
          >
            <Icon aria-hidden="true" className={`size-4 shrink-0 ${checkColors[check.state]}`} />
            <span className="min-w-0 flex-1 truncate">
              {check.url ? (
                <a
                  href={check.url}
                  target="_blank"
                  rel="noreferrer"
                  className="underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                >
                  {check.name}
                </a>
              ) : (
                check.name
              )}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">
              {checkLabels[check.state]}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function WorkspaceStatusMessage({
  result,
  provider,
}: {
  result: WorkspacePullRequest["result"];
  provider: Provider;
}) {
  if (result.status === "found") return null;
  const { name, request } = forgeCopy(provider);

  if (result.status === "unavailable")
    return (
      <p role="alert" className="text-sm text-destructive">
        {result.message}
      </p>
    );

  return (
    <p className="text-sm text-muted-foreground">
      {result.status === "none"
        ? !result.base
          ? `${result.head.repository} has no default branch to target, so a ${request} can't be created here.`
          : result.base.repository === result.head.repository &&
              result.base.branch === result.head.branch
            ? `This branch is published as ${result.head.repository}'s default branch ${result.base.branch}. Create a separate branch for this work, then create its ${request}.`
            : provider === "github" || provider === "gitlab"
              ? `No ${request} on ${name} yet.`
              : `No ${request} on this forge yet.`
        : result.status === "detached"
          ? `This checkout has no branch (detached HEAD), so no ${request} can match it.`
          : `This branch has no ${name} remote, so Chef can't look up its ${request}.`}
    </p>
  );
}

export function creatableBranches({
  result,
  provider,
}: Pick<WorkspacePullRequest, "result" | "provider">):
  | { head: GitHubBranch; base: GitHubBranch }
  | undefined {
  return provider !== "gitlab" &&
    result.status === "none" &&
    result.base !== null &&
    (result.base.repository !== result.head.repository || result.base.branch !== result.head.branch)
    ? { head: result.head, base: result.base }
    : undefined;
}

export function PullRequestForm({
  label,
  submitLabel,
  busyLabel,
  initialTitle,
  initialBody = "",
  note,
  fields,
  onSubmit,
  onCancel,
}: {
  label: string;
  submitLabel: string;
  busyLabel: string;
  initialTitle: string;
  initialBody?: string;
  note?: ReactNode;
  fields?: (busy: boolean) => ReactNode;
  onSubmit(fields: { title: string; body: string }): Promise<void>;
  onCancel(): void;
}) {
  const id = useId();
  const [title, setTitle] = useState(initialTitle);
  const [body, setBody] = useState(initialBody);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; field: "title" | "body" }>();
  const titleField = useRef<HTMLInputElement>(null);
  const bodyField = useRef<HTMLTextAreaElement>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (error && !busy) (error.field === "body" ? bodyField : titleField).current?.focus();
  }, [error, busy]);

  async function submit(event: FormEvent) {
    event.preventDefault();

    if (busy) return;

    if (body.length > pullRequestDescriptionLimit)
      return setError({
        message: `Shorten the description to ${pullRequestDescriptionLimit.toLocaleString("en-US")} characters or fewer.`,
        field: "body",
      });

    setBusy(true);
    setError(undefined);

    try {
      await onSubmit({ title, body });
    } catch (failure) {
      if (!mounted.current) return;
      setBusy(false);
      setError({
        message: userMessage(failure),
        field: failure instanceof RequestError && failure.field === "body" ? "body" : "title",
      });
    }
  }

  return (
    <form aria-label={label} className="w-full space-y-3" onSubmit={(event) => void submit(event)}>
      <div className="space-y-1.5">
        <label htmlFor={`${id}-title`} className="text-sm font-medium">
          Title
        </label>
        <Input
          id={`${id}-title`}
          ref={titleField}
          value={title}
          disabled={busy}
          aria-invalid={error?.field === "title"}
          aria-describedby={error?.field === "title" ? `${id}-error` : undefined}
          onChange={(event) => setTitle(event.target.value)}
          autoFocus
        />
      </div>
      {fields?.(busy)}
      <div className="space-y-1.5">
        <label htmlFor={`${id}-body`} className="text-sm font-medium">
          Description
        </label>
        <MarkdownEditor
          id={`${id}-body`}
          fieldRef={bodyField}
          value={body}
          disabled={busy}
          invalid={error?.field === "body"}
          describedBy={error?.field === "body" ? `${id}-error` : undefined}
          onChange={setBody}
        />
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
          {error.message}
        </p>
      )}
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={busy}>
          {busy && <Spinner data-icon="inline-start" aria-hidden />}
          {busy ? busyLabel : submitLabel}
        </Button>
      </div>
    </form>
  );
}

export function CreatePullRequest({
  threadId,
  repositoryId,
  branches,
  provider,
  defaultTitle,
  onCreated,
  onCancel,
}: {
  threadId: string;
  repositoryId: string;
  branches: { head: GitHubBranch; base: GitHubBranch };
  provider: Provider;
  defaultTitle: string;
  onCreated(pullRequest: PullRequest): void;
  onCancel(): void;
}) {
  const { head, base } = branches;
  const { request, cli } = forgeCopy(provider);

  return (
    <PullRequestForm
      label={`Create ${request}`}
      submitLabel={`Create ${request}`}
      busyLabel={`Creating ${request}…`}
      initialTitle={defaultTitle}
      note={`Creating publishes this branch's current commits to ${head.repository}:${head.branch} with your Git credentials, then opens a ${request} into ${base.repository}:${base.branch} with ${cli}.`}
      onCancel={onCancel}
      onSubmit={async ({ title, body }) =>
        onCreated(
          await desktop.createPullRequest({
            type: "create-pull-request",
            threadId,
            repositoryId,
            title,
            body,
          }),
        )
      }
    />
  );
}

export function useConflictFix(
  pullRequest: PullRequest,
  repository: Pick<Repository, "id" | "name">,
  prompt: ThreadPrompt | undefined,
  onSent?: () => void,
) {
  const reasonId = useId();
  const [error, setError] = useState<string>();
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  if (!prompt) return undefined;

  const reason = error ?? prompt.unavailable;

  return {
    reason: reason && (
      <span
        id={reasonId}
        role={error ? "alert" : undefined}
        className={error ? "text-destructive" : undefined}
      >
        {reason}
      </span>
    ),
    button: (
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={prompt.unavailable !== undefined}
        aria-describedby={reason ? reasonId : undefined}
        onClick={() => {
          setError(undefined);
          const { text, mentions } = conflictFixPrompt(pullRequest, repository);
          prompt.send(text, mentions).then(
            () => onSent?.(),
            (failure) => {
              if (mounted.current) setError(userMessage(failure));
            },
          );
        }}
      >
        <IconSparklesTwo data-icon="inline-start" aria-hidden="true" />
        Fix conflicts
      </Button>
    ),
  };
}
