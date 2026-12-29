import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { SwitchRow } from "../../settings/parts";
import { Button } from "../../ui/controls";
import { Banner } from "../../ui/feedback";
import { Group, Note, SectionHeader } from "../../ui/list";
import { NavBar, Screen } from "../../ui/screen";

export function NotificationsView({
  access,
  approvals,
  finished,
  pullRequests,
  sounds,
  onAccess,
  onApprovals,
  onFinished,
  onPullRequests,
  onSounds,
  servers,
}: {
  readonly access: "granted" | "denied" | "undetermined" | "unsupported" | null;
  readonly approvals: boolean;
  readonly finished: boolean;
  readonly pullRequests: boolean;
  readonly sounds: boolean;
  readonly onAccess: () => void;
  readonly onApprovals: (on: boolean) => void;
  readonly onFinished: (on: boolean) => void;
  readonly onPullRequests: (on: boolean) => void;
  readonly onSounds: (on: boolean) => void;
  readonly servers?: ReactNode;
}) {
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
                onPress={onAccess}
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
          value={approvals}
          onChange={onApprovals}
        />
        <SwitchRow title="A mission finishes" value={finished} onChange={onFinished} />
        <SwitchRow
          title="A pull request changes"
          detail="A check fails, a reviewer comments or it conflicts"
          value={pullRequests}
          onChange={onPullRequests}
        />
        <SwitchRow title="Sound" value={sounds} onChange={onSounds} />
      </Group>
      <Note>
        Chef connects straight to your servers, with nothing in between. Notifications arrive while
        the app is open or was used a moment ago, not once the phone has put it to sleep.
      </Note>
      {servers ? (
        <>
          <SectionHeader title="From" />
          <Group>{servers}</Group>
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({ banner: { paddingHorizontal: 16, paddingTop: 4 } });
