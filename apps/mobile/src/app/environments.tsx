import { router, Stack } from "expo-router";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { colors, space, text } from "../lib/theme";
import { environments, type EnvironmentView } from "../model/environments";
import { pairingApi } from "../model/pairing";
import type { EnvironmentAccess } from "../model/pairing-failure";
import { platformLabel } from "../model/pairing-input";
import { useEnvironments } from "../model/use-environments";
import { Icon } from "../ui/icons";
import { Group, Pill } from "../ui/pairing/parts";
import { Button, Card, TransportBadge } from "../ui/primitives";

function when(iso: string): string {
  const date = new Date(iso);
  const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });

  return date.toDateString() === new Date().toDateString()
    ? `today at ${time}`
    : `on ${date.toLocaleDateString()} at ${time}`;
}

function LostAccess({
  environment,
  access,
}: {
  readonly environment: EnvironmentView;
  readonly access: Exclude<EnvironmentAccess, { kind: "ok" }>;
}) {
  const platform = environment.hello ? platformLabel(environment.hello.machine.platform) : null;
  const meta = [platform, environment.snapshot ? "cached, read-only" : null]
    .filter(Boolean)
    .join(" · ");

  const lead =
    access.kind === "revoked"
      ? `${environment.label} revoked this phone${access.at ? ` ${when(access.at)}` : ""}.`
      : `${environment.label} no longer accepts this phone's token.`;

  return (
    <View style={styles.lost}>
      <Group>
        <View style={styles.lostHeader}>
          <View style={styles.flex}>
            <Text style={styles.lostName} numberOfLines={1}>
              {environment.label}
            </Text>
            {meta ? <Text style={text.muted}>{meta}</Text> : null}
          </View>
          <Pill tone="bad" label={access.kind === "revoked" ? "Access revoked" : "Token refused"} />
        </View>
        <Text style={styles.lostBody}>
          {lead} Its missions stay as last seen and no longer update.
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push("/pair")}
          style={({ pressed }) => [styles.lostRow, pressed && styles.pressed]}
        >
          <Text style={styles.lostAction}>Pair again</Text>
          <Icon name="chevron-right" size={16} color={colors.faint} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => void environments.remove(environment.key)}
          style={({ pressed }) => [styles.lostRow, pressed && styles.pressed]}
        >
          <Text style={styles.forget}>Forget this environment</Text>
        </Pressable>
      </Group>
    </View>
  );
}

function AddButton() {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Add environment"
      onPress={() => router.push("/pair")}
      style={({ pressed }) => [styles.add, pressed && styles.addPressed]}
    >
      <View style={styles.addFill}>
        <Icon name="plus" size={20} color={colors.foreground} />
      </View>
    </Pressable>
  );
}

export default function EnvironmentsScreen() {
  const all = useEnvironments();

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
    >
      <Stack.Screen options={{ headerLargeTitle: true, headerRight: () => <AddButton /> }} />
      {all.map((environment) => {
        const access = pairingApi.access(environment);

        return access.kind !== "ok" ? (
          <LostAccess key={environment.key} environment={environment} access={access} />
        ) : (
          <Card key={environment.key}>
            <View style={styles.header}>
              <Text style={text.title}>{environment.label}</Text>
              <TransportBadge state={environment.state} />
            </View>
            <Text style={text.mono}>{environment.url}</Text>
            {environment.hello ? (
              <Text style={text.muted}>
                {environment.hello.machine.platform} · daemon {environment.hello.daemonVersion} ·
                protocol {environment.hello.protocolVersion} · scopes{" "}
                {environment.hello.scopes.join(", ")}
              </Text>
            ) : null}
            {environment.detail && environment.state !== "connected" ? (
              <Text style={[text.muted, styles.detail]}>{environment.detail}</Text>
            ) : null}
            <View style={styles.actions}>
              <Button
                label="Retry"
                variant="secondary"
                onPress={() => environments.retry(environment.key)}
              />
              <Button
                label="Forget"
                variant="destructive"
                onPress={() => void environments.remove(environment.key)}
              />
            </View>
          </Card>
        );
      })}
      {all.length === 0 ? (
        <Button label="Add environment" onPress={() => router.push("/pair")} />
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: space.lg, gap: space.md },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  actions: { flexDirection: "row", gap: space.sm, marginTop: space.xs },
  detail: { color: colors.warning },
  flex: { flex: 1 },
  pressed: { backgroundColor: colors.muted },
  add: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    marginRight: Platform.OS === "web" ? space.sm : 0,
  },
  addPressed: { opacity: 0.7 },
  addFill: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.muted,
    alignItems: "center",
    justifyContent: "center",
  },
  lost: { marginHorizontal: -16, marginTop: -8 },
  lostHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingTop: 12,
    paddingBottom: 10,
    paddingLeft: 16,
    paddingRight: 14,
  },
  lostName: { color: colors.foreground, fontSize: 16, lineHeight: 21, fontWeight: "500" },
  lostBody: {
    color: colors.mutedForeground,
    fontSize: 15,
    lineHeight: 20,
    paddingTop: 10,
    paddingBottom: 12,
    paddingHorizontal: 16,
  },
  lostRow: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingLeft: 16,
    paddingRight: 14,
  },
  lostAction: { color: colors.foreground, fontSize: 16, fontWeight: "500" },
  forget: { color: colors.destructive, fontSize: 16 },
});
