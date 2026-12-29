import { Pressable, StyleSheet, View } from "react-native";
import Animated, { FadeInDown, FadeOutDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { themed } from "../lib/theme";
import { Icon, type IconName } from "./icon";
import { Txt } from "./text";

export function ToastView({
  toastKey,
  text,
  icon,
  actionLabel,
  onAction,
}: {
  readonly toastKey?: number;
  readonly text: string;
  readonly icon: IconName;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();

  return (
    <View pointerEvents="box-none" style={[styles.dock, { bottom: insets.bottom + 66 }]}>
      <Animated.View
        key={toastKey}
        entering={FadeInDown.duration(220)}
        exiting={FadeOutDown.duration(140)}
        style={styles.toast}
      >
        <Icon icon={icon} size={20} tone="primaryForeground" />
        <Txt variant="small" tone="primaryForeground" style={styles.text} numberOfLines={3}>
          {text}
        </Txt>
        {actionLabel === undefined ? null : (
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            style={styles.action}
            onPress={onAction}
          >
            <Txt variant="label" tone="primaryForeground" style={styles.underline}>
              {actionLabel}
            </Txt>
          </Pressable>
        )}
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
