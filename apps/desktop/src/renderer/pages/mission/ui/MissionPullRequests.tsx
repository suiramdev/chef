import { IconArrowRotateClockwise } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRotateClockwise";
import { IconArrowUpRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowUpRight";
import { IconBranch } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBranch";
import { IconCircleMinus } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleMinus";
import { IconCircleX } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleX";
import { IconMergeConflict } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconMergeConflict";
import { IconPullRequest } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPullRequest";
import type { Project, PullRequest, Repository, Mission, WorkspacePullRequest } from "@chef/domain";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemFooter,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@chef/ui/components/item";
import { Spinner } from "@chef/ui/components/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { useId, useState } from "react";

import { changeRequestReference, forgeCopy } from "../../../shared/lib/forge-copy";
import { usePullRequestStore } from "../../../shared/model";
import type { MissionPrompt } from "../model/use-mission-prompt";
import { missionForge, useMissionPullRequests } from "../model/use-mission-pull-requests";
import {
  ChecksSummary,
  creatableBranches,
  CreatePullRequest,
  isOpen,
  PullRequestStateIcon,
  stateLabels,
  useConflictFix,
  WorkspaceStatusMessage,
} from "./pull-request-parts";

function FoundRow({
  pullRequest,
  provider,
  repository,
  showRepository,
  checksLoaded,
  prompt,
  onDetails,
}: {
  pullRequest: PullRequest;
  provider: WorkspacePullRequest["provider"];
  repository: Pick<Repository, "id" | "name">;
  showRepository: boolean;
  checksLoaded: boolean;
  prompt: MissionPrompt | undefined;
  onDetails(): void;
}) {
  const conflicting = isOpen(pullRequest) && pullRequest.mergeable === "conflicting";
  const fix = useConflictFix(pullRequest, repository, prompt);
  const reference = changeRequestReference(provider, pullRequest.number);

  return (
    <Item role="listitem" variant="outline" size="sm">
      <ItemMedia variant="icon">
        <PullRequestStateIcon pullRequest={pullRequest} />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="max-w-full">
          <a
            href={pullRequest.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-w-0 items-center gap-1 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          >
            <span className="truncate">{`${reference} ${pullRequest.title}`}</span>
            <IconArrowUpRight
              aria-hidden="true"
              className="size-3.5 shrink-0 text-muted-foreground"
            />
          </a>
          <Badge variant={pullRequest.state === "closed" ? "outline" : "secondary"}>
            {stateLabels[pullRequest.state]}
          </Badge>
        </ItemTitle>
        <ItemDescription>
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
            {showRepository && <span>{repository.name}</span>}
            <span className="inline-flex min-w-0 items-center gap-1 font-mono">
              <IconBranch aria-hidden="true" className="size-3 shrink-0" />
              <span className="truncate">{pullRequest.headBranch}</span>
              <span aria-hidden="true">→</span>
              <span className="sr-only">into</span>
              <span className="truncate">{pullRequest.baseBranch}</span>
            </span>
            {isOpen(pullRequest) && (
              <ChecksSummary
                checks={pullRequest.checks}
                loaded={checksLoaded}
                provider={provider}
              />
            )}
          </span>
        </ItemDescription>
      </ItemContent>
      <ItemActions>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`Details for ${reference}`}
          onClick={onDetails}
        >
          Details
        </Button>
      </ItemActions>
      {conflicting && (
        <ItemFooter>
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5 border-t pt-2.5">
            <span className="inline-flex items-center gap-1.5 text-sm text-destructive">
              <IconMergeConflict aria-hidden="true" className="size-4 shrink-0" />
              {`Conflicts with ${pullRequest.baseBranch}`}
            </span>
            {fix?.reason && <span className="text-xs text-muted-foreground">{fix.reason}</span>}
            {fix && <span className="ml-auto">{fix.button}</span>}
          </div>
        </ItemFooter>
      )}
    </Item>
  );
}

function WorkspaceRow({
  entry,
  name,
  missionId,
  defaultTitle,
  onCreated,
}: {
  entry: WorkspacePullRequest;
  name: string;
  missionId: string;
  defaultTitle: string;
  onCreated(pullRequest: PullRequest): void;
}) {
  const [creating, setCreating] = useState(false);
  const { result } = entry;
  const branches = creatableBranches(entry);
  const { request } = forgeCopy(entry.provider);

  return (
    <Item role="listitem" variant="outline" size="sm">
      <ItemMedia variant="icon" className="self-start">
        {result.status === "unavailable" ? (
          <IconCircleX aria-hidden="true" className="text-destructive" />
        ) : result.status === "none" ? (
          <IconPullRequest aria-hidden="true" className="text-muted-foreground" />
        ) : (
          <IconCircleMinus aria-hidden="true" className="text-muted-foreground" />
        )}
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
        <WorkspaceStatusMessage result={result} provider={entry.provider} />
      </ItemContent>
      {branches && !creating && (
        <ItemActions>
          <Button type="button" variant="outline" size="sm" onClick={() => setCreating(true)}>
            {`Create ${request}`}
          </Button>
        </ItemActions>
      )}
      {branches && creating && (
        <ItemFooter>
          <div className="w-full border-t pt-3">
            <CreatePullRequest
              missionId={missionId}
              repositoryId={entry.repositoryId}
              branches={branches}
              provider={entry.provider}
              defaultTitle={defaultTitle}
              onCreated={onCreated}
              onCancel={() => setCreating(false)}
            />
          </div>
        </ItemFooter>
      )}
    </Item>
  );
}

export function MissionPullRequests({
  mission,
  project,
  prompt,
  onDetails,
}: {
  mission: Mission;
  project: Project | null;
  prompt?: MissionPrompt;
  onDetails(): void;
}) {
  const headingId = useId();
  const [created, setCreated] = useState<PullRequest>();
  const state = useMissionPullRequests(mission);
  const visible = state.pullRequests?.filter(
    (entry) =>
      entry.changed || entry.result.status === "found" || entry.result.status === "unavailable",
  );

  if (mission.workspaces.length === 0 || (!state.error && !visible?.length)) return null;
  const copy = forgeCopy(missionForge(mission, project?.repositories ?? [], state.pullRequests));
  const createdProvider = state.pullRequests?.find(
    (entry) =>
      created && entry.result.status === "found" && entry.result.pullRequest.url === created.url,
  )?.provider;

  return (
    <section aria-labelledby={headingId} className="min-w-0 space-y-1.5">
      <div className="flex items-center justify-between gap-2 pl-1">
        <h2 id={headingId} className="text-xs font-medium text-muted-foreground">
          {(visible?.length ?? mission.workspaces.length) > 1 ? copy.Requests : copy.Request}
        </h2>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Refresh ${copy.request}`}
                disabled={state.loading}
                onClick={state.refresh}
              />
            }
          >
            {state.loading ? (
              <Spinner aria-hidden="true" />
            ) : (
              <IconArrowRotateClockwise aria-hidden="true" />
            )}
          </TooltipTrigger>
          <TooltipContent>{`Refresh from ${copy.name}`}</TooltipContent>
        </Tooltip>
      </div>
      <p role="status" className="sr-only">
        {state.loading ? `Checking ${copy.name}…` : ""}
      </p>
      <p role="status" className="sr-only">
        {created
          ? `${forgeCopy(createdProvider).Request} ${changeRequestReference(createdProvider, created.number)} created.`
          : ""}
      </p>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error} Refresh to try again.
        </p>
      )}
      {visible && visible.length > 0 && (
        <ItemGroup aria-label={`${copy.Requests} by repository`}>
          {visible.map((entry) => {
            const repository = {
              id: entry.repositoryId,
              name:
                (project?.repositories ?? []).find((item) => item.id === entry.repositoryId)
                  ?.name ?? "Repository unavailable",
            };

            return entry.result.status === "found" ? (
              <FoundRow
                key={entry.repositoryId}
                pullRequest={entry.result.pullRequest}
                provider={entry.provider}
                repository={repository}
                showRepository={mission.workspaces.length > 1}
                checksLoaded={!state.created.includes(entry.repositoryId)}
                prompt={prompt}
                onDetails={onDetails}
              />
            ) : (
              <WorkspaceRow
                key={entry.repositoryId}
                entry={entry}
                name={repository.name}
                missionId={mission.id}
                defaultTitle={mission.name}
                onCreated={(pullRequest) => {
                  setCreated(pullRequest);
                  usePullRequestStore
                    .getState()
                    .pullRequestCreated(mission.id, entry.repositoryId, pullRequest);
                }}
              />
            );
          })}
        </ItemGroup>
      )}
    </section>
  );
}
