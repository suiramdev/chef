import type { Snapshot } from "@chef/protocol";
import type { ReactNode } from "react";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import type { EnvironmentView } from "../model/environments";
import { setPreferences } from "../model/preferences";
import { allows, useEnvironments, useSettingsServer } from "../model/use-environments";
import { Banner, Empty } from "../ui/feedback";
import { PickSheet } from "../ui/pick-sheet";
import { NavBar, Screen } from "../ui/screen";

export type ServerPage = {
  readonly environment: EnvironmentView;
  readonly snapshot: Snapshot;
  readonly editable: boolean;
};

export function ServerPageScreen({
  title,
  actions,
  footer,
  onRefresh,
  refreshing,
  scope = "admin",
  children,
}: {
  readonly title: string;
  readonly actions?: (page: ServerPage) => ReactNode;
  readonly footer?: ReactNode;
  readonly onRefresh?: () => void;
  readonly refreshing?: boolean;
  readonly scope?: "admin" | "operate" | "read";
  readonly children: (page: ServerPage) => ReactNode;
}) {
  const all = useEnvironments();
  const environment = useSettingsServer();
  const [choosing, setChoosing] = useState(false);
  const snapshot = environment?.snapshot ?? null;
  const connected = environment?.state === "connected";
  const page =
    environment && snapshot
      ? { environment, snapshot, editable: connected && allows(environment, scope) }
      : null;

  return (
    <Screen
      onRefresh={onRefresh}
      refreshing={refreshing}
      footer={footer}
      header={
        <NavBar
          title={title}
          subtitle={environment ? `On ${environment.label}` : undefined}
          onTitlePress={all.length > 1 ? () => setChoosing(true) : undefined}
          actions={page ? actions?.(page) : undefined}
        />
      }
    >
      {!page ? (
        <Empty
          icon="laptop"
          title={environment ? `Can’t reach ${environment.label}` : "No server paired"}
          detail={environment ? "These settings live on the server." : undefined}
        />
      ) : (
        <>
          {!connected ? (
            <View style={styles.banner}>
              <Banner
                icon="wifi-off"
                title={`${page.environment.label} is offline`}
                detail="You can look, but not change anything yet."
              />
            </View>
          ) : page.editable ? null : (
            <View style={styles.banner}>
              <Banner
                icon="lock"
                title="This phone can only look"
                detail={
                  scope === "admin"
                    ? "Pair it again with Admin access to change this."
                    : "Pair it again with Operate access to change this."
                }
              />
            </View>
          )}
          {children(page)}
        </>
      )}
      <PickSheet
        open={choosing}
        title="Server"
        value={environment?.key}
        options={all.map((entry) => ({ value: entry.key, label: entry.label }))}
        onClose={() => setChoosing(false)}
        onPick={(settingsServer) => {
          setChoosing(false);
          setPreferences({ settingsServer });
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  banner: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 10 },
});
