import { useEffect, useState } from "react";
import { AppState, Linking } from "react-native";

import {
  askNotificationAccess,
  type NotificationAccess,
  notificationAccess,
} from "../../model/notifications";
import { setPreferences, usePreferences } from "../../model/preferences";
import { useEnvironments } from "../../model/use-environments";
import { NotificationsView } from "../../screens/settings/notifications-view";
import { SwitchRow } from "../../settings/parts";

export default function NotificationsScreen() {
  const settings = usePreferences();
  const all = useEnvironments();
  const [access, setAccess] = useState<NotificationAccess | null>(null);

  useEffect(() => {
    const read = () => void notificationAccess().then(setAccess);
    read();
    const subscription = AppState.addEventListener("change", read);

    return () => subscription.remove();
  }, []);

  return (
    <NotificationsView
      access={access}
      approvals={settings.notifyApprovals}
      finished={settings.notifyFinished}
      pullRequests={settings.notifyPullRequests}
      sounds={settings.sounds}
      onAccess={() =>
        void (access === "denied"
          ? Linking.openSettings()
          : askNotificationAccess().then(setAccess))
      }
      onApprovals={(notifyApprovals) => setPreferences({ notifyApprovals })}
      onFinished={(notifyFinished) => setPreferences({ notifyFinished })}
      onPullRequests={(notifyPullRequests) => setPreferences({ notifyPullRequests })}
      onSounds={(sounds) => setPreferences({ sounds })}
      servers={
        all.length > 1
          ? all.map(({ key, label }) => (
              <SwitchRow
                key={key}
                title={label}
                value={!settings.mutedServers.includes(key)}
                onChange={(on) =>
                  setPreferences({
                    mutedServers: on
                      ? settings.mutedServers.filter((muted) => muted !== key)
                      : [...settings.mutedServers, key],
                  })
                }
              />
            ))
          : null
      }
    />
  );
}
