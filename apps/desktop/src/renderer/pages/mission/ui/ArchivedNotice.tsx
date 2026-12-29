import type { Mission } from "@chef/domain";

import { useUnarchiveMission } from "../../../features/archive-mission";
import { useDesktopState } from "../../../shared/api";
import { ArchivedNoticeView } from "./ArchivedNoticeView";

export function ArchivedNotice({
  mission,
  active,
  stopping,
  stopReason,
  onStop,
}: {
  mission: Mission;
  active: boolean;
  stopping: boolean;
  stopReason: string | undefined;
  onStop(): void;
}) {
  const { connectionLost } = useDesktopState();
  const { unarchive, pending } = useUnarchiveMission(mission);

  return (
    <ArchivedNoticeView
      active={active}
      stopping={stopping}
      stopReason={stopReason}
      unarchiveDisabled={pending || connectionLost}
      onUnarchive={() => void unarchive()}
      onStop={onStop}
    />
  );
}
