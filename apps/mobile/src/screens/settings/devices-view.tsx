import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Button } from "../../ui/controls";
import { Empty } from "../../ui/feedback";
import { Field } from "../../ui/field";
import { Group, Note, Row, SectionHeader } from "../../ui/list";
import { Sheet } from "../../ui/sheet";
import { Txt } from "../../ui/text";

export function DevicesLocked() {
  return (
    <Empty
      icon="lock"
      title="Devices need Admin access"
      detail="Open Settings, Connections in Chef on the computer instead."
    />
  );
}

export function DevicesView({
  network,
  address,
  count,
  children,
  sheet,
}: {
  readonly network: "listening" | "unreachable" | "off";
  readonly address?: string | null;
  readonly count: number;
  readonly children: ReactNode;
  readonly sheet?: ReactNode;
}) {
  return (
    <>
      <SectionHeader title="Network" />
      <Group>
        <Row
          icon={network === "listening" ? "wifi" : "wifi-off"}
          title={
            network === "listening"
              ? "Other devices can connect"
              : network === "unreachable"
                ? "Its address can’t be reached"
                : "Other devices can’t connect"
          }
          detail={address}
        />
      </Group>
      <Note>
        Change this, or make a code for a new device, in Chef on the computer or with chef-daemon
        pair on a server.
      </Note>
      <SectionHeader title="Paired devices" count={count} />
      <Group>{children}</Group>
      {sheet}
    </>
  );
}

export function DeviceRowView({
  name,
  phone,
  scopes,
  seen,
  onPress,
}: {
  readonly name: string;
  readonly phone: boolean;
  readonly scopes: string;
  readonly seen: string;
  readonly onPress: () => void;
}) {
  return (
    <Row
      icon={phone ? "smartphone" : "laptop"}
      title={name}
      detail={scopes}
      value={seen}
      trail="forward"
      onPress={onPress}
    />
  );
}

export function DeviceSheetView({
  open,
  device,
  name,
  revoking,
  revokePending = false,
  savePending = false,
  busy = false,
  onName,
  onSave,
  onAskRevoke,
  onRevoke,
  onClose,
}: {
  readonly open: boolean;
  readonly device?: string;
  readonly name: string;
  readonly revoking: boolean;
  readonly revokePending?: boolean;
  readonly savePending?: boolean;
  readonly busy?: boolean;
  readonly onName: (name: string) => void;
  readonly onSave: () => void;
  readonly onAskRevoke: () => void;
  readonly onRevoke: () => void;
  readonly onClose: () => void;
}) {
  return (
    <Sheet
      open={open}
      title={revoking ? `Revoke ${device}?` : device}
      onClose={onClose}
      footer={
        revoking ? (
          <Button
            label="Revoke access"
            tone="destructive"
            busy={revokePending}
            onPress={onRevoke}
          />
        ) : (
          <>
            <Button
              label="Save"
              busy={savePending}
              disabled={busy || !name.trim() || name.trim() === device}
              onPress={onSave}
            />
            <Button label="Revoke access" tone="destructive" onPress={onAskRevoke} />
          </>
        )
      }
    >
      {revoking ? (
        <Txt tone="mutedForeground" style={styles.words}>
          It disconnects at once and has to be paired again. If it’s this phone, you lose access
          here too.
        </Txt>
      ) : (
        <View style={styles.form}>
          <Field label="Name" value={name} onChangeText={onName} maxLength={64} />
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  form: { paddingHorizontal: 16 },
  words: { paddingHorizontal: 20, paddingBottom: 8 },
});
