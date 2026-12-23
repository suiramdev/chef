import { Switch } from "@chef/ui/components/switch";
import { IconNotify } from "@pixilui/icons/react/notify";

import { useNotificationSettings } from "../../../shared/model";
import { SettingsPage, SettingsRow, SettingsSection, SettingsCard } from "./SettingsLayout";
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
        <SettingsCard>
          <SettingsRow
            icon={<IconNotify />}
            title="Desktop notifications"
            description="Notifies on approvals and finished runs, only when the mission isn't in front of you. Off when you're watching its conversation."
          >
            <Switch
              checked={enabled}
              aria-label="Desktop notifications"
              onCheckedChange={setEnabled}
            />
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title="Sounds" description="Short cues for agent activity and updates.">
        <SettingsCard>
          <SoundSettings />
        </SettingsCard>
      </SettingsSection>
    </SettingsPage>
  );
}
