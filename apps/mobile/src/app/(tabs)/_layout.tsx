import { type BottomTabBarProps, Tabs } from "expo-router/js-tabs";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { themed } from "../../lib/theme";
import { attentionCount } from "../../model/mission-list";
import { useEnvironments } from "../../model/use-environments";
import { Icon, type IconName } from "../../ui/icon";
import { Txt } from "../../ui/text";

const tabIcons = {
  index: "chat",
  contributions: "pull-request",
  agents: "chef-hat",
  more: "more",
} as const satisfies Record<string, IconName>;

const labels: Readonly<Record<string, string>> = {
  index: "Missions",
  contributions: "Contributions",
  agents: "Agents",
  more: "More",
};

const iconOf = (name: string): IconName =>
  Object.entries(tabIcons).find(([tab]) => tab === name)?.[1] ?? "more";

function TabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const waiting = attentionCount(useEnvironments());

  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
      {state.routes.map((route, index) => {
        const active = index === state.index;
        const label = labels[route.name] ?? route.name;
        const badge = route.name === "index" ? waiting : 0;

        return (
          <Pressable
            key={route.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={badge > 0 ? `${label}, ${badge} waiting for you` : label}
            style={styles.tab}
            onPress={() => {
              const event = emitter.emit({
                type: "tabPress",
                target: route.key,
                canPreventDefault: true,
              });

              if (!active && !event.defaultPrevented) navigateToTab(route.key);
            }}
          >
            <View>
              <Icon
                icon={iconOf(route.name)}
                size={24}
                tone={active ? "foreground" : "mutedForeground"}
              />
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
      })}
    </View>
  );
}

export default function TabsLayout() {
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <TabBar {...props} />}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="contributions" />
      <Tabs.Screen name="agents" />
      <Tabs.Screen name="more" />
    </Tabs>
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
