import { IconColorPalette } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconColorPalette";
import { IconImac } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconImac";
import { IconMoon } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconMoon";
import { IconSun } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSun";
import { Toggle } from "@chef/ui/components/toggle";
import { useTheme } from "next-themes";

import { SettingsPage, SettingsRow, SettingsSection, settingsCard } from "./SettingsLayout";
import { WallpaperSettings } from "./WallpaperSettings";

const themes = [
  { value: "light", label: "Light", icon: IconSun },
  { value: "dark", label: "Dark", icon: IconMoon },
  { value: "system", label: "System", icon: IconImac },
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
        <div className={settingsCard}>
          <SettingsRow
            icon={<IconColorPalette />}
            title="Color theme"
            description="System follows your operating system setting."
          >
            <div
              role="group"
              aria-label="Color theme"
              className="flex shrink-0 gap-0.5 rounded-lg border bg-background p-0.5"
            >
              {themes.map(({ value, label, icon: Icon }) => (
                <Toggle
                  key={value}
                  size="sm"
                  pressed={theme === value}
                  onPressedChange={() => setTheme(value)}
                >
                  <Icon aria-hidden="true" />
                  {label}
                </Toggle>
              ))}
            </div>
          </SettingsRow>
        </div>
      </SettingsSection>
      <SettingsSection title="Wallpaper">
        <div className={settingsCard}>
          <WallpaperSettings />
        </div>
      </SettingsSection>
    </SettingsPage>
  );
}
