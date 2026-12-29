import { IconMonitor } from "@pixilui/icons/react/monitor";
import { IconMoon } from "@pixilui/icons/react/moon";
import { IconSun } from "@pixilui/icons/react/sun";
import { IconTheming } from "@pixilui/icons/react/theming";
import type { ReactNode } from "react";

import {
  SettingsPage,
  SettingsRow,
  SettingsSection,
  SettingsCard,
  SettingsChoice,
} from "./SettingsLayout";

const themes = [
  { value: "light", label: "Light", icon: IconSun },
  { value: "dark", label: "Dark", icon: IconMoon },
  { value: "system", label: "System", icon: IconMonitor },
] as const;

export function AppearanceSettingsView({
  theme,
  onThemeChange,
  wallpaper,
}: {
  theme: string | undefined;
  onThemeChange(theme: string): void;
  wallpaper: ReactNode;
}) {
  return (
    <SettingsPage
      eyebrow="Preferences"
      title="Appearance"
      description="How Chef looks on this computer."
    >
      <SettingsSection title="Theme">
        <SettingsCard>
          <SettingsRow
            icon={<IconTheming />}
            title="Color theme"
            description="System follows your operating system setting."
          >
            <SettingsChoice
              label="Color theme"
              value={themes.find((item) => item.value === theme)?.value}
              options={themes}
              onChoose={onThemeChange}
            />
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title="Wallpaper">
        <SettingsCard>{wallpaper}</SettingsCard>
      </SettingsSection>
    </SettingsPage>
  );
}
