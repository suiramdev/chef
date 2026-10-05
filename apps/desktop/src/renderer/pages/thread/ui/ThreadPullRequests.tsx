import { IconArrowUpRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowUpRight";
import { IconCircleCheck } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleCheck";
import { IconCircleDotted } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleDotted";
import { IconCircleMinus } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleMinus";
import { IconCircleX } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleX";
import type {
  Project,
  PullRequest,
  PullRequestCheck,
  Thread,
  WorkspacePullRequest,
} from "@chef/domain";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { useEffect, useId, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";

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

function FoundPullRequest({ pullRequest }: { pullRequest: PullRequest }) {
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
      {pullRequest.checks.length === 0 ? (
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

function WorkspaceResult({ entry }: { entry: WorkspacePullRequest }) {
  const { result } = entry;

  if (result.status === "found") return <FoundPullRequest pullRequest={result.pullRequest} />;
  if (result.status === "unavailable")
    return (
      <p role="alert" className="text-sm text-destructive">
        {result.message}
      </p>
    );

  return (
    <p className="text-sm text-muted-foreground">
      {result.status === "none"
        ? `No pull request for ${entry.branch ?? "this branch"} on GitHub.`
        : result.status === "detached"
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

  const workspaces = thread.workspaces
    .map((workspace) => `${workspace.repositoryId}:${workspace.branch ?? ""}`)
    .join(",");

  useEffect(() => {
    if (!workspaces) return;
    let current = true;
    // A previous branch's pull request must never show while the current one loads.
    setState({ loading: true });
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
                <WorkspaceResult entry={entry} />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
