import { type Href, router } from "expo-router";
import type { ReactNode } from "react";
import { Platform, RefreshControl, StyleSheet, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { themed, useColors } from "../lib/theme";
import { AboveKeyboard } from "./above-keyboard";
import { IconButton } from "./controls";
import { Txt } from "./text";

export function useTabBarInset(): number {
  const { bottom } = useSafeAreaInsets();

  return Platform.OS === "ios" ? bottom : 0;
}

export function goBack(fallback: Href = "/"): void {
  if (router.canGoBack()) router.back();
  else router.replace(fallback);
}

export function NavBar({
  title = "",
  subtitle,
  detail,
  close = false,
  back = true,
  onBack = () => goBack(),
  actions,
  onTitlePress,
}: {
  readonly title?: string;
  readonly subtitle?: string;
  readonly detail?: ReactNode;
  readonly close?: boolean;
  readonly back?: boolean;
  readonly onBack?: () => void;
  readonly actions?: ReactNode;
  readonly onTitlePress?: () => void;
}) {
  const styles = useStyles();

  return (
    <View style={styles.nav}>
      {back ? (
        <IconButton
          icon={close ? "close" : "back"}
          label={close ? "Close" : "Back"}
          onPress={onBack}
        />
      ) : (
        <View style={styles.gap} />
      )}
      <View style={styles.titles}>
        <Txt
          variant="title"
          accessibilityRole={onTitlePress ? "button" : "header"}
          numberOfLines={1}
          onPress={onTitlePress}
        >
          {title}
        </Txt>
        {subtitle ? (
          <Txt variant="caption" tone="mutedForeground" numberOfLines={1} onPress={onTitlePress}>
            {subtitle}
          </Txt>
        ) : null}
        {detail}
      </View>
      {actions}
    </View>
  );
}

export function LargeTitle({
  title,
  actions,
}: {
  readonly title: string;
  readonly actions?: ReactNode;
}) {
  const styles = useStyles();

  return (
    <View style={styles.large}>
      <Txt variant="display" accessibilityRole="header" style={styles.fill}>
        {title}
      </Txt>
      {actions}
    </View>
  );
}

export function Screen({
  header,
  children,
  footer,
  scroll = true,
  onRefresh,
  refreshing = false,
  tabs = false,
  modal = false,
}: {
  readonly header?: ReactNode;
  readonly children: ReactNode;
  readonly footer?: ReactNode;
  readonly scroll?: boolean;
  readonly onRefresh?: () => void;
  readonly refreshing?: boolean;
  readonly tabs?: boolean;
  readonly modal?: boolean;
}) {
  const styles = useStyles();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const tabBar = useTabBarInset();
  const bottom = tabs ? tabBar + 24 : footer ? 24 : insets.bottom + 24;
  const refresh = onRefresh ? (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={onRefresh}
      tintColor={colors.mutedForeground}
    />
  ) : undefined;

  return (
    <View style={[styles.screen, { paddingTop: modal && Platform.OS === "ios" ? 10 : insets.top }]}>
      {header}
      {scroll ? (
        <KeyboardAwareScrollView
          style={styles.fill}
          contentContainerStyle={{ paddingBottom: bottom }}
          keyboardShouldPersistTaps="handled"
          refreshControl={refresh}
          bottomOffset={24}
        >
          {children}
        </KeyboardAwareScrollView>
      ) : (
        <View style={styles.fill}>{children}</View>
      )}
      {footer ? (
        <AboveKeyboard>
          <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
            {footer}
          </View>
        </AboveKeyboard>
      ) : null}
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    fill: { flex: 1 },
    nav: {
      minHeight: 48,
      paddingHorizontal: 8,
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
    },
    gap: { width: 8 },
    titles: { flex: 1, minWidth: 0 },
    large: {
      minHeight: 56,
      paddingLeft: 16,
      paddingRight: 8,
      flexDirection: "row",
      alignItems: "center",
    },
    footer: {
      paddingHorizontal: 16,
      paddingTop: 10,
      gap: 10,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      backgroundColor: colors.background,
    },
  }),
);
