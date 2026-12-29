import { changeRequestReference, forgeCopy } from "@chef/client-runtime/forge-copy";
import {
  openPullRequestPrompt,
  type Branches,
  type WorkDoneSuggestion,
} from "@chef/client-runtime/work-done";
import type {
  ForgeItemTarget,
  Mission,
  PullRequest,
  Repository,
  WorkspacePullRequest,
} from "@chef/domain";
import { useState, type ReactElement } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { usePullRequestStore, workspacesKey } from "../../../shared/model";
import type { MissionPrompt } from "../model/use-mission-prompt";
import { MergePullRequestDialog } from "./pull-request-actions";
import { CreatePullRequest, useConflictFix, useQuickPrompt } from "./pull-request-parts";
import {
  CreateManuallyTriggerView,
  CreatePullRequestDialogView,
  FixConflictsToastView,
  MarkReadyToastView,
  OpenPullRequestToastView,
  OpenTriggerView,
  SquashToastView,
  SquashTriggerView,
} from "./WorkDoneToastView";

type Suggestion = {
  mission: Mission;
  entry: WorkspacePullRequest;
  title: string;
  onDismiss: () => void;
};

function CreatePullRequestDialog({
  mission,
  entry,
  branches,
  trigger,
}: Omit<Suggestion, "title" | "onDismiss"> & { branches: Branches; trigger: ReactElement }) {
  const [open, setOpen] = useState(false);
  const { request } = forgeCopy(entry.provider);

  return (
    <CreatePullRequestDialogView
      open={open}
      onOpenChange={setOpen}
      request={request}
      trigger={trigger}
    >
      <CreatePullRequest
        missionId={mission.id}
        repositoryId={entry.repositoryId}
        branches={branches}
        provider={entry.provider}
        defaultTitle={mission.name}
        onCreated={(pullRequest) => {
          setOpen(false);
          usePullRequestStore
            .getState()
            .pullRequestCreated(mission.id, entry.repositoryId, pullRequest);
        }}
        onCancel={() => setOpen(false)}
      />
    </CreatePullRequestDialogView>
  );
}

function OpenPullRequestToast({
  title,
  onDismiss,
  repository,
  prompt,
  ...target
}: Suggestion & {
  branches: Branches;
  repository: Pick<Repository, "id" | "name">;
  prompt: MissionPrompt | undefined;
}) {
  const { entry, branches } = target;
  const { request } = forgeCopy(entry.provider);
  const quick = useQuickPrompt({
    label: `Open a ${request}`,
    message: openPullRequestPrompt(branches, entry.provider, repository),
    prompt,
  });

  return (
    <OpenPullRequestToastView
      title={title}
      request={request}
      quickAction={quick?.button}
      reason={quick?.reason}
      onDismiss={onDismiss}
    >
      <CreatePullRequestDialog
        {...target}
        trigger={
          quick ? (
            <CreateManuallyTriggerView request={request} />
          ) : (
            <OpenTriggerView request={request} />
          )
        }
      />
    </OpenPullRequestToastView>
  );
}

type PullRequestSuggestion = Suggestion & { pullRequest: PullRequest };

const reference = ({ entry, pullRequest }: PullRequestSuggestion) =>
  `${forgeCopy(entry.provider).Request} ${changeRequestReference(entry.provider, pullRequest.number)}`;

function FixConflictsToast({
  repository,
  prompt,
  ...suggestion
}: PullRequestSuggestion & {
  repository: Pick<Repository, "id" | "name">;
  prompt: MissionPrompt | undefined;
}) {
  const { pullRequest, title } = suggestion;
  const fix = useConflictFix(pullRequest, repository, prompt, { variant: "primary" });

  return (
    <FixConflictsToastView
      title={title}
      reference={reference(suggestion)}
      state={pullRequest.state}
      baseBranch={pullRequest.baseBranch}
      action={fix?.button}
      reason={fix?.reason}
      onDismiss={suggestion.onDismiss}
    />
  );
}

function MarkReadyToast({
  target,
  ...suggestion
}: PullRequestSuggestion & { target: ForgeItemTarget }) {
  const { mission, entry, pullRequest, title } = suggestion;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function markReady() {
    setBusy(true);
    setError(undefined);

    try {
      await desktop.actOnForgeItem(target, { type: "mark-ready" });
      const store = usePullRequestStore.getState();

      store.pullRequestUpdated(mission.id, entry.repositoryId, {
        ...pullRequest,
        state: "open",
        mergeState: "unknown",
      });

      store.load(mission.id, workspacesKey(mission), 0);
    } catch (failure) {
      setError(userMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <MarkReadyToastView
      title={title}
      reference={reference(suggestion)}
      state={pullRequest.state}
      busy={busy}
      error={error}
      onMarkReady={() => void markReady()}
      onDismiss={suggestion.onDismiss}
    />
  );
}

function SquashToast(suggestion: PullRequestSuggestion) {
  const { mission, entry, pullRequest, title } = suggestion;

  return (
    <SquashToastView
      title={title}
      reference={reference(suggestion)}
      state={pullRequest.state}
      onDismiss={suggestion.onDismiss}
      action={
        <MergePullRequestDialog
          missionId={mission.id}
          repositoryId={entry.repositoryId}
          pullRequest={pullRequest}
          provider={entry.provider}
          initialMethod="squash"
          trigger={<SquashTriggerView />}
        />
      }
    />
  );
}

export function WorkDoneToast({
  mission,
  entry,
  suggestion,
  repository,
  prompt,
  onDismiss,
}: {
  mission: Mission;
  entry: WorkspacePullRequest;
  suggestion: WorkDoneSuggestion;
  repository: Pick<Repository, "id" | "name"> | undefined;
  prompt: MissionPrompt;
  onDismiss: () => void;
}) {
  const shared = {
    mission,
    entry,
    onDismiss,
    title:
      repository && mission.workspaces.length > 1
        ? `Work finished in ${repository.name}`
        : "Work finished",
  };

  const agent = {
    repository: repository ?? { id: entry.repositoryId, name: "Repository unavailable" },
    prompt: repository && prompt,
  };

  switch (suggestion.type) {
    case "open":
      return <OpenPullRequestToast {...shared} {...agent} branches={suggestion.branches} />;
    case "fix-conflicts":
      return <FixConflictsToast {...shared} {...agent} pullRequest={suggestion.pullRequest} />;
    case "mark-ready":
      return (
        <MarkReadyToast
          {...shared}
          pullRequest={suggestion.pullRequest}
          target={suggestion.target}
        />
      );
    case "squash":
      return <SquashToast {...shared} pullRequest={suggestion.pullRequest} />;
  }
}
