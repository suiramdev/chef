import { useTheme } from "next-themes";

import { AppearanceSettingsView } from "./AppearanceSettingsView";
import { WallpaperSettings } from "./WallpaperSettings";

export function AppearanceSettings() {
  const { theme, setTheme } = useTheme();

  return (
    <AppearanceSettingsView
      theme={theme}
      onThemeChange={setTheme}
      wallpaper={<WallpaperSettings />}
    />
  );
}
