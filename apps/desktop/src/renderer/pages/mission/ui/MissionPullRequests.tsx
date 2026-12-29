import { changeRequestReference, forgeCopy } from "@chef/client-runtime/forge-copy";
import { creatableBranches, isOpen } from "@chef/client-runtime/work-done";
import type { Project, PullRequest, Repository, Mission, WorkspacePullRequest } from "@chef/domain";
import { useState } from "react";

import { usePullRequestStore } from "../../../shared/model";
import type { MissionPrompt } from "../model/use-mission-prompt";
import { missionForge, useMissionPullRequests } from "../model/use-mission-pull-requests";
import {
  MissionPullRequestsView,
  PullRequestRowView,
  WorkspaceRowView,
} from "./MissionPullRequestsView";
import {
  ChecksSummary,
  CreatePullRequest,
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
  const fix = useConflictFix(pullRequest, repository, prompt);

  return (
    <PullRequestRowView
      reference={changeRequestReference(provider, pullRequest.number)}
      title={pullRequest.title}
      url={pullRequest.url}
      state={pullRequest.state}
      repository={showRepository ? repository.name : undefined}
      headBranch={pullRequest.headBranch}
      baseBranch={pullRequest.baseBranch}
      checks={
        isOpen(pullRequest) && (
          <ChecksSummary checks={pullRequest.checks} loaded={checksLoaded} provider={provider} />
        )
      }
      conflicting={isOpen(pullRequest) && pullRequest.mergeable === "conflicting"}
      fix={fix?.button}
      fixReason={fix?.reason}
      onDetails={onDetails}
    />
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

  if (result.status === "found") return null;

  return (
    <WorkspaceRowView
      name={name}
      branch={entry.branch}
      status={result.status}
      request={request}
      creatable={branches !== undefined && !creating}
      onCreate={() => setCreating(true)}
      form={
        branches &&
        creating && (
          <CreatePullRequest
            missionId={missionId}
            repositoryId={entry.repositoryId}
            branches={branches}
            provider={entry.provider}
            defaultTitle={defaultTitle}
            onCreated={onCreated}
            onCancel={() => setCreating(false)}
          />
        )
      }
    >
      <WorkspaceStatusMessage result={result} provider={entry.provider} />
    </WorkspaceRowView>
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
    <MissionPullRequestsView
      heading={(visible?.length ?? mission.workspaces.length) > 1 ? copy.Requests : copy.Request}
      request={copy.request}
      forge={copy.name}
      loading={state.loading}
      announcement={
        created
          ? `${forgeCopy(createdProvider).Request} ${changeRequestReference(createdProvider, created.number)} created.`
          : ""
      }
      error={state.error}
      listLabel={`${copy.Requests} by repository`}
      onRefresh={state.refresh}
    >
      {visible &&
        visible.length > 0 &&
        visible.map((entry) => {
          const repository = {
            id: entry.repositoryId,
            name:
              (project?.repositories ?? []).find((item) => item.id === entry.repositoryId)?.name ??
              "Repository unavailable",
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
    </MissionPullRequestsView>
  );
}
