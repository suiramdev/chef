import { changeRequestReference, forgeCopy } from "@chef/client-runtime/forge-copy";
import type {
  ForgeItemTarget,
  GitHubBranch,
  Mission,
  PullRequest,
  Repository,
  WorkspacePullRequest,
} from "@chef/domain";
import { AlertDialogTrigger } from "@chef/ui/components/alert-dialog";
import { Button } from "@chef/ui/components/button";
import { ComposerToast } from "@chef/ui/components/composer";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@chef/ui/components/dialog";
import { Spinner } from "@chef/ui/components/spinner";
import { IconPullRequest } from "@pixilui/icons/react/pull-request";
import { useState } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { usePullRequestStore, workspacesKey } from "../../../shared/model";
import type { MissionPrompt } from "../model/use-mission-prompt";
import { MergePullRequestDialog } from "./pull-request-actions";
import {
  creatableBranches,
  CreatePullRequest,
  isOpen,
  PullRequestStateIcon,
  useConflictFix,
} from "./pull-request-parts";

type Suggestion = {
  mission: Mission;
  entry: WorkspacePullRequest;
  title: string;
};

function OpenPullRequestToast({
  mission,
  entry,
  title,
  branches,
}: Suggestion & { branches: { head: GitHubBranch; base: GitHubBranch } }) {
  const [open, setOpen] = useState(false);
  const { request } = forgeCopy(entry.provider);

  return (
    <ComposerToast
      icon={<IconPullRequest />}
      title={title}
      action={
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger render={<Button type="button" size="sm" />}>
            {`Open a ${request}`}
          </DialogTrigger>
          <DialogContent className="sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>{`Open a ${request}`}</DialogTitle>
            </DialogHeader>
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
          </DialogContent>
        </Dialog>
      }
    />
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
  const fix = useConflictFix(pullRequest, repository, prompt);

  return (
    <ComposerToast
      icon={<PullRequestStateIcon pullRequest={pullRequest} />}
      title={`${title}. ${reference(suggestion)} conflicts with ${pullRequest.baseBranch}.`}
      action={fix?.button}
    >
      {fix?.reason && <p className="pl-6 text-xs text-muted-foreground">{fix.reason}</p>}
    </ComposerToast>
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
    <ComposerToast
      icon={<PullRequestStateIcon pullRequest={pullRequest} />}
      title={`${title}. ${reference(suggestion)} is a draft.`}
      action={
        <Button type="button" size="sm" disabled={busy} onClick={() => void markReady()}>
          {busy && <Spinner data-icon="inline-start" aria-hidden />}
          Mark as ready
        </Button>
      }
    >
      {error && (
        <p role="alert" className="pl-6 text-xs text-destructive">
          {error}
        </p>
      )}
    </ComposerToast>
  );
}

function SquashToast(suggestion: PullRequestSuggestion) {
  const { mission, entry, pullRequest, title } = suggestion;

  return (
    <ComposerToast
      icon={<PullRequestStateIcon pullRequest={pullRequest} />}
      title={`${title}. ${reference(suggestion)} is open.`}
      action={
        <MergePullRequestDialog
          missionId={mission.id}
          repositoryId={entry.repositoryId}
          pullRequest={pullRequest}
          provider={entry.provider}
          initialMethod="squash"
          trigger={
            <AlertDialogTrigger render={<Button type="button" size="sm" />}>
              Squash & merge
            </AlertDialogTrigger>
          }
        />
      }
    />
  );
}

export type WorkDoneSuggestion =
  | { type: "open"; branches: { head: GitHubBranch; base: GitHubBranch } }
  | { type: "fix-conflicts"; pullRequest: PullRequest }
  | { type: "mark-ready"; pullRequest: PullRequest; target: ForgeItemTarget }
  | { type: "squash"; pullRequest: PullRequest };

export function workDoneSuggestion(entry: WorkspacePullRequest): WorkDoneSuggestion | undefined {
  if (entry.result.status !== "found") {
    const branches = entry.changed ? creatableBranches(entry) : undefined;

    return branches && { type: "open", branches };
  }

  const { pullRequest } = entry.result;

  if (!isOpen(pullRequest)) return undefined;

  if (pullRequest.mergeable === "conflicting" || pullRequest.mergeState === "dirty")
    return { type: "fix-conflicts", pullRequest };

  if (pullRequest.state === "draft")
    return entry.provider && pullRequest.baseRepository
      ? {
          type: "mark-ready",
          pullRequest,
          target: {
            provider: entry.provider,
            hostname: new URL(pullRequest.url).hostname,
            repository: pullRequest.baseRepository,
            kind: "pull-request",
            number: pullRequest.number,
          },
        }
      : undefined;

  return pullRequest.mergeMethods.includes("squash") ? { type: "squash", pullRequest } : undefined;
}

export function WorkDoneToast({
  mission,
  entry,
  suggestion,
  repository,
  prompt,
}: {
  mission: Mission;
  entry: WorkspacePullRequest;
  suggestion: WorkDoneSuggestion;
  repository: Pick<Repository, "id" | "name"> | undefined;
  prompt: MissionPrompt;
}) {
  const shared = {
    mission,
    entry,
    title:
      repository && mission.workspaces.length > 1
        ? `Work finished in ${repository.name}`
        : "Work finished",
  };

  switch (suggestion.type) {
    case "open":
      return <OpenPullRequestToast {...shared} branches={suggestion.branches} />;
    case "fix-conflicts":
      return (
        <FixConflictsToast
          {...shared}
          pullRequest={suggestion.pullRequest}
          repository={repository ?? { id: entry.repositoryId, name: "Repository unavailable" }}
          prompt={repository && prompt}
        />
      );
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
