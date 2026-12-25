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
import { Button } from "@chef/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { IconForward } from "@pixilui/icons/react/forward";
import { Match } from "effect";
import { useRef, useState } from "react";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";

type Choice = "default" | "on" | "off";

const choiceOf = (watch: Mission["watchPullRequests"]): Choice =>
  watch === undefined || watch === null ? "default" : watch ? "on" : "off";

const watchOf = (choice: Choice): boolean | null => (choice === "default" ? null : choice === "on");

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

  const items = [
    { value: "default", label: `Default (${fallback ? "On" : "Off"})` },
    { value: "on", label: "On" },
    { value: "off", label: "Off" },
  ] as const;

  function choose(next: Choice) {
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
    <Collapsible render={<section aria-label="Watch pull requests" />}>
      <CollapsibleTrigger render={<Button type="button" variant="ghost" size="sm" />}>
        Watch pull requests · {watching ? "On" : "Off"}
        <IconForward aria-hidden="true" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="mx-3 mt-1 mb-2 space-y-2">
          <Select
            items={items}
            value={choice}
            disabled={mission.archivedAt !== null}
            onValueChange={(value) => {
              const next = items.find((item) => item.value === value)?.value;

              if (next) choose(next);
            }}
          >
            <SelectTrigger className="w-36 shrink-0" aria-label="Watch pull requests">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {items.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            {watching
              ? `Chef checks this mission's GitHub pull requests every 2 minutes and wakes ${answerer} when a check fails, a reviewer comments or the branch conflicts.`
              : mission.archivedAt === null
                ? "Chef doesn't check this mission's pull requests."
                : "Chef doesn't watch the pull requests of archived missions."}
          </p>
          {watching && watches.length > 0 && (
            <ul aria-label="Pull request watch status" className="space-y-1 text-xs">
              {watches.map((watch) => {
                const name = project?.repositories.find(
                  (repository) => repository.id === watch.repositoryId,
                )?.name;

                return (
                  <li
                    key={watch.repositoryId}
                    className={
                      watch.status === "unavailable" ? "text-destructive" : "text-muted-foreground"
                    }
                  >
                    {watches.length > 1 && name ? `${name}: ` : ""}
                    {statusText(watch)}
                  </li>
                );
              })}
            </ul>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
      </CollapsibleContent>
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </Collapsible>
  );
}
