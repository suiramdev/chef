import { changeRequestReference, forgeCopy } from "@chef/client-runtime/forge-copy";
import { creatableBranches, isOpen } from "@chef/client-runtime/work-done";
import type { Project, PullRequest, Repository, Mission, WorkspacePullRequest } from "@chef/domain";
import { useState, type ReactNode } from "react";

import { ForgeBadge } from "../../../entities/repository";
import { usePullRequestStore } from "../../../shared/model";
import type { MissionPrompt } from "../model/use-mission-prompt";
import { missionForge, useMissionPullRequests } from "../model/use-mission-pull-requests";
import {
  MergeStatusView,
  MissingPullRequestView,
  MissionPullRequestPageView,
  NoRepositoryWorkspaceView,
  PullRequestDetailsView,
  PullRequestEntryView,
  PullRequestsErrorView,
  PullRequestsLoadingView,
  RefreshPullRequestView,
} from "./MissionPullRequestPageView";
import { EditPullRequestDialog, MergePullRequest } from "./pull-request-actions";
import {
  ChecksList,
  ChecksSummary,
  CreatePullRequest,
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
  const fix = useConflictFix(pullRequest, repository, prompt, { onSent: onPromptSent });

  return (
    <MergeStatusView
      mergeable={pullRequest.mergeable}
      forge={forgeCopy(provider).TheName}
      base={pullRequest.baseBranch}
      head={pullRequest.headBranch}
      action={fix?.button}
      reason={fix?.reason}
    />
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
    <PullRequestDetailsView
      subject={copy.Request}
      reference={reference}
      forge={copy.name}
      badge={<ForgeBadge provider={provider} />}
      state={pullRequest.state}
      title={pullRequest.title}
      url={pullRequest.url}
      body={pullRequest.body}
      repository={showRepository ? repository.name : undefined}
      headBranch={pullRequest.headBranch}
      baseRepository={pullRequest.baseRepository}
      baseBranch={pullRequest.baseBranch}
      additions={pullRequest.additions}
      deletions={pullRequest.deletions}
      changedFiles={pullRequest.changedFiles}
      announcement={merged ? `${copy.Request} ${reference} merged.` : ""}
      refresh={refresh}
      edit={open && <EditPullRequestDialog {...target} />}
      merge={
        open && (
          <>
            <MergeStatus
              pullRequest={pullRequest}
              provider={provider}
              repository={repository}
              prompt={prompt}
              onPromptSent={onPromptSent}
            />
            <MergePullRequest {...target} onMerged={() => setMerged(true)} />
          </>
        )
      }
      checksSummary={
        <ChecksSummary checks={pullRequest.checks} loaded={checksLoaded} provider={provider} />
      }
      checks={
        checksLoaded &&
        pullRequest.checks.length > 0 && (
          <ChecksList pullRequest={pullRequest} provider={provider} />
        )
      }
    />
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
    <MissingPullRequestView
      name={name}
      branch={entry.branch}
      request={request}
      creatable={branches !== undefined && !creating}
      refresh={refresh}
      onCreate={() => setCreating(true)}
    >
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
    </MissingPullRequestView>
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
    return <NoRepositoryWorkspaceView requests={copy.Requests} />;

  return (
    <MissionPullRequestPageView subject={copy.Request} forge={copy.name} loading={state.loading}>
      {state.error ? (
        <PullRequestsErrorView
          requests={copy.requests}
          message={state.error}
          loading={state.loading}
          onRetry={state.refresh}
        />
      ) : !state.pullRequests ? (
        <PullRequestsLoadingView forge={copy.name} />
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
              <RefreshPullRequestView
                loading={state.loading}
                request={copy.request}
                forge={copy.name}
                onRefresh={state.refresh}
              />
            );

            return (
              <PullRequestEntryView key={entry.repositoryId}>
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
              </PullRequestEntryView>
            );
          })
      )}
    </MissionPullRequestPageView>
  );
}
