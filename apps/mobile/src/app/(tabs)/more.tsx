import { router } from "expo-router";

import { useEnvironments } from "../../model/use-environments";
import { MoreView } from "../../screens/tabs/more-view";
import { ServerRow } from "../servers/index";

export default function MoreScreen() {
  const all = useEnvironments();
  const drafts = all.reduce(
    (count, { snapshot }) =>
      count + (snapshot?.drafts.filter((draft) => draft.launchedAt === null).length ?? 0),
    0,
  );

  const archived = all.reduce(
    (count, { snapshot }) =>
      count + (snapshot?.missions.filter((mission) => mission.archivedAt !== null).length ?? 0),
    0,
  );

  return (
    <MoreView
      drafts={drafts}
      archived={archived}
      onDrafts={() => router.push("/drafts")}
      onMarketplace={() => router.push("/marketplace")}
      onAnalytics={() => router.push("/analytics")}
      onArchived={() => router.push("/archived")}
      onAddServer={() => router.push("/pair")}
      onSettings={() => router.push("/settings")}
    >
      {all.map((environment) => (
        <ServerRow key={environment.key} environment={environment} />
      ))}
    </MoreView>
  );
}
