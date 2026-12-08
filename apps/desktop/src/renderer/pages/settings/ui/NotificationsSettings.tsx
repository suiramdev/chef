import { IconBell } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBell";
import { Switch } from "@chef/ui/components/switch";

import { useNotificationSettings } from "../../../shared/model";
import { SettingsPage, SettingsRow, SettingsSection, settingsCard } from "./SettingsLayout";
import { SoundSettings } from "./SoundSettings";

export function NotificationsSettings() {
  const { enabled, setEnabled } = useNotificationSettings();

  return (
    <SettingsPage
      eyebrow="Preferences"
      title="Notifications"
      description="How Chef gets your attention when a mission needs you."
    >
      <SettingsSection
        title="Notifications"
        description="Get a desktop notification when a mission needs you and you're not watching it."
      >
        <div className={settingsCard}>
          <SettingsRow
            icon={<IconBell />}
            title="Desktop notifications"
            description="Notifies on approvals and finished runs, only when the mission isn't in front of you. Off when you're watching its conversation."
          >
            <Switch
              checked={enabled}
              aria-label="Desktop notifications"
              onCheckedChange={setEnabled}
            />
          </SettingsRow>
        </div>
      </SettingsSection>
      <SettingsSection title="Sounds" description="Short cues for agent activity and updates.">
        <div className={settingsCard}>
          <SoundSettings />
        </div>
      </SettingsSection>
    </SettingsPage>
  );
}
