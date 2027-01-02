import { useNotificationSettings } from "../../../shared/model";
import { CapsLightSetting } from "./CapsLightSetting";
import { NotificationsSettingsView } from "./NotificationsSettingsView";
import { SoundSettings } from "./SoundSettings";

export function NotificationsSettings() {
  const { enabled, setEnabled } = useNotificationSettings();

  return (
    <NotificationsSettingsView
      enabled={enabled}
      onEnabledChange={setEnabled}
      capsLight={<CapsLightSetting />}
      sounds={<SoundSettings />}
    />
  );
}
