import { useEffect, useState } from "react";
import { AppState, Linking, StyleSheet, View } from "react-native";

import {
  askNotificationAccess,
  type NotificationAccess,
  notificationAccess,
} from "../../model/notifications";
import { setPreferences, usePreferences } from "../../model/preferences";
import { useEnvironments } from "../../model/use-environments";
import { SwitchRow } from "../../settings/parts";
import { Button } from "../../ui/controls";
import { Banner } from "../../ui/feedback";
import { Group, Note, SectionHeader } from "../../ui/list";
import { NavBar, Screen } from "../../ui/screen";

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
    <Screen header={<NavBar title="Notifications" />}>
      {access === "denied" || access === "undetermined" ? (
        <View style={styles.banner}>
          <Banner
            tone="warn"
            icon="notify"
            title="Notifications are off for Chef"
            detail={access === "denied" ? "Turn them on in the phone’s settings." : undefined}
            action={
              <Button
                label={access === "denied" ? "Settings" : "Allow"}
                size="sm"
                onPress={() =>
                  void (access === "denied"
                    ? Linking.openSettings()
                    : askNotificationAccess().then(setAccess))
                }
              />
            }
          />
        </View>
      ) : null}
      <SectionHeader title="Tell me when" />
      <Group>
        <SwitchRow
          title="An agent needs you"
          detail="Approvals and questions"
          value={settings.notifyApprovals}
          onChange={(notifyApprovals) => setPreferences({ notifyApprovals })}
        />
        <SwitchRow
          title="A mission finishes"
          value={settings.notifyFinished}
          onChange={(notifyFinished) => setPreferences({ notifyFinished })}
        />
        <SwitchRow
          title="A pull request changes"
          detail="A check fails, a reviewer comments or it conflicts"
          value={settings.notifyPullRequests}
          onChange={(notifyPullRequests) => setPreferences({ notifyPullRequests })}
        />
        <SwitchRow
          title="Sound"
          value={settings.sounds}
          onChange={(sounds) => setPreferences({ sounds })}
        />
      </Group>
      <Note>
        Chef connects straight to your servers, with nothing in between. Notifications arrive while
        the app is open or was used a moment ago, not once the phone has put it to sleep.
      </Note>
      {all.length > 1 ? (
        <>
          <SectionHeader title="From" />
          <Group>
            {all.map(({ key, label }) => (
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
            ))}
          </Group>
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({ banner: { paddingHorizontal: 16, paddingTop: 4 } });
