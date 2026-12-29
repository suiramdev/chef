import type { ComponentProps } from "react";

import { ReplaceableArea, usePluginMission } from "../../../shared/plugins";
import { MissionHeader } from "./MissionHeader";

export function MissionHeaderArea(props: ComponentProps<typeof MissionHeader>) {
  return (
    <ReplaceableArea
      place="mission-header"
      shared={{
        mission: usePluginMission(props.mission),
        sidebarOpen: props.sidebarOpen,
        setSidebarOpen: props.onSidebarOpenChange,
      }}
    >
      <MissionHeader {...props} />
    </ReplaceableArea>
  );
}
