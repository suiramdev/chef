import { Switch } from "@chef/ui/components/switch";
import { IconContextMenu } from "@pixilui/icons/react/context-menu";

import { SettingsCard, SettingsRow, SettingsSection } from "./SettingsLayout";

export function MenuBarSettingView({
  shown,
  error,
  announcement,
  onShownChange,
}: {
  shown: boolean;
  error: string | undefined;
  announcement: string;
  onShownChange(shown: boolean): void;
}) {
  return (
    <SettingsSection
      title="Menu bar"
      description="Chef keeps working in the background after you close its window."
    >
      <SettingsCard>
        <SettingsRow
          icon={<IconContextMenu />}
          title="Show Chef in the menu bar"
          description="See what is running, open Chef, and restart or quit its background service."
        >
          <Switch
            aria-label="Show Chef in the menu bar"
            checked={shown}
            onCheckedChange={onShownChange}
          />
        </SettingsRow>
      </SettingsCard>
      {error && (
        <p role="alert" className="text-body text-destructive">
          {error}
        </p>
      )}
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </SettingsSection>
  );
}
