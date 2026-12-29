import { changeRequestReference, forgeCopy } from "@chef/client-runtime/forge-copy";
import {
  type AgentMessage,
  conflictFixPrompt,
  openPullRequestPrompt,
  workDoneStep,
  workDoneSuggestion,
} from "@chef/client-runtime/work-done";
import type { Mission, WorkspacePullRequest } from "@chef/domain";
import { router } from "expo-router";

import type { EnvironmentView } from "../model/environments";
import { setPreferences, usePreferences } from "../model/preferences";
import { useRemote } from "../model/remote";
import { allows, environmentParam } from "../model/use-environments";
import { openPullRequest } from "./open-pull-request";
import { WorkDoneView } from "./work-done-view";

type Asking = {
  readonly environment: EnvironmentView;
  readonly mission: Mission;
  readonly disabled: boolean;
  readonly onAsk: (message: AgentMessage) => void;
};

const rememberedDismissals = 12;

function Suggestion({
  environment,
  mission,
  finished,
  entry,
  disabled,
  onAsk,
}: Asking & { readonly finished: string; readonly entry: WorkspacePullRequest }) {
  const { dismissedWorkDone = [] } = usePreferences();
  const suggestion = workDoneSuggestion(entry);
  const project = environment.snapshot?.projects.find(({ id }) => id === mission.projectId) ?? null;
  const repository = project?.repositories.find(({ id }) => id === entry.repositoryId);

  if (!suggestion || !repository) return null;

  const step = `${finished} ${workDoneStep(entry, suggestion)}`;

  if (dismissedWorkDone.includes(step)) return null;

  const dismiss = () =>
    setPreferences({
      dismissedWorkDone: [...dismissedWorkDone, step].slice(-rememberedDismissals),
    });

  const { badge, request, Request } = forgeCopy(entry.provider);
  const headline =
    mission.workspaces.length > 1 ? `Work finished in ${repository.name}` : "Work finished";

  if (suggestion.type === "open")
    return (
      <WorkDoneView
        text={headline}
        action={`Open ${badge}`}
        asks
        disabled={disabled}
        manual={`Create the ${request} manually`}
        manualDisabled={disabled}
        onAction={() =>
          onAsk(openPullRequestPrompt(suggestion.branches, entry.provider, repository))
        }
        onManual={
          allows(environment, "git")
            ? () =>
                router.push({
                  pathname: "/env/[environmentId]/mission/[missionId]/pull-request",
                  params: {
                    environmentId: environmentParam(environment),
                    missionId: mission.id,
                    repositoryId: entry.repositoryId,
                  },
                })
            : undefined
        }
        onDismiss={dismiss}
      />
    );

  const { pullRequest } = suggestion;
  const reference = `${Request} ${changeRequestReference(entry.provider, pullRequest.number)}`;
  const conflicts = suggestion.type === "fix-conflicts";
  const state = conflicts
    ? "has conflicts"
    : suggestion.type === "mark-ready"
      ? "is a draft"
      : "is open";

  return (
    <WorkDoneView
      text={`${headline}. ${reference} ${state}.`}
      open={pullRequest.state !== "draft"}
      action={conflicts ? "Fix conflicts" : "Review"}
      asks={conflicts}
      disabled={conflicts && disabled}
      onAction={() =>
        conflicts
          ? onAsk(conflictFixPrompt(pullRequest, repository))
          : openPullRequest(environment, project, entry.repositoryId, pullRequest)
      }
      onDismiss={dismiss}
    />
  );
}

export function WorkDone({ finished, ...asking }: Asking & { readonly finished: string | null }) {
  const { environment, mission } = asking;
  const requests = useRemote(
    environment.key,
    finished && mission.workspaces.length > 0
      ? { type: "mission-pull-requests", missionId: mission.id }
      : null,
    "mission-pull-requests",
    { timeoutMs: 30_000, refreshOn: finished },
  );

  if (finished === null || requests.loading || requests.error) return null;

  return requests.value?.pullRequests.map((entry) => (
    <Suggestion key={entry.repositoryId} finished={finished} entry={entry} {...asking} />
  ));
}
