import { missionOwner } from "@chef/client-runtime/mission-owner";
import {
  defaultAgentName,
  type Mission,
  missionWatchesPullRequests,
  type Project,
  type PullRequestWatch,
  pullRequestWakeUpLimit,
  threadWatchPullRequests,
} from "@chef/domain";
import { Match } from "effect";
import { useRef, useState } from "react";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import {
  MissionPullRequestWatchView,
  WatchStatusView,
  type WatchChoice,
} from "./MissionPullRequestWatchView";

const choiceOf = (watch: Mission["watchPullRequests"]): WatchChoice =>
  watch === undefined || watch === null ? "default" : watch ? "on" : "off";

const watchOf = (choice: WatchChoice): boolean | null =>
  choice === "default" ? null : choice === "on";

function statusText(watch: PullRequestWatch): string {
  const reference = watch.pullRequest ? `#${watch.pullRequest.number}` : "The pull request";

  return Match.value(watch.status).pipe(
    Match.when("waiting", () => "No open pull request yet."),
    Match.when("watching", () =>
      watch.wakeUps > 0
        ? `Watching ${reference}: ${watch.wakeUps} of ${pullRequestWakeUpLimit} wake-ups used.`
        : `Watching ${reference}.`,
    ),
    Match.when(
      "paused",
      () =>
        `Paused on ${reference} after ${pullRequestWakeUpLimit} wake-ups. Send a message in this mission to resume.`,
    ),
    Match.when(
      "ended",
      () => `${reference} is ${(watch.message ?? "closed").toLowerCase()}, so watching stopped.`,
    ),
    Match.orElse(() => watch.message ?? "Chef can't watch this repository."),
  );
}

export function MissionPullRequestWatch({
  mission,
  project,
}: {
  mission: Mission;
  project: Project | null;
}) {
  const { view } = useDesktopState();
  const [error, setError] = useState<string>();
  const [announcement, setAnnouncement] = useState("");
  const saving = useRef(false);

  if (view.status !== "ready") return null;

  const fallback = threadWatchPullRequests(view.snapshot.threadSettings);
  const choice = choiceOf(mission.watchPullRequests);
  const watching = missionWatchesPullRequests(mission, view.snapshot.threadSettings);
  const answerer = missionOwner(mission, view.snapshot.bots)?.name ?? defaultAgentName;
  const watches = view.snapshot.pullRequestWatches.filter(
    (watch) => watch.missionId === mission.id,
  );

  function choose(next: WatchChoice) {
    if (next === choice || saving.current) return;
    saving.current = true;
    setError(undefined);

    void desktop
      .request({
        type: "set-mission-watch-pull-requests",
        missionId: mission.id,
        watch: watchOf(next),
      })
      .then(
        () =>
          setAnnouncement(
            (watchOf(next) ?? fallback)
              ? "Chef watches this mission's pull requests."
              : "Chef no longer watches this mission's pull requests.",
          ),
        (cause: unknown) => setError(userMessage(cause)),
      )
      .finally(() => {
        saving.current = false;
      });
  }

  return (
    <MissionPullRequestWatchView
      choice={choice}
      defaultOn={fallback}
      watching={watching}
      archived={mission.archivedAt !== null}
      answerer={answerer}
      error={error}
      announcement={announcement}
      onChoose={choose}
    >
      {watches.length > 0 &&
        watches.map((watch) => {
          const name = project?.repositories.find(
            (repository) => repository.id === watch.repositoryId,
          )?.name;

          return (
            <WatchStatusView key={watch.repositoryId} unavailable={watch.status === "unavailable"}>
              {watches.length > 1 && name ? `${name}: ` : ""}
              {statusText(watch)}
            </WatchStatusView>
          );
        })}
    </MissionPullRequestWatchView>
  );
}
