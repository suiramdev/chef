import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Button, Switch } from "../../ui/controls";
import { Banner, Empty } from "../../ui/feedback";
import { Field } from "../../ui/field";
import { Group, Note, Row, SectionHeader } from "../../ui/list";
import { AccessRows } from "../../ui/pairing/steps-view";
import { NavBar, Screen } from "../../ui/screen";
import { Sheet } from "../../ui/sheet";
import { Txt } from "../../ui/text";
import { type ServerStatus, ServerStateView } from "./index-view";

export function UnknownServerView() {
  return (
    <Screen header={<NavBar title="Server" />}>
      <Empty icon="server-off" title="This server isn’t paired with this phone" />
    </Screen>
  );
}

export function ServerView({
  name,
  state,
  enabled,
  problem,
  address,
  network,
  version,
  scopes,
  onRecover,
  onEnabled,
  onName,
  onSettings,
  onPair,
  onRemove,
  sheets,
}: {
  readonly name: string;
  readonly state: ServerStatus;
  readonly enabled: boolean;
  readonly problem?: string | null;
  readonly address: string;
  readonly network: string;
  readonly version?: string;
  readonly scopes?: ReadonlyArray<string>;
  readonly onRecover: () => void;
  readonly onEnabled: (enabled: boolean) => void;
  readonly onName: () => void;
  readonly onSettings: () => void;
  readonly onPair: () => void;
  readonly onRemove: () => void;
  readonly sheets?: ReactNode;
}) {
  const lost = state === "revoked" || state === "unauthorized";

  return (
    <Screen header={<NavBar title={name} detail={<ServerStateView state={state} />} />}>
      {enabled && state !== "connected" && state !== "connecting" ? (
        <View style={styles.banner}>
          <Banner
            icon={lost ? "lock" : state === "incompatible" ? "upgrade" : "server-off"}
            tone={lost ? "bad" : state === "incompatible" ? "warn" : "neutral"}
            title={
              lost
                ? "This phone lost its access"
                : state === "incompatible"
                  ? `Update Chef on ${name}`
                  : "It isn’t answering"
            }
            detail={
              state === "incompatible"
                ? `${problem ?? ""} On a server, run the install script again.`.trim()
                : problem
            }
            action={
              <Button
                label={lost ? "Pair again" : "Try again"}
                size="sm"
                tone="secondary"
                onPress={onRecover}
              />
            }
          />
        </View>
      ) : null}
      <View style={styles.gap} />
      <Group>
        <Row
          title="Use this server"
          detail="Off keeps it paired but disconnected"
          control={<Switch label="Use this server" value={enabled} onChange={onEnabled} />}
        />
        <Row
          title="Name"
          detail="Shown on this phone only"
          value={name}
          trail="forward"
          onPress={onName}
        />
        <Row title="Address" value={address} />
        <Row title="Network" value={network} />
        {version === undefined ? null : <Row title="Chef" value={version} />}
      </Group>
      {scopes ? (
        <>
          <SectionHeader title="Access" />
          <AccessRows scopes={scopes} />
          <Note>To change it, make a new code on the server and scan it here.</Note>
        </>
      ) : null}
      <View style={styles.gap} />
      <Group>
        <Row icon="settings" title={`Settings on ${name}`} trail="forward" onPress={onSettings} />
        <Row icon="qr-code" title="Pair again" trail="forward" onPress={onPair} />
      </Group>
      <View style={styles.gap} />
      <Group>
        <Row title="Remove server" tone="destructive" onPress={onRemove} />
      </Group>
      {sheets}
    </Screen>
  );
}

export function ServerNameSheet({
  open,
  name,
  onName,
  onClose,
  onSave,
}: {
  readonly open: boolean;
  readonly name: string;
  readonly onName: (name: string) => void;
  readonly onClose: () => void;
  readonly onSave: () => void;
}) {
  return (
    <Sheet
      open={open}
      title="Name of this server"
      onClose={onClose}
      footer={<Button label="Save" onPress={onSave} />}
    >
      <View style={styles.form}>
        <Field
          label="Name"
          autoFocus
          value={name}
          onChangeText={onName}
          maxLength={64}
          help="Leave it empty to use the server’s own name."
        />
      </View>
    </Sheet>
  );
}

export function RemoveServerSheet({
  open,
  name,
  onClose,
  onRemove,
}: {
  readonly open: boolean;
  readonly name: string;
  readonly onClose: () => void;
  readonly onRemove: () => void;
}) {
  return (
    <Sheet
      open={open}
      title={`Remove ${name}?`}
      onClose={onClose}
      footer={<Button label="Remove server" tone="destructive" onPress={onRemove} />}
    >
      <Txt tone="mutedForeground" style={styles.words}>
        Its missions leave this phone and keep running there. The phone stays listed on the server
        until you revoke it under Settings, Devices.
      </Txt>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  gap: { height: 14 },
  banner: { paddingHorizontal: 16, paddingTop: 6 },
  form: { paddingHorizontal: 16 },
  words: { paddingHorizontal: 20, paddingBottom: 12 },
});
