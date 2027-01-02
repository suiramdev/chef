import { useDesktopState } from "../../../shared/api";
import { SettingsPage } from "./SettingsLayout";
import { ThreadSettings } from "./ThreadSettings";

export function BehaviorSettings() {
  const { view } = useDesktopState();

  if (view.status !== "ready") return null;

  return (
    <SettingsPage
      eyebrow="Agents"
      title="Behavior"
      description="What agents may do on their own, and how they answer."
    >
      <ThreadSettings
        settings={view.snapshot.threadSettings}
        keepAwakeUnavailable={view.snapshot.keepAwakeUnavailable}
      />
    </SettingsPage>
  );
}
