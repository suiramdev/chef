import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { themed } from "../../lib/theme";
import { Icon, type IconName } from "../../ui/icon";
import { Txt } from "../../ui/text";

export function TabBarView({ children }: { readonly children: ReactNode }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 8) }]}>{children}</View>
  );
}

export function TabView({
  label,
  icon,
  active,
  badge = 0,
  onPress,
}: {
  readonly label: string;
  readonly icon: IconName;
  readonly active: boolean;
  readonly badge?: number;
  readonly onPress: () => void;
}) {
  const styles = useStyles();

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={badge > 0 ? `${label}, ${badge} waiting for you` : label}
      style={styles.tab}
      onPress={onPress}
    >
      <View>
        <Icon icon={icon} size={24} tone={active ? "foreground" : "mutedForeground"} />
        {badge > 0 ? (
          <View style={styles.badge}>
            <Txt variant="caption" tone="primaryForeground" style={styles.count}>
              {badge}
            </Txt>
          </View>
        ) : null}
      </View>
      <Txt
        variant="caption"
        tone={active ? "foreground" : "mutedForeground"}
        style={styles.label}
        maxFontSizeMultiplier={1.2}
      >
        {label}
      </Txt>
    </Pressable>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    bar: {
      flexDirection: "row",
      borderTopWidth: 1,
      borderTopColor: colors.border,
      backgroundColor: colors.background,
    },
    tab: { flex: 1, height: 54, alignItems: "center", justifyContent: "center", gap: 3 },
    label: { fontSize: 11, lineHeight: 14 },
    badge: {
      position: "absolute",
      left: 14,
      top: -5,
      minWidth: 18,
      height: 18,
      paddingHorizontal: 5,
      borderRadius: 9,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: colors.primary,
    },
    count: { fontSize: 11, lineHeight: 14 },
  }),
);
