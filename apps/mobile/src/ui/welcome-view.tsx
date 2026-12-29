import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { themed } from "../lib/theme";
import { Button } from "./controls";
import { Icon } from "./icon";
import { useTabBarInset } from "./screen";
import { Txt } from "./text";

export function WelcomeView({
  avatar,
  onScan,
  onEnterAddress,
}: {
  readonly avatar: ReactNode;
  readonly onScan: () => void;
  readonly onEnterAddress: () => void;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const tabBar = useTabBarInset();

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.words}>
        {avatar}
        <Txt variant="display" accessibilityRole="header" style={styles.title}>
          Your missions, away from your desk
        </Txt>
        <Txt tone="mutedForeground">
          Chef runs on your computer or a server. This app connects to it, so you can follow and
          direct your agents from here.
        </Txt>
        <View style={styles.hint}>
          <Icon icon="laptop" tone="mutedForeground" />
          <Txt variant="small" tone="mutedForeground" style={styles.fill}>
            On your computer, open Chef, then{" "}
            <Txt variant="label">Settings, Connections, Pair a device</Txt>.
          </Txt>
        </View>
      </View>
      <View style={[styles.actions, { paddingBottom: 16 + tabBar }]}>
        <Button label="Scan QR code" icon="qr-code" onPress={onScan} />
        <Button label="Enter address" icon="keyboard" tone="secondary" onPress={onEnterAddress} />
      </View>
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    fill: { flex: 1 },
    words: { flex: 1, justifyContent: "center", paddingHorizontal: 24, gap: 14 },
    title: { fontSize: 36, lineHeight: 41, letterSpacing: -0.8, marginTop: 6 },
    hint: { flexDirection: "row", gap: 12, marginTop: 10 },
    actions: { padding: 16, gap: 10 },
  }),
);
