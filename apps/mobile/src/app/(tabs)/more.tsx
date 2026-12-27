import { router } from "expo-router";
import { StyleSheet, View } from "react-native";

import { useColors } from "../../lib/theme";
import { useEnvironments } from "../../model/use-environments";
import { pluginPagesPrototype } from "../../prototype/bridge";
import { Group, Row, SectionHeader } from "../../ui/list";
import { LargeTitle, Screen } from "../../ui/screen";
import { ServerRow } from "../servers/index";

export default function MoreScreen() {
  const colors = useColors();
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
    <Screen tabs header={<LargeTitle title="More" />}>
      <View style={styles.gap} />
      <Group>
        <Row
          icon="note"
          title="Drafts"
          value={drafts > 0 ? String(drafts) : undefined}
          trail="forward"
          onPress={() => router.push("/drafts")}
        />
        <Row
          icon="store"
          title="Marketplace"
          trail="forward"
          onPress={() => router.push("/marketplace")}
        />
        <Row
          icon="pie-chart"
          title="Analytics"
          trail="forward"
          onPress={() => router.push("/analytics")}
        />
        {pluginPagesPrototype ? (
          <Row
            icon="puzzle"
            title="Plug-in pages (prototype)"
            trail="forward"
            onPress={() => router.push("/prototype/plugins")}
          />
        ) : null}
        <Row
          icon="archive"
          title="Archived"
          value={archived > 0 ? String(archived) : undefined}
          trail="forward"
          onPress={() => router.push("/archived")}
        />
      </Group>
      <SectionHeader title="Servers" />
      <Group>
        {all.map((environment) => (
          <ServerRow key={environment.key} environment={environment} />
        ))}
        <Row
          icon="qr-code"
          title="Add a server"
          trail="forward"
          onPress={() => router.push("/pair")}
        />
      </Group>
      <View style={styles.space} />
      <Group>
        <Row
          icon="settings"
          title="Settings"
          trail="forward"
          onPress={() => router.push("/settings")}
        />
      </Group>
      <View style={{ height: 12, backgroundColor: colors.background }} />
    </Screen>
  );
}

const styles = StyleSheet.create({ gap: { height: 6 }, space: { height: 16 } });
