import { useNotificationSettings } from "../../../shared/model";
import { NotificationsSettingsView } from "./NotificationsSettingsView";
import { SoundSettings } from "./SoundSettings";

export function NotificationsSettings() {
  const { enabled, setEnabled } = useNotificationSettings();

  return (
    <NotificationsSettingsView
      enabled={enabled}
      onEnabledChange={setEnabled}
      sounds={<SoundSettings />}
    />
  );
}
