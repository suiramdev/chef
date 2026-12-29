import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { useColors } from "../../lib/theme";
import { Group, Row, SectionHeader } from "../../ui/list";
import { LargeTitle, Screen } from "../../ui/screen";

export function MoreView({
  drafts,
  archived,
  onDrafts,
  onMarketplace,
  onAnalytics,
  onArchived,
  onAddServer,
  onSettings,
  children,
}: {
  readonly drafts: number;
  readonly archived: number;
  readonly onDrafts: () => void;
  readonly onMarketplace: () => void;
  readonly onAnalytics: () => void;
  readonly onArchived: () => void;
  readonly onAddServer: () => void;
  readonly onSettings: () => void;
  readonly children?: ReactNode;
}) {
  const colors = useColors();

  return (
    <Screen tabs header={<LargeTitle title="More" />}>
      <View style={styles.gap} />
      <Group>
        <Row
          icon="note"
          title="Drafts"
          value={drafts > 0 ? String(drafts) : undefined}
          trail="forward"
          onPress={onDrafts}
        />
        <Row icon="store" title="Marketplace" trail="forward" onPress={onMarketplace} />
        <Row icon="pie-chart" title="Analytics" trail="forward" onPress={onAnalytics} />
        <Row
          icon="archive"
          title="Archived"
          value={archived > 0 ? String(archived) : undefined}
          trail="forward"
          onPress={onArchived}
        />
      </Group>
      <SectionHeader title="Servers" />
      <Group>
        {children}
        <Row icon="qr-code" title="Add a server" trail="forward" onPress={onAddServer} />
      </Group>
      <View style={styles.space} />
      <Group>
        <Row icon="settings" title="Settings" trail="forward" onPress={onSettings} />
      </Group>
      <View style={{ height: 12, backgroundColor: colors.background }} />
    </Screen>
  );
}

const styles = StyleSheet.create({ gap: { height: 6 }, space: { height: 16 } });
