import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { useColors } from "../../lib/theme";
import { IconButton } from "../../ui/controls";
import { Group, Note, Row, SectionHeader } from "../../ui/list";
import { NavBar, Screen } from "../../ui/screen";
import { Txt } from "../../ui/text";

const states = {
  idle: "Off",
  connecting: "Connecting…",
  connected: "Connected",
  offline: "Offline",
  incompatible: "Other version",
  unauthorized: "Refused",
  revoked: "No access",
} as const;

export type ServerStatus = keyof typeof states;

export function ServerStateView({ state }: { readonly state: ServerStatus }) {
  const colors = useColors();
  const color =
    state === "connected"
      ? colors.success
      : ["incompatible", "unauthorized", "revoked"].includes(state)
        ? colors.destructive
        : colors.mutedForeground;

  return (
    <View style={styles.state}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Txt variant="small" tone="mutedForeground">
        {states[state]}
      </Txt>
    </View>
  );
}

export function ServerRowView({
  name,
  linux,
  network,
  missions,
  state,
  onPress,
}: {
  readonly name: string;
  readonly linux: boolean;
  readonly network: string;
  readonly missions: number | null;
  readonly state: ServerStatus;
  readonly onPress: () => void;
}) {
  return (
    <Row
      icon={linux ? "server" : "laptop"}
      title={name}
      detail={[
        network,
        missions === null ? null : `${missions} ${missions === 1 ? "mission" : "missions"}`,
      ]
        .filter(Boolean)
        .join(", ")}
      control={<ServerStateView state={state} />}
      trail="forward"
      onPress={onPress}
    />
  );
}

export function ServersView({
  children,
  onAdd,
  onScan,
  onEnterAddress,
}: {
  readonly children?: ReactNode;
  readonly onAdd: () => void;
  readonly onScan: () => void;
  readonly onEnterAddress: () => void;
}) {
  return (
    <Screen
      header={
        <NavBar
          title="Servers"
          actions={<IconButton icon="add" label="Add a server" onPress={onAdd} />}
        />
      }
    >
      {children ? (
        <>
          <View style={styles.gap} />
          <Group>{children}</Group>
          <Note>
            Missions from every connected server share one list. One that is offline never holds up
            the others.
          </Note>
        </>
      ) : null}
      <SectionHeader title="Add a server" />
      <Group>
        <Row icon="qr-code" title="Scan QR code" trail="forward" onPress={onScan} />
        <Row icon="keyboard" title="Enter address" trail="forward" onPress={onEnterAddress} />
      </Group>
    </Screen>
  );
}

const styles = StyleSheet.create({
  state: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  gap: { height: 6 },
});
