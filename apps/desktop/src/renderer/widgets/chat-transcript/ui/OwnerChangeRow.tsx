import { ownerChangeParts } from "@chef/client-runtime/owner-change";
import type { OwnerChange } from "@chef/client-runtime/thread-projection";
import { memo } from "react";

import { useDesktopState } from "../../../shared/api";
import { OwnerChangeRowView } from "./OwnerChangeRowView";

export const OwnerChangeRow = memo(function OwnerChangeRow({
  change,
  inMission,
}: {
  change: OwnerChange;
  inMission: boolean;
}) {
  const { view } = useDesktopState();
  const mission =
    inMission || view.status !== "ready"
      ? undefined
      : view.snapshot.missions.find((item) => item.id === change.missionId);

  const { lead, trail } = ownerChangeParts(change);

  return (
    <OwnerChangeRowView
      lead={lead}
      name={inMission ? "this mission" : (mission?.name ?? "a deleted mission")}
      missionId={mission?.id}
      trail={trail}
      note={change.note}
    />
  );
});
