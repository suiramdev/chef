import { IconArrowRotateClockwise } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRotateClockwise";
import { IconArrowUpRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowUpRight";
import { IconBranch } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBranch";
import { IconCircleCheck } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleCheck";
import { IconCircleDotted } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleDotted";
import { IconMergeConflict } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconMergeConflict";
import type { Project, PullRequest, Repository, Mission, WorkspacePullRequest } from "@chef/domain";
import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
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
import { Spinner } from "@chef/ui/components/spinner";
import { useState, type ReactNode } from "react";

import { ForgeBadge } from "../../../entities/repository";
import { changeRequestReference, forgeCopy, type ForgeCopy } from "../../../shared/lib/forge-copy";
import { usePullRequestStore } from "../../../shared/model";
import { ResponseMarkdown } from "../../../shared/ui/markdown";
import type { MissionPrompt } from "../model/use-mission-prompt";
import { missionForge, useMissionPullRequests } from "../model/use-mission-pull-requests";
import { EditPullRequestDialog, MergePullRequest } from "./pull-request-actions";
import {
  ChecksList,
  ChecksSummary,
  creatableBranches,
  CreatePullRequest,
  isOpen,
  PullRequestStateIcon,
  stateLabels,
  useConflictFix,
  WorkspaceStatusMessage,
} from "./pull-request-parts";

type Provider = WorkspacePullRequest["provider"];

function MergeStatus({
  pullRequest,
  provider,
  repository,
  prompt,
  onPromptSent,
}: {
  pullRequest: PullRequest;
  provider: Provider;
  repository: Pick<Repository, "id" | "name">;
  prompt: MissionPrompt | undefined;
  onPromptSent(): void;
}) {
  const fix = useConflictFix(pullRequest, repository, prompt, onPromptSent);
  const base = pullRequest.baseBranch;
  const { TheName } = forgeCopy(provider);

  if (pullRequest.mergeable === "conflicting")
    return (
      <Alert variant="destructive" role="note">
        <IconMergeConflict aria-hidden="true" />
        <AlertTitle>{`Conflicts with ${base}`}</AlertTitle>
        <AlertDescription>
          {fix
            ? `${TheName} can't merge this branch until they're resolved. The agent can merge ${base} into ${pullRequest.headBranch}, resolve them and push.`
            : `${TheName} can't merge this branch until they're resolved. Merge ${base} into ${pullRequest.headBranch}, resolve them, then push.`}
        </AlertDescription>
        {fix && (
          <div className="col-start-2 mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
            {fix.button}
            {fix.reason}
          </div>
        )}
      </Alert>
    );

  return pullRequest.mergeable === "mergeable" ? (
    <Alert role="note">
      <IconCircleCheck aria-hidden="true" className="text-diff-added-foreground" />
      <AlertTitle>{`No conflicts with ${base}`}</AlertTitle>
    </Alert>
  ) : (
    <Alert role="note">
      <IconCircleDotted aria-hidden="true" />
      <AlertTitle>Checking for conflicts</AlertTitle>
      <AlertDescription>
        {`${TheName} is still working out whether this branch merges cleanly into ${base}. Refresh in a moment.`}
      </AlertDescription>
    </Alert>
  );
}

function RefreshButton({
  loading,
  copy,
  onRefresh,
}: {
  loading: boolean;
  copy: ForgeCopy;
  onRefresh(): void;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={`Refresh ${copy.request}`}
      title={`Refresh from ${copy.name}`}
      disabled={loading}
      onClick={onRefresh}
    >
      {loading ? <Spinner aria-hidden="true" /> : <IconArrowRotateClockwise aria-hidden="true" />}
    </Button>
  );
}

function PullRequestDetails({
  mission,
  pullRequest,
  provider,
  repository,
  showRepository,
  checksLoaded,
  refresh,
  prompt,
  onPromptSent,
}: {
  mission: Mission;
  pullRequest: PullRequest;
  provider: Provider;
  repository: Pick<Repository, "id" | "name">;
  showRepository: boolean;
  checksLoaded: boolean;
  refresh: ReactNode;
  prompt: MissionPrompt | undefined;
  onPromptSent(): void;
}) {
  const [merged, setMerged] = useState(false);
  const open = isOpen(pullRequest);
  const target = { missionId: mission.id, repositoryId: repository.id, pullRequest, provider };
  const copy = forgeCopy(provider);
  const reference = changeRequestReference(provider, pullRequest.number);

  return (
    <article aria-label={`${copy.Request} ${reference}`} className="min-w-0 space-y-6">
      <header className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <ForgeBadge provider={provider} />
          <span className="text-sm tabular-nums text-muted-foreground">{reference}</span>
          <Badge variant={pullRequest.state === "closed" ? "outline" : "secondary"}>
            <PullRequestStateIcon pullRequest={pullRequest} />
            {stateLabels[pullRequest.state]}
          </Badge>
          <div className="ml-auto flex items-center gap-1">
            {refresh}
            {open && <EditPullRequestDialog {...target} />}
            <Button
              variant="ghost"
              size="sm"
              render={<a href={pullRequest.url} target="_blank" rel="noreferrer" />}
            >
              {`Open on ${copy.name}`}
              <IconArrowUpRight data-icon="inline-end" aria-hidden="true" />
            </Button>
          </div>
        </div>
        <p role="status" className="sr-only">
          {merged ? `${copy.Request} ${reference} merged.` : ""}
        </p>
        <h2 className="text-xl leading-tight font-semibold text-balance break-words">
          {pullRequest.title}
        </h2>
        <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {showRepository && <span>{repository.name}</span>}
          <span className="inline-flex min-w-0 items-center gap-1 font-mono">
            <IconBranch aria-hidden="true" className="size-3 shrink-0" />
            <span className="truncate">{pullRequest.headBranch}</span>
            <span aria-hidden="true">→</span>
            <span className="sr-only">into</span>
            <span className="truncate">
              {pullRequest.baseRepository
                ? `${pullRequest.baseRepository}:${pullRequest.baseBranch}`
                : pullRequest.baseBranch}
            </span>
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            <span className="text-diff-added-foreground">{`+${pullRequest.additions}`}</span>{" "}
            <span className="text-diff-removed-foreground">{`−${pullRequest.deletions}`}</span>
          </span>
          <span className="tabular-nums">
            {`${pullRequest.changedFiles} ${pullRequest.changedFiles === 1 ? "file" : "files"} changed`}
          </span>
        </p>
      </header>
      {open && (
        <section aria-label="Merge" className="space-y-3">
          <MergeStatus
            pullRequest={pullRequest}
            provider={provider}
            repository={repository}
            prompt={prompt}
            onPromptSent={onPromptSent}
          />
          <MergePullRequest {...target} onMerged={() => setMerged(true)} />
        </section>
      )}
      <section aria-label="Checks" className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-medium">Checks</h3>
          <span className="text-xs text-muted-foreground">
            <ChecksSummary checks={pullRequest.checks} loaded={checksLoaded} provider={provider} />
          </span>
        </div>
        {checksLoaded && pullRequest.checks.length > 0 && (
          <ChecksList pullRequest={pullRequest} provider={provider} />
        )}
      </section>
      <section aria-label="Description" className="space-y-2">
        <h3 className="text-sm font-medium">Description</h3>
        {pullRequest.body.trim() ? (
          <div className="min-w-0 text-sm">
            <ResponseMarkdown text={pullRequest.body} />
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No description provided.</p>
        )}
      </section>
    </article>
  );
}

function MissingPullRequest({
  mission,
  entry,
  name,
  refresh,
}: {
  mission: Mission;
  entry: WorkspacePullRequest;
  name: string;
  refresh: ReactNode;
}) {
  const [creating, setCreating] = useState(false);
  const branches = creatableBranches(entry);
  const { request } = forgeCopy(entry.provider);

  return (
    <article aria-label={`${name} ${request}`} className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="inline-flex min-w-0 items-center gap-2 text-sm font-medium">
          <span className="truncate">{name}</span>
          {entry.branch && (
            <span className="inline-flex min-w-0 items-center gap-1 font-mono text-xs font-normal text-muted-foreground">
              <IconBranch aria-hidden="true" className="size-3 shrink-0" />
              <span className="truncate">{entry.branch}</span>
            </span>
          )}
        </h2>
        <div className="flex items-center gap-1">
          {refresh}
          {branches && !creating && (
            <Button type="button" variant="outline" size="sm" onClick={() => setCreating(true)}>
              {`Create ${request}`}
            </Button>
          )}
        </div>
      </div>
      <WorkspaceStatusMessage result={entry.result} provider={entry.provider} />
      {branches && creating && (
        <CreatePullRequest
          missionId={mission.id}
          repositoryId={entry.repositoryId}
          branches={branches}
          provider={entry.provider}
          defaultTitle={mission.name}
          onCreated={(pullRequest) =>
            usePullRequestStore
              .getState()
              .pullRequestCreated(mission.id, entry.repositoryId, pullRequest)
          }
          onCancel={() => setCreating(false)}
        />
      )}
    </article>
  );
}

export function MissionPullRequestPage({
  mission,
  project,
  prompt,
  onPromptSent,
}: {
  mission: Mission;
  project: Project | null;
  prompt?: MissionPrompt;
  onPromptSent(): void;
}) {
  const state = useMissionPullRequests(mission);
  const copy = forgeCopy(missionForge(mission, project?.repositories ?? [], state.pullRequests));

  if (mission.workspaces.length === 0)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>No repository workspace</EmptyTitle>
          <EmptyDescription>
            {`${copy.Requests} appear here once this Mission works in a repository.`}
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );

  return (
    <ScrollArea
      className="min-h-0 flex-1"
      viewportProps={{
        role: "region",
        "aria-label": `${copy.Request} details`,
        "aria-busy": state.loading,
      }}
    >
      <div className="mx-auto w-full max-w-3xl divide-y px-6">
        <p role="status" className="sr-only">
          {state.loading ? `Checking ${copy.name}…` : ""}
        </p>
        {state.error ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{`Couldn't load ${copy.requests}`}</EmptyTitle>
              <EmptyDescription role="alert">{state.error}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" disabled={state.loading} onClick={state.refresh}>
                Try again
              </Button>
            </EmptyContent>
          </Empty>
        ) : !state.pullRequests ? (
          <div className="flex items-center justify-center py-16 text-sm">
            <ThinkingShimmer>{`Checking ${copy.name}…`}</ThinkingShimmer>
          </div>
        ) : (
          state.pullRequests
            .toSorted(
              (left, right) =>
                Number(right.result.status === "found") - Number(left.result.status === "found"),
            )
            .map((entry, index) => {
              const repository = {
                id: entry.repositoryId,
                name:
                  (project?.repositories ?? []).find((item) => item.id === entry.repositoryId)
                    ?.name ?? "Repository unavailable",
              };

              const refresh = index === 0 && (
                <RefreshButton loading={state.loading} copy={copy} onRefresh={state.refresh} />
              );

              return (
                <div key={entry.repositoryId} className="py-6">
                  {entry.result.status === "found" ? (
                    <PullRequestDetails
                      mission={mission}
                      pullRequest={entry.result.pullRequest}
                      provider={entry.provider}
                      repository={repository}
                      showRepository={mission.workspaces.length > 1}
                      checksLoaded={!state.created.includes(entry.repositoryId)}
                      refresh={refresh}
                      prompt={prompt}
                      onPromptSent={onPromptSent}
                    />
                  ) : (
                    <MissingPullRequest
                      mission={mission}
                      entry={entry}
                      name={repository.name}
                      refresh={refresh}
                    />
                  )}
                </div>
              );
            })
        )}
      </div>
    </ScrollArea>
  );
}
