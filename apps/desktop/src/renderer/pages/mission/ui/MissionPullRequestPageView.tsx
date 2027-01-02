import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { LoadingText } from "@chef/ui/components/spinner";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";
import { IconDone } from "@pixilui/icons/react/done";
import { IconGitBranch } from "@pixilui/icons/react/git-branch";
import { IconMergeConflict } from "@pixilui/icons/react/merge-conflict";
import { IconProgress } from "@pixilui/icons/react/progress";
import { IconRegenerate } from "@pixilui/icons/react/regenerate";
import type { ReactNode } from "react";

import { ResponseMarkdown } from "../../../shared/ui/markdown";
import {
  PullRequestStateIcon,
  stateLabels,
  type PullRequestState,
} from "./pull-request-parts-view";

export function MergeStatusView({
  mergeable,
  forge,
  base,
  head,
  action,
  reason,
}: {
  mergeable: "mergeable" | "conflicting" | "unknown";
  forge: string;
  base: string;
  head: string;
  action?: ReactNode;
  reason?: ReactNode;
}) {
  if (mergeable === "conflicting")
    return (
      <Alert variant="destructive" role="note">
        <IconMergeConflict aria-hidden="true" />
        <AlertTitle>{`Conflicts with ${base}`}</AlertTitle>
        <AlertDescription>
          {action
            ? `${forge} can't merge this branch until they're resolved. The agent can merge ${base} into ${head}, resolve them and push.`
            : `${forge} can't merge this branch until they're resolved. Merge ${base} into ${head}, resolve them, then push.`}
        </AlertDescription>
        {action && (
          <div className="col-start-2 mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-caption text-muted-foreground">
            {action}
            {reason}
          </div>
        )}
      </Alert>
    );

  return mergeable === "mergeable" ? (
    <Alert role="note">
      <IconDone aria-hidden="true" className="text-diff-added-foreground" />
      <AlertTitle>{`No conflicts with ${base}`}</AlertTitle>
    </Alert>
  ) : (
    <Alert role="note">
      <IconProgress aria-hidden="true" />
      <AlertTitle>Checking for conflicts</AlertTitle>
      <AlertDescription>
        {`${forge} is still working out whether this branch merges cleanly into ${base}. Refresh in a moment.`}
      </AlertDescription>
    </Alert>
  );
}

export function RefreshPullRequestView({
  loading,
  request,
  forge,
  onRefresh,
}: {
  loading: boolean;
  request: string;
  forge: string;
  onRefresh(): void;
}) {
  return (
    <WithTooltip label={`Refresh ${request} from ${forge}`}>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={`Refresh ${request}`}
        aria-busy={loading}
        disabled={loading}
        onClick={onRefresh}
      >
        <IconRegenerate aria-hidden="true" />
      </Button>
    </WithTooltip>
  );
}

