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
import { AlertDialogTrigger } from "@chef/ui/components/alert-dialog";
import { Button } from "@chef/ui/components/button";
import { ButtonGroup } from "@chef/ui/components/button-group";
import { ComposerToast } from "@chef/ui/components/composer";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@chef/ui/components/dialog";
import { Spinner } from "@chef/ui/components/spinner";
import { IconDisclosure } from "@pixilui/icons/react/disclosure";
import { IconPullRequest } from "@pixilui/icons/react/pull-request";
import { useState, type ReactElement } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { usePullRequestStore, workspacesKey } from "../../../shared/model";
import type { MissionPrompt } from "../model/use-mission-prompt";
import { MergePullRequestDialog } from "./pull-request-actions";
import {
  CreatePullRequest,
  PullRequestStateIcon,
  useConflictFix,
  useQuickPrompt,
} from "./pull-request-parts";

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
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger}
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
  const label = `Open a ${request}`;
  const quick = useQuickPrompt({
    label,
    message: openPullRequestPrompt(branches, entry.provider, repository),
    prompt,
  });

  return (
    <ComposerToast
      icon={<IconPullRequest />}
      title={title}
      onDismiss={onDismiss}
      action={
        quick ? (
          <ButtonGroup aria-label={label}>
            {quick.button}
            <CreatePullRequestDialog
              {...target}
              trigger={
                <DialogTrigger
                  render={
                    <Button
                      type="button"
                      size="icon-sm"
                      aria-label={`Create the ${request} manually`}
                      title={`Create the ${request} manually`}
                    />
                  }
                >
                  <IconDisclosure aria-hidden="true" />
                </DialogTrigger>
              }
            />
          </ButtonGroup>
        ) : (
          <CreatePullRequestDialog
            {...target}
            trigger={
              <DialogTrigger render={<Button type="button" size="sm" />}>{label}</DialogTrigger>
            }
          />
        )
      }
    >
      {quick?.reason && <p className="pl-6 text-xs text-muted-foreground">{quick.reason}</p>}
    </ComposerToast>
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
    <ComposerToast
      icon={<PullRequestStateIcon pullRequest={pullRequest} />}
      title={`${title}. ${reference(suggestion)} conflicts with ${pullRequest.baseBranch}.`}
      action={fix?.button}
      onDismiss={suggestion.onDismiss}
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
      onDismiss={suggestion.onDismiss}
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
      onDismiss={suggestion.onDismiss}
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
