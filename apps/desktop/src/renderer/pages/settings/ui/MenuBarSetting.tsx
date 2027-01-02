import { showsMenuBarItem, type ThreadSettings } from "@chef/domain";
import { useRef, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { MenuBarSettingView } from "./MenuBarSettingView";

export function MenuBarSetting({ settings }: { settings: ThreadSettings }) {
  const [error, setError] = useState<string>();
  const [announcement, setAnnouncement] = useState("");
  const saving = useRef(false);

  async function save(menuBarItem: boolean) {
    if (saving.current) return;
    saving.current = true;
    setError(undefined);

    try {
      await desktop.request({
        type: "set-thread-settings",
        settings: { ...settings, menuBarItem },
      });

      setAnnouncement(
        menuBarItem ? "Chef now shows in the menu bar." : "Chef no longer shows in the menu bar.",
      );
    } catch (cause) {
      setError(userMessage(cause));
    } finally {
      saving.current = false;
    }
  }

  return (
    <MenuBarSettingView
      shown={showsMenuBarItem(settings)}
      error={error}
      announcement={announcement}
      onShownChange={(shown) => void save(shown)}
    />
  );
}
