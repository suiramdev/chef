import type { ForgeTimelineEntry } from "@chef/domain";

import { OwnerIcon } from "../../../features/select-owner";
import type { ItemMission } from "../model/use-item-missions";
import { useItem } from "./item-context";
import { MissionEventView, TimelineEventView, VerdictEventView } from "./TimelineEventView";

type EventEntry = Extract<ForgeTimelineEntry, { type: "event" }>;

type ReviewEntry = Extract<ForgeTimelineEntry, { type: "review" }>;

export function TimelineEvent({ entry }: { entry: EventEntry }) {
  const { detail, now } = useItem();

  return (
    <TimelineEventView
      event={entry.event}
      itemKind={detail.kind}
      provider={detail.provider}
      author={entry.author}
      viewer={detail.viewer.name}
      detail={entry.detail}
      commit={entry.event === "committed" ? entry.id.slice(0, 7) : undefined}
      labelName={entry.label?.name}
      labelColor={entry.label?.color}
      timestamp={entry.createdAt}
      now={now}
    />
  );
}

export function VerdictEvent({ entry }: { entry: ReviewEntry }) {
  const { now } = useItem();

  return (
    <VerdictEventView
      verdict={entry.verdict}
      author={entry.author}
      timestamp={entry.createdAt}
      now={now}
    />
  );
}

export function MissionEvent({
  entry: { mission, owner },
  startedAt,
}: {
  entry: ItemMission;
  startedAt: string;
}) {
  const { now } = useItem();

  return (
    <MissionEventView
      missionId={mission.id}
      missionName={mission.name}
      agentName={owner?.name}
      agentIcon={owner && <OwnerIcon owner={owner} className="size-4" />}
      timestamp={startedAt}
      now={now}
    />
  );
}
