import { IconArrowUpRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowUpRight";
import { IconCircleCheck } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleCheck";
import { IconCircleDotted } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleDotted";
import { IconCircleMinus } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleMinus";
import { IconCircleX } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleX";
import type {
  GitHubBranch,
  Project,
  PullRequest,
  PullRequestCheck,
  Thread,
  WorkspacePullRequest,
} from "@chef/domain";
import { pullRequestDescriptionLimit } from "@chef/protocol";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { Input } from "@chef/ui/components/input";
import { Textarea } from "@chef/ui/components/textarea";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { desktop, RequestError, userMessage } from "../../../shared/api";

const stateLabels: Record<PullRequest["state"], string> = {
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

function checksSummary(checks: ReadonlyArray<PullRequestCheck>): string {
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

/** `checksLoaded` is false for a just-created pull request: GitHub reports its checks later. */
function FoundPullRequest({
  pullRequest,
  checksLoaded,
}: {
  pullRequest: PullRequest;
  checksLoaded: boolean;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <a
          href={pullRequest.url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-w-0 items-center gap-1 text-sm font-medium break-words underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          {`#${pullRequest.number} ${pullRequest.title}`}
          <IconArrowUpRight aria-hidden="true" className="size-3.5 shrink-0" />
        </a>
        <Badge variant={pullRequest.state === "closed" ? "outline" : "secondary"}>
          {stateLabels[pullRequest.state]}
        </Badge>
      </div>
      {!checksLoaded ? (
        <p className="text-xs text-muted-foreground">
          Checks load when you refresh the pull request.
        </p>
      ) : pullRequest.checks.length === 0 ? (
        <p className="text-xs text-muted-foreground">{checksSummary(pullRequest.checks)}</p>
      ) : (
        <Collapsible>
          <CollapsibleTrigger render={<Button type="button" variant="link" size="sm" />}>
            {`Checks: ${checksSummary(pullRequest.checks)}`}
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul aria-label={`Checks for #${pullRequest.number}`} className="mt-1.5 space-y-1">
              {pullRequest.checks.map((check, index) => {
                const Icon = checkIcons[check.state];

                return (
                  <li
                    key={`${index}:${check.name}`}
                    className="flex min-w-0 items-center gap-2 text-xs"
                  >
                    <Icon
                      aria-hidden="true"
                      className={`size-3.5 shrink-0 ${check.state === "failure" ? "text-destructive" : check.state === "success" ? "text-primary" : "text-muted-foreground"}`}
                    />
                    <span className="min-w-0 truncate">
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
                    <span className="shrink-0 text-muted-foreground">
                      {checkLabels[check.state]}
                    </span>
                  </li>
                );
              })}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}

/**
 * Creates the branch's pull request. Nothing is shown as created until GitHub returns the pull
 * request; a failure keeps the draft and returns focus to the title.
 */
function CreatePullRequest({
  threadId,
  repositoryId,
  head,
  base,
  defaultTitle,
  onCreated,
}: {
  threadId: string;
  repositoryId: string;
  head: GitHubBranch;
  base: GitHubBranch;
  defaultTitle: string;
  onCreated(pullRequest: PullRequest): void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(defaultTitle);
  const [body, setBody] = useState("");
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

  // The fields are disabled while sending; focus the one at fault once it is editable again.
  useEffect(() => {
    if (error && !busy) (error.field === "body" ? bodyField : titleField).current?.focus();
  }, [error, busy]);

  async function submit(event: FormEvent) {
    event.preventDefault();

    if (busy) return;

    // Checked before sending: a longer request would not fit the local service's envelope.
    if (body.length > pullRequestDescriptionLimit)
      return setError({
        message: `Shorten the description to ${pullRequestDescriptionLimit.toLocaleString("en-US")} characters or fewer.`,
        field: "body",
      });

    setBusy(true);
    setError(undefined);

    try {
      const pullRequest = await desktop.createPullRequest({
        type: "create-pull-request",
        threadId,
        repositoryId,
        title,
        body,
      });

      if (mounted.current) onCreated(pullRequest);
    } catch (failure) {
      if (!mounted.current) return;
      setBusy(false);
      setError({
        message: userMessage(failure),
        field: failure instanceof RequestError && failure.field === "body" ? "body" : "title",
      });
    }
  }

  if (!open)
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        Create pull request
      </Button>
    );

  return (
    <form
      aria-label="Create pull request"
      className="space-y-2"
      onSubmit={(event) => void submit(event)}
    >
      <div className="space-y-1">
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
      <div className="space-y-1">
        <label htmlFor={`${id}-body`} className="text-sm font-medium">
          Description
        </label>
        <Textarea
          id={`${id}-body`}
          ref={bodyField}
          value={body}
          disabled={busy}
          aria-invalid={error?.field === "body"}
          aria-describedby={error?.field === "body" ? `${id}-error` : undefined}
          onChange={(event) => setBody(event.target.value)}
        />
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
          {error.message}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {`Creating publishes this branch's current commits to ${head.repository}:${head.branch} with your Git credentials, then opens a pull request into ${base.repository}:${base.branch} with gh.`}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={busy}>
          {busy ? "Creating pull request…" : "Create pull request"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => {
            setOpen(false);
            setError(undefined);
          }}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}

function WorkspaceResult({
  entry,
  threadId,
  defaultTitle,
  justCreated,
  onCreated,
}: {
  entry: WorkspacePullRequest;
  threadId: string;
  defaultTitle: string;
  justCreated: boolean;
  onCreated(pullRequest: PullRequest): void;
}) {
  const { result } = entry;

  if (result.status === "found")
    return <FoundPullRequest pullRequest={result.pullRequest} checksLoaded={!justCreated} />;

  if (result.status === "unavailable")
    return (
      <p role="alert" className="text-sm text-destructive">
        {result.message}
      </p>
    );

  if (result.status === "none")
    return (
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">
          {`No pull request for ${entry.branch ?? "this branch"} on GitHub.`}
        </p>
        {result.base &&
        result.base.repository === result.head.repository &&
        result.base.branch === result.head.branch ? (
          <p className="text-sm text-muted-foreground">
            {`This branch is published as ${result.head.repository}'s default branch ${result.base.branch}. Create a separate branch for this work, then create its pull request.`}
          </p>
        ) : result.base ? (
          <CreatePullRequest
            threadId={threadId}
            repositoryId={entry.repositoryId}
            head={result.head}
            base={result.base}
            defaultTitle={defaultTitle}
            onCreated={onCreated}
          />
        ) : (
          <p className="text-sm text-muted-foreground">
            {`${result.head.repository} has no default branch to target, so a pull request can't be created here.`}
          </p>
        )}
      </div>
    );

  return (
    <p className="text-sm text-muted-foreground">
      {result.status === "detached"
        ? "This checkout has no branch (detached HEAD), so no pull request can match it."
        : "This branch has no GitHub remote, so Chef can't look up its pull request."}
    </p>
  );
}

/** The GitHub pull request of each Thread workspace, read through the user's gh sign-in. */
export function ThreadPullRequests({ thread, project }: { thread: Thread; project: Project }) {
  const headingId = useId();
  const [request, setRequest] = useState(0);
  const [state, setState] = useState<{
    loading: boolean;
    pullRequests?: ReadonlyArray<WorkspacePullRequest>;
    error?: string;
  }>({ loading: true });

  const [created, setCreated] = useState<PullRequest>();

  const workspaces = thread.workspaces
    .map((workspace) => `${workspace.repositoryId}:${workspace.branch ?? ""}`)
    .join(",");

  useEffect(() => {
    if (!workspaces) return;
    let current = true;
    // A previous branch's pull request must never show while the current one loads.
    setState({ loading: true });
    setCreated(undefined);
    void desktop.threadPullRequests(thread.id).then(
      (pullRequests) => {
        if (current) setState({ loading: false, pullRequests });
      },
      (failure) => {
        if (current) setState({ loading: false, error: userMessage(failure) });
      },
    );

    return () => {
      current = false;
    };
  }, [thread.id, workspaces, request]);

  if (thread.workspaces.length === 0) return null;
  return (
    <section aria-labelledby={headingId} className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={headingId} className="text-sm font-semibold">
          {thread.workspaces.length > 1 ? "Pull requests" : "Pull request"}
        </h2>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={state.loading}
          onClick={() => setRequest((value) => value + 1)}
        >
          Refresh pull request
        </Button>
      </div>
      {state.loading && (
        <p role="status" className="text-sm text-muted-foreground">
          Checking GitHub…
        </p>
      )}
      <p role="status" className="sr-only">
        {created ? `Pull request #${created.number} created.` : ""}
      </p>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error} Refresh to try again.
        </p>
      )}
      {state.pullRequests && (
        <ul aria-label="Pull requests by repository" className="space-y-3">
          {state.pullRequests.map((entry, _, entries) => {
            const name =
              project.repositories.find((repository) => repository.id === entry.repositoryId)
                ?.name ?? "Repository unavailable";

            return (
              <li key={entry.repositoryId} className="min-w-0 space-y-1">
                {entries.length > 1 && (
                  <p className="text-xs text-muted-foreground">
                    {name}
                    {entry.branch && <span className="font-mono">{` · ${entry.branch}`}</span>}
                  </p>
                )}
                <WorkspaceResult
                  entry={entry}
                  threadId={thread.id}
                  defaultTitle={thread.name}
                  justCreated={
                    entry.result.status === "found" &&
                    entry.result.pullRequest.number === created?.number
                  }
                  onCreated={(pullRequest) => {
                    setCreated(pullRequest);
                    setState((current) => ({
                      ...current,
                      pullRequests: current.pullRequests?.map((item) =>
                        item.repositoryId === entry.repositoryId
                          ? { ...item, result: { status: "found", pullRequest } }
                          : item,
                      ),
                    }));
                  }}
                />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
