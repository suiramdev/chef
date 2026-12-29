import { facts } from "@chef/client-runtime/spending-facts";
import { useState } from "react";

import { useRemote } from "../model/remote";
import { environmentParam, useSettingsServer } from "../model/use-environments";
import { openMission } from "../model/use-mission-actions";
import {
  ActivityPartView,
  AnalyticsView,
  NothingSpentView,
  PriciestMissionView,
  SpendingBarPart,
  SpendingRowView,
  SpendingView,
} from "../screens/analytics-view";
import { ServerPageScreen } from "../settings/server-page";
import { ActivityOverview } from "../ui/activity-overview";
import { Loading, Problem } from "../ui/feedback";

export default function AnalyticsScreen() {
  const environment = useSettingsServer();
  const [part, setPart] = useState<"spending" | "activity">("spending");
  const remote = useRemote(environment?.key, { type: "spending" }, "spending");
  const activity = useRemote(
    environment?.key,
    part === "activity" ? { type: "activity", projectId: null } : null,
    "activity",
  );

  const spending = remote.value?.spending;
  const known = spending ? facts(spending) : null;
  const priciest = spending?.missions.priciest;
  const shown = part === "spending" ? remote : activity;

  return (
    <ServerPageScreen
      title="Analytics"
      scope="read"
      onRefresh={() => void shown.refresh()}
      refreshing={shown.loading && shown.value !== undefined}
    >
      {(page) => (
        <AnalyticsView part={part} onPart={setPart}>
          {shown.error && !shown.value ? (
            <Problem message={shown.error} onRetry={() => void shown.refresh()} />
          ) : !shown.value ? (
            <Loading label="Loading your analytics" />
          ) : part === "activity" ? (
            activity.value ? (
              <ActivityPartView>
                <ActivityOverview
                  days={activity.value.days}
                  labels={{ missions: "Missions", prompts: "Prompts", time: "Working time" }}
                />
              </ActivityPartView>
            ) : null
          ) : !spending || !known ? null : spending.costUsd === 0 &&
            spending.missions.count === 0 ? (
            <NothingSpentView />
          ) : (
            <SpendingView
              cost={spending.costUsd}
              missions={spending.missions.count}
              since={spending.since}
              bar={spending.generations.map((entry) =>
                entry.costUsd > 0 ? (
                  <SpendingBarPart
                    key={entry.kind}
                    kind={entry.kind}
                    ratio={entry.costUsd / spending.costUsd}
                  />
                ) : null,
              )}
              averageMission={known.averageMissionUsd}
              favoriteModel={known.favoriteModel?.name}
              favoriteModelShare={known.favoriteModel?.share}
              cacheShare={known.cacheShare}
              outputTokens={spending.tokens.outputTokens}
              pages={known.pagesWritten}
              priciest={
                priciest ? (
                  <PriciestMissionView
                    name={priciest.name}
                    cost={priciest.costUsd}
                    onPress={() =>
                      openMission(environmentParam(page.environment), priciest.missionId)
                    }
                  />
                ) : null
              }
            >
              {spending.generations.map((entry) => (
                <SpendingRowView
                  key={entry.kind}
                  kind={entry.kind}
                  count={entry.count}
                  cost={entry.costUsd}
                />
              ))}
            </SpendingView>
          )}
        </AnalyticsView>
      )}
    </ServerPageScreen>
  );
}
