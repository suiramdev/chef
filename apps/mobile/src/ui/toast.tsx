import { useEffect, useSyncExternalStore } from "react";
import { AccessibilityInfo, Pressable, StyleSheet, View } from "react-native";
import Animated, { FadeInDown, FadeOutDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { themed } from "../lib/theme";
import { Icon, type IconName } from "./icon";
import { Txt } from "./text";

type Toast = {
  readonly id: number;
  readonly text: string;
  readonly icon: IconName;
  readonly action?: { readonly label: string; readonly onPress: () => void };
};

const shownFor = 4500;
const listeners = new Set<() => void>();
let current: Toast | null = null;
let count = 0;

function publish(next: Toast | null) {
  current = next;

  for (const listener of listeners) listener();
}

export function toast(
  text: string,
  options: { readonly icon?: IconName; readonly action?: Toast["action"] } = {},
): void {
  count += 1;
  publish({ id: count, text, icon: options.icon ?? "check", action: options.action });
  AccessibilityInfo.announceForAccessibility(text);
}

export const toastError = (text: string): void => toast(text, { icon: "warning" });

export function Toaster() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const shown = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
    () => current,
    () => current,
  );

  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => publish(null), shownFor);

    return () => clearTimeout(timer);
  }, [shown]);

  if (!shown) return null;

  return (
    <View pointerEvents="box-none" style={[styles.dock, { bottom: insets.bottom + 66 }]}>
      <Animated.View
        key={shown.id}
        entering={FadeInDown.duration(220)}
        exiting={FadeOutDown.duration(140)}
        style={styles.toast}
      >
        <Icon icon={shown.icon} size={20} tone="primaryForeground" />
        <Txt variant="small" tone="primaryForeground" style={styles.text} numberOfLines={3}>
          {shown.text}
        </Txt>
        {shown.action ? (
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            style={styles.action}
            onPress={() => {
              shown.action?.onPress();
              publish(null);
            }}
          >
            <Txt variant="label" tone="primaryForeground" style={styles.underline}>
              {shown.action.label}
            </Txt>
          </Pressable>
        ) : null}
      </Animated.View>
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    dock: { position: "absolute", left: 16, right: 16 },
    toast: {
      minHeight: 52,
      paddingLeft: 16,
      paddingRight: 8,
      paddingVertical: 8,
      borderRadius: 16,
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      backgroundColor: colors.primary,
    },
    text: { flex: 1, paddingRight: 8 },
    action: { height: 40, paddingHorizontal: 10, justifyContent: "center" },
    underline: { textDecorationLine: "underline" },
  }),
);
