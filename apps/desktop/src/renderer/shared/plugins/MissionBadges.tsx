import type { Mission } from "@chef/domain";
import type { MissionBadge } from "@usechef/plugin-sdk/app";
import type { ReactNode } from "react";

import type { AddedMissionBadge } from "./contributions";
import { usePluginHost } from "./host";
import { usePluginMission } from "./live-data";
import { MissionBadgesView, MissionBadgeView } from "./MissionBadgesView";
import { PluginPart, PluginPartIcon } from "./PluginPart";

const useBadges = () => usePluginHost((state) => state.additions.missionBadges);

export const useHasMissionBadges = (): boolean => useBadges().length > 0;

export function MissionBadgeEntries({
  mission,
  children,
}: {
  mission: Mission;
  children(badge: MissionBadge, added: AddedMissionBadge): ReactNode;
}) {
  const shown = usePluginMission(mission);

  return useBadges().map((added) => (
    <PluginPart key={added.key} onFailure={added.onFailure}>
      <added.Reading mission={shown}>{(badge) => children(badge, added)}</added.Reading>
    </PluginPart>
  ));
}

export function MissionBadges({
  mission,
  id,
  icons = false,
}: {
  mission: Mission;
  id?: string;
  icons?: boolean;
}) {
  if (!useHasMissionBadges()) return null;

  return (
    <MissionBadgesView id={id} icons={icons}>
      <MissionBadgeEntries mission={mission}>
        {({ label, icon, tone }, { title, onFailure }) => (
          <MissionBadgeView
            title={title}
            label={label}
            icon={<PluginPartIcon part={{ icon, onFailure }} className="size-3.5 shrink-0" />}
            tone={tone}
            icons={icons}
          />
        )}
      </MissionBadgeEntries>
    </MissionBadgesView>
  );
}
