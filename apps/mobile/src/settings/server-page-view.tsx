import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Banner, Empty } from "../ui/feedback";
import { NavBar, Screen } from "../ui/screen";

export type ServerPageState = "unpaired" | "unreachable" | "offline" | "read-only" | "editable";

export function ServerPageView({
  title,
  server,
  state,
  scope,
  actions,
  footer,
  picker,
  onChooseServer,
  onRefresh,
  refreshing,
  children,
}: {
  readonly title: string;
  readonly server?: string;
  readonly state: ServerPageState;
  readonly scope: "admin" | "operate" | "read";
  readonly actions?: ReactNode;
  readonly footer?: ReactNode;
  readonly picker?: ReactNode;
  readonly onChooseServer?: () => void;
  readonly onRefresh?: () => void;
  readonly refreshing?: boolean;
  readonly children?: ReactNode;
}) {
  return (
    <Screen
      onRefresh={onRefresh}
      refreshing={refreshing}
      footer={footer}
      header={
        <NavBar
          title={title}
          subtitle={server === undefined ? undefined : `On ${server}`}
          onTitlePress={onChooseServer}
          actions={actions}
        />
      }
    >
      {state === "unpaired" || state === "unreachable" ? (
        <Empty
          icon="laptop"
          title={state === "unreachable" ? `Can’t reach ${server}` : "No server paired"}
          detail={state === "unreachable" ? "These settings live on the server." : undefined}
        />
      ) : (
        <>
          {state === "offline" ? (
            <View style={styles.banner}>
              <Banner
                icon="wifi-off"
                title={`${server} is offline`}
                detail="You can look, but not change anything yet."
              />
            </View>
          ) : state === "editable" ? null : (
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
          {children}
        </>
      )}
      {picker}
    </Screen>
  );
}

const styles = StyleSheet.create({
  banner: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 10 },
});
