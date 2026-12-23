import { IconMonitor } from "@pixilui/icons/react/monitor";
import { IconMoon } from "@pixilui/icons/react/moon";
import { IconSun } from "@pixilui/icons/react/sun";
import { IconTheming } from "@pixilui/icons/react/theming";
import { useTheme } from "next-themes";

import {
  SettingsPage,
  SettingsRow,
  SettingsSection,
  SettingsCard,
  SettingsChoice,
} from "./SettingsLayout";
import { WallpaperSettings } from "./WallpaperSettings";

const themes = [
  { value: "light", label: "Light", icon: IconSun },
  { value: "dark", label: "Dark", icon: IconMoon },
  { value: "system", label: "System", icon: IconMonitor },
] as const;

export function AppearanceSettings() {
  const { theme, setTheme } = useTheme();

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
              onChoose={setTheme}
            />
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title="Wallpaper">
        <SettingsCard>
          <WallpaperSettings />
        </SettingsCard>
      </SettingsSection>
    </SettingsPage>
  );
}
