import { listedMissions } from "@chef/client-runtime/listed-missions";
import { router } from "expo-router";
import { StyleSheet, View } from "react-native";

import { useColors } from "../../lib/theme";
import type { EnvironmentView } from "../../model/environments";
import { overlayDomains } from "../../model/pairing";
import { networkLabel, networkOf } from "../../model/pairing-input";
import { useEnvironments } from "../../model/use-environments";
import { IconButton } from "../../ui/controls";
import { Group, Note, Row, SectionHeader } from "../../ui/list";
import { NavBar, Screen } from "../../ui/screen";
import { Txt } from "../../ui/text";

const states: Record<EnvironmentView["state"], string> = {
  idle: "Off",
  connecting: "Connecting…",
  connected: "Connected",
  offline: "Offline",
  incompatible: "Other version",
  unauthorized: "Refused",
  revoked: "No access",
};

export function ServerState({ environment }: { readonly environment: EnvironmentView }) {
  const colors = useColors();
  const color =
    environment.state === "connected"
      ? colors.success
      : ["incompatible", "unauthorized", "revoked"].includes(environment.state)
        ? colors.destructive
        : colors.mutedForeground;

  return (
    <View style={styles.state}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Txt variant="small" tone="mutedForeground">
        {states[environment.state]}
      </Txt>
    </View>
  );
}

export function ServerRow({ environment }: { readonly environment: EnvironmentView }) {
  const missions = environment.snapshot ? listedMissions(environment.snapshot).length : null;

  return (
    <Row
      icon={environment.platform === "linux" ? "server" : "laptop"}
      title={environment.label}
      detail={[
        networkLabel(networkOf(environment.url, overlayDomains)),
        missions === null ? null : `${missions} ${missions === 1 ? "mission" : "missions"}`,
      ]
        .filter(Boolean)
        .join(", ")}
      control={<ServerState environment={environment} />}
      trail="forward"
      onPress={() =>
        router.push({ pathname: "/servers/[server]", params: { server: environment.key } })
      }
    />
  );
}

export default function ServersScreen() {
  const all = useEnvironments();

  return (
    <Screen
      header={
        <NavBar
          title="Servers"
          actions={
            <IconButton icon="add" label="Add a server" onPress={() => router.push("/pair")} />
          }
        />
      }
    >
      {all.length > 0 ? (
        <>
          <View style={styles.gap} />
          <Group>
            {all.map((environment) => (
              <ServerRow key={environment.key} environment={environment} />
            ))}
          </Group>
          <Note>
            Missions from every connected server share one list. One that is offline never holds up
            the others.
          </Note>
        </>
      ) : null}
      <SectionHeader title="Add a server" />
      <Group>
        <Row
          icon="qr-code"
          title="Scan QR code"
          trail="forward"
          onPress={() => router.push("/pair")}
        />
        <Row
          icon="keyboard"
          title="Enter address"
          trail="forward"
          onPress={() => router.push({ pathname: "/pair", params: { by: "address" } })}
        />
      </Group>
    </Screen>
  );
}

const styles = StyleSheet.create({
  state: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  gap: { height: 6 },
});