export function PullRequestDetailsView({
  subject,
  reference,
  forge,
  badge,
  state,
  title,
  url,
  body,
  repository,
  headBranch,
  baseRepository,
  baseBranch,
  additions,
  deletions,
  changedFiles,
  announcement,
  refresh,
  edit,
  merge,
  checksSummary,
  checks,
}: {
  subject: string;
  reference: string;
  forge: string;
  badge: ReactNode;
  state: PullRequestState;
  title: string;
  url: string;
  body: string;
  repository?: string;
  headBranch: string;
  baseRepository: string | null;
  baseBranch: string;
  additions: number;
  deletions: number;
  changedFiles: number;
  announcement: string;
  refresh?: ReactNode;
  edit?: ReactNode;
  merge?: ReactNode;
  checksSummary: ReactNode;
  checks?: ReactNode;
}) {
  return (
    <article aria-label={`${subject} ${reference}`} className="min-w-0 flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {badge}
          <span className="text-body tabular-nums text-muted-foreground">{reference}</span>
          <Badge variant={state === "closed" ? "outline" : "secondary"}>
            <PullRequestStateIcon state={state} />
            {stateLabels[state]}
          </Badge>
          <div className="ml-auto flex items-center gap-1">
            {refresh}
            {edit}
            <Button
              variant="ghost"
              size="sm"
              render={<a href={url} target="_blank" rel="noreferrer" />}
            >
              {`Open on ${forge}`}
              <IconArrowUpRight data-icon="inline-end" aria-hidden="true" />
            </Button>
          </div>
        </div>
        <p role="status" className="sr-only">
          {announcement}
        </p>
        <h2 className="text-title weight-semibold text-balance break-words">{title}</h2>
        <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted-foreground">
          {repository !== undefined && <span>{repository}</span>}
          <span className="inline-flex min-w-0 items-center gap-1 font-mono">
            <IconGitBranch aria-hidden="true" className="size-3 shrink-0" />
            <span className="truncate">{headBranch}</span>
            <span aria-hidden="true">→</span>
            <span className="sr-only">into</span>
            <span className="truncate">
              {baseRepository ? `${baseRepository}:${baseBranch}` : baseBranch}
            </span>
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            <span className="text-diff-added-foreground">{`+${additions}`}</span>{" "}
            <span className="text-diff-removed-foreground">{`−${deletions}`}</span>
          </span>
          <span className="tabular-nums">
            {`${changedFiles} ${changedFiles === 1 ? "file" : "files"} changed`}
          </span>
        </p>
      </header>
      {merge && (
        <section aria-label="Merge" className="flex flex-col gap-3">
          {merge}
        </section>
      )}
      <section aria-label="Checks" className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-subtitle weight-semibold">Checks</h3>
          <span className="text-caption text-muted-foreground">{checksSummary}</span>
        </div>
        {checks}
      </section>
      <section aria-label="Description" className="flex flex-col gap-2">
        <h3 className="text-subtitle weight-semibold">Description</h3>
        {body.trim() ? (
          <div className="min-w-0 text-body">
            <ResponseMarkdown text={body} />
          </div>
        ) : (
          <p className="text-body text-muted-foreground">No description provided.</p>
        )}
      </section>
    </article>
  );
}

export function MissingPullRequestView({
  name,
  branch,
  request,
  creatable,
  refresh,
  children,
  onCreate,
}: {
  name: string;
  branch: string | null;
  request: string;
  creatable: boolean;
  refresh?: ReactNode;
  children: ReactNode;
  onCreate(): void;
}) {
  return (
    <article aria-label={`${name} ${request}`} className="min-w-0 flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="inline-flex min-w-0 items-center gap-2 text-subtitle weight-semibold">
          <span className="truncate">{name}</span>
          {branch && (
            <span className="inline-flex min-w-0 items-center gap-1 font-mono text-caption font-normal text-muted-foreground">
              <IconGitBranch aria-hidden="true" className="size-3 shrink-0" />
              <span className="truncate">{branch}</span>
            </span>
          )}
        </h2>
        <div className="flex items-center gap-1">
          {refresh}
          {creatable && (
            <Button type="button" variant="outline" size="sm" onClick={onCreate}>
              {`Create ${request}`}
            </Button>
          )}
        </div>
      </div>
      {children}
    </article>
  );
}

export function NoRepositoryWorkspaceView({ requests }: { requests: string }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>No repository workspace</EmptyTitle>
        <EmptyDescription>
          {`${requests} appear here once this Mission works in a repository.`}
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

export function MissionPullRequestPageView({
  subject,
  forge,
  loading,
  children,
}: {
  subject: string;
  forge: string;
  loading: boolean;
  children: ReactNode;
}) {
  return (
    <ScrollArea
      className="min-h-0 flex-1"
      viewportProps={{
        role: "region",
        "aria-label": `${subject} details`,
        "aria-busy": loading,
      }}
    >
      <div className="mx-auto w-full max-w-3xl divide-y px-6">
        <p role="status" className="sr-only">
          {loading ? `Checking ${forge}…` : ""}
        </p>
        {children}
      </div>
    </ScrollArea>
  );
}

export function PullRequestsErrorView({
  requests,
  message,
  loading,
  onRetry,
}: {
  requests: string;
  message: string;
  loading: boolean;
  onRetry(): void;
}) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{`Couldn't load ${requests}`}</EmptyTitle>
        <EmptyDescription role="alert">{message}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" disabled={loading} onClick={onRetry}>
          Try again
        </Button>
      </EmptyContent>
    </Empty>
  );
}

export function PullRequestsLoadingView({ forge }: { forge: string }) {
  return (
    <div className="flex items-center justify-center py-16 text-body">
      <LoadingText>{`Checking ${forge}…`}</LoadingText>
    </div>
  );
}

export function PullRequestEntryView({ children }: { children: ReactNode }) {
  return <div className="py-6">{children}</div>;
}
