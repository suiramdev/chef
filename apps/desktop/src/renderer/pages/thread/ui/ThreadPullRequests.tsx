import { IconArrowRotateClockwise } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRotateClockwise";
import { IconArrowUpRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowUpRight";
import { IconBranch } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBranch";
import { IconCircleCheck } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleCheck";
import { IconCircleDotted } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleDotted";
import { IconCircleMinus } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleMinus";
import { IconCircleX } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleX";
import { IconPullRequest } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPullRequest";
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
import {
  Item,
  ItemActions,
  ItemContent,
  ItemFooter,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@chef/ui/components/item";
import { Spinner } from "@chef/ui/components/spinner";
import { Textarea } from "@chef/ui/components/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { desktop, RequestError, userMessage } from "../../../shared/api";
import {
  usePullRequestStore,
  workspacesKey,
  type ThreadPullRequestsLoad,
} from "../../../shared/model";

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

function FoundPullRequest({
  pullRequest,
  checksLoaded,
}: {
  pullRequest: PullRequest;
  checksLoaded: boolean;
}) {
  return (
    <div className="min-w-0 space-y-1">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <a
          href={pullRequest.url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-w-0 items-center gap-1 text-sm break-words underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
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

function CreatePullRequest({
  threadId,
  repositoryId,
  head,
  base,
  defaultTitle,
  onCreated,
  onCancel,
}: {
  threadId: string;
  repositoryId: string;
  head: GitHubBranch;
  base: GitHubBranch;
  defaultTitle: string;
  onCreated(pullRequest: PullRequest): void;
  onCancel(): void;
}) {
  const id = useId();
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

  return (
    <form
      aria-label="Create pull request"
      className="w-full space-y-3 border-t pt-3"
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
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={busy}>
          {busy && <Spinner data-icon="inline-start" aria-hidden />}
          {busy ? "Creating pull request…" : "Create pull request"}
        </Button>
      </div>
    </form>
  );
}

function statusIcon(result: WorkspacePullRequest["result"]) {
  if (result.status === "found")
    return result.pullRequest.state === "closed" ? (
      <IconPullRequest aria-hidden="true" className="text-muted-foreground" />
    ) : (
      <IconPullRequest aria-hidden="true" className="text-primary" />
    );

  if (result.status === "unavailable")
    return <IconCircleX aria-hidden="true" className="text-destructive" />;

  if (result.status === "none")
    return <IconPullRequest aria-hidden="true" className="text-muted-foreground" />;

  return <IconCircleMinus aria-hidden="true" className="text-muted-foreground" />;
}

function WorkspaceRow({
  entry,
  name,
  threadId,
  defaultTitle,
  justCreated,
  onCreated,
}: {
  entry: WorkspacePullRequest;
  name: string;
  threadId: string;
  defaultTitle: string;
  justCreated: boolean;
  onCreated(pullRequest: PullRequest): void;
}) {
  const [creating, setCreating] = useState(false);
  const { result } = entry;
  const creatable =
    result.status === "none" &&
    result.base !== null &&
    (result.base.repository !== result.head.repository ||
      result.base.branch !== result.head.branch);

  return (
    <Item role="listitem" variant="outline" size="sm">
      <ItemMedia variant="icon" className="mt-0.5 self-start">
        {statusIcon(result)}
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="max-w-full">
          <span className="truncate">{name}</span>
          {entry.branch && (
            <span className="inline-flex min-w-0 items-center gap-1 font-mono text-xs font-normal text-muted-foreground">
              <IconBranch aria-hidden="true" className="size-3 shrink-0" />
              <span className="truncate">{entry.branch}</span>
            </span>
          )}
        </ItemTitle>
        <WorkspaceStatus entry={entry} justCreated={justCreated} />
      </ItemContent>
      {creatable && !creating && (
        <ItemActions>
          <Button type="button" variant="outline" size="sm" onClick={() => setCreating(true)}>
            Create pull request
          </Button>
        </ItemActions>
      )}
      {creatable && creating && result.status === "none" && result.base && (
        <ItemFooter>
          <CreatePullRequest
            threadId={threadId}
            repositoryId={entry.repositoryId}
            head={result.head}
            base={result.base}
            defaultTitle={defaultTitle}
            onCreated={onCreated}
            onCancel={() => setCreating(false)}
          />
        </ItemFooter>
      )}
    </Item>
  );
}

function WorkspaceStatus({
  entry,
  justCreated,
}: {
  entry: WorkspacePullRequest;
  justCreated: boolean;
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

  return (
    <p className="text-sm text-muted-foreground">
      {result.status === "none"
        ? !result.base
          ? `${result.head.repository} has no default branch to target, so a pull request can't be created here.`
          : result.base.repository === result.head.repository &&
              result.base.branch === result.head.branch
            ? `This branch is published as ${result.head.repository}'s default branch ${result.base.branch}. Create a separate branch for this work, then create its pull request.`
            : "No pull request on GitHub yet."
        : result.status === "detached"
          ? "This checkout has no branch (detached HEAD), so no pull request can match it."
          : "This branch has no GitHub remote, so Chef can't look up its pull request."}
    </p>
  );
}

export function ThreadPullRequests({ thread, project }: { thread: Thread; project: Project }) {
  const headingId = useId();
  const [request, setRequest] = useState(0);
  const [created, setCreated] = useState<PullRequest>();
  const workspaces = workspacesKey(thread);
  const load = usePullRequestStore((store) => store.threads[thread.id]);
  const state: Pick<ThreadPullRequestsLoad, "loading" | "pullRequests" | "error"> =
    load?.workspaces === workspaces ? load : { loading: true };

  useEffect(() => {
    if (workspaces) usePullRequestStore.getState().load(thread.id, workspaces, 0);
  }, [thread.id, workspaces, request]);

  useEffect(() => {
    if (state.loading) setCreated(undefined);
  }, [state.loading]);

  const visible = state.pullRequests?.filter(
    (entry) =>
      entry.changed || entry.result.status === "found" || entry.result.status === "unavailable",
  );

  if (thread.workspaces.length === 0 || (!state.error && !visible?.length)) return null;

  return (
    <section aria-labelledby={headingId} className="min-w-0 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 id={headingId} className="text-sm font-semibold">
          {(visible?.length ?? thread.workspaces.length) > 1 ? "Pull requests" : "Pull request"}
        </h2>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Refresh pull request"
                disabled={state.loading}
                onClick={() => setRequest((value) => value + 1)}
              />
            }
          >
            {state.loading ? (
              <Spinner aria-hidden="true" />
            ) : (
              <IconArrowRotateClockwise aria-hidden="true" />
            )}
          </TooltipTrigger>
          <TooltipContent>Refresh from GitHub</TooltipContent>
        </Tooltip>
      </div>
      <p role="status" className="sr-only">
        {state.loading ? "Checking GitHub…" : ""}
      </p>
      <p role="status" className="sr-only">
        {created ? `Pull request #${created.number} created.` : ""}
      </p>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error} Refresh to try again.
        </p>
      )}
      {visible && (
        <ItemGroup aria-label="Pull requests by repository">
          {visible.map((entry) => (
            <WorkspaceRow
              key={entry.repositoryId}
              entry={entry}
              name={
                project.repositories.find((repository) => repository.id === entry.repositoryId)
                  ?.name ?? "Repository unavailable"
              }
              threadId={thread.id}
              defaultTitle={thread.name}
              justCreated={
                entry.result.status === "found" &&
                entry.result.pullRequest.number === created?.number
              }
              onCreated={(pullRequest) => {
                setCreated(pullRequest);
                usePullRequestStore
                  .getState()
                  .pullRequestCreated(thread.id, entry.repositoryId, pullRequest);
              }}
            />
          ))}
        </ItemGroup>
      )}
    </section>
  );
}
