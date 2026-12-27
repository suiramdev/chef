import { NativeTabs } from "expo-router/native-tabs";

import { fonts, useTheme } from "../../lib/theme";
import { attentionCount } from "../../model/mission-list";
import { useEnvironments } from "../../model/use-environments";

const tabs = [
  { name: "index", label: "Missions", icon: require("../../../assets/tabs/chat.png") },
  {
    name: "contributions",
    label: "Contributions",
    icon: require("../../../assets/tabs/pull-request.png"),
  },
  { name: "agents", label: "Agents", icon: require("../../../assets/tabs/chef-hat.png") },
  { name: "more", label: "More", icon: require("../../../assets/tabs/more.png") },
] as const;

export default function TabsLayout() {
  const { dark, colors } = useTheme();
  const waiting = attentionCount(useEnvironments());

  return (
    <NativeTabs
      tintColor={colors.foreground}
      labelStyle={{ fontFamily: fonts.medium }}
      unstable_nativeProps={{ colorScheme: dark ? "dark" : "light" }}
    >
      {tabs.map(({ name, label, icon }) => {
        const badge = name === "index" ? waiting : 0;

        return (
          <NativeTabs.Trigger
            key={name}
            name={name}
            disableAutomaticContentInsets
            accessibilityLabel={badge > 0 ? `${label}, ${badge} waiting for you` : label}
          >
            <NativeTabs.Trigger.Icon src={icon} renderingMode="template" />
            <NativeTabs.Trigger.Label>{label}</NativeTabs.Trigger.Label>
            {badge > 0 ? (
              <NativeTabs.Trigger.Badge>{String(badge)}</NativeTabs.Trigger.Badge>
            ) : null}
          </NativeTabs.Trigger>
        );
      })}
    </NativeTabs>
  );
}
