import { type BottomTabBarProps, Tabs } from "expo-router/js-tabs";

import { attentionCount } from "../../model/mission-list";
import { useEnvironments } from "../../model/use-environments";
import { TabBarView, TabView } from "../../screens/tabs/tab-bar-view";
import type { IconName } from "../../ui/icon";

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
  const waiting = attentionCount(useEnvironments());

  return (
    <TabBarView>
      {state.routes.map((route, index) => {
        const active = index === state.index;

        return (
          <TabView
            key={route.key}
            label={labels[route.name] ?? route.name}
            icon={iconOf(route.name)}
            active={active}
            badge={route.name === "index" ? waiting : 0}
            onPress={() => {
              const event = emitter.emit({
                type: "tabPress",
                target: route.key,
                canPreventDefault: true,
              });

              if (!active && !event.defaultPrevented) navigateToTab(route.key);
            }}
          />
        );
      })}
    </TabBarView>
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
