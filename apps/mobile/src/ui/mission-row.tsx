import { formatCompactRelativeTime } from "@chef/client-runtime/relative-time";
import { memo } from "react";

import type { MissionItem } from "../model/mission-list";
import { MissionRowView } from "./mission-row-view";

export const MissionRow = memo(function MissionRow({
  item,
  now,
  selected,
  onPress,
  onLongPress,
}: {
  readonly item: MissionItem;
  readonly now: number;
  readonly selected?: boolean;
  readonly onPress: () => void;
  readonly onLongPress?: () => void;
}) {
  const { mission, status, meta, pullRequest, environment } = item;

  return (
    <MissionRowView
      name={mission.name}
      meta={meta}
      time={formatCompactRelativeTime(mission.lastActivityAt, now)}
      status={status}
      pullRequest={pullRequest?.state}
      nested={item.nested}
      offline={environment.state !== "connected"}
      selected={selected}
      onPress={onPress}
      onLongPress={onLongPress}
    />
  );
});
