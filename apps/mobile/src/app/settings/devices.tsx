import { formatCompactRelativeTime } from "@chef/client-runtime/relative-time";
import type { Device } from "@chef/protocol";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import { useNow } from "../../model/clock";
import { environments } from "../../model/environments";
import { useRemote, useSend } from "../../model/remote";
import { type ServerPage, ServerPageScreen } from "../../settings/server-page";
import { Button } from "../../ui/controls";
import { Empty, Loading, Problem } from "../../ui/feedback";
import { Field } from "../../ui/field";
import { Group, Note, Row, SectionHeader } from "../../ui/list";
import { Sheet } from "../../ui/sheet";
import { Txt } from "../../ui/text";
import { toast } from "../../ui/toast";

const scopeNames = {
  read: "Read",
  operate: "Operate",
  git: "Git",
  terminal: "Terminal",
  admin: "Admin",
} as const;

function Devices({ environment, editable }: ServerPage) {
  const now = useNow();
  const remote = useRemote(
    environment.key,
    editable ? { type: "remote-access" } : null,
    "remote-access",
  );

  const { busy, pending, send } = useSend(environment.key);
  const [open, setOpen] = useState<Device | null>(null);
  const [name, setName] = useState("");
  const [revoking, setRevoking] = useState(false);
  const { refresh } = remote;

  useEffect(
    () =>
      environments.onPush(environment.key, (push) => {
        if (push.type === "devices-changed" || push.type === "remote-listener-changed")
          void refresh();
      }),
    [environment.key, refresh],
  );

  if (!editable)
    return (
      <Empty
        icon="lock"
        title="Devices need Admin access"
        detail="Open Settings, Connections in Chef on the computer instead."
      />
    );

  if (remote.error && !remote.value)
    return <Problem message={remote.error} onRetry={() => void refresh()} />;

  if (!remote.value) return <Loading label="Loading devices" />;
  const { devices, listener } = remote.value;
  const close = () => {
    setOpen(null);
    setRevoking(false);
  };

  return (
    <>
      <SectionHeader title="Network" />
      <Group>
        <Row
          icon={listener.state === "listening" ? "wifi" : "wifi-off"}
          title={
            listener.state === "listening"
              ? "Other devices can connect"
              : listener.state === "unreachable"
                ? "Its address can’t be reached"
                : "Other devices can’t connect"
          }
          detail={listener.publicUrl ?? listener.url}
        />
      </Group>
      <Note>
        Change this, or make a code for a new device, in Chef on the computer or with chef-daemon
        pair on a server.
      </Note>
      <SectionHeader title="Paired devices" count={devices.length} />
      <Group>
        {devices.map((device) => (
          <Row
            key={device.id}
            icon={device.clientKind === "mobile" ? "smartphone" : "laptop"}
            title={device.name}
            detail={device.scopes.map((scope) => scopeNames[scope]).join(", ")}
            value={
              device.online
                ? "Online"
                : device.lastSeenAt
                  ? formatCompactRelativeTime(device.lastSeenAt, now)
                  : "Never seen"
            }
            trail="forward"
            onPress={() => {
              setOpen(device);
              setName(device.name);
            }}
          />
        ))}
      </Group>
      <Sheet
        open={open !== null}
        title={revoking ? `Revoke ${open?.name}?` : open?.name}
        onClose={close}
        footer={
          revoking ? (
            <Button
              label="Revoke access"
              tone="destructive"
              busy={pending === "revoke-device"}
              onPress={() =>
                open &&
                void send({ type: "revoke-device", deviceId: open.id }, "devices").then((done) => {
                  if (!done) return;
                  close();
                  void refresh();
                  toast("Access revoked");
                })
              }
            />
          ) : (
            <>
              <Button
                label="Save"
                busy={pending === "rename-device"}
                disabled={busy || !name.trim() || name.trim() === open?.name}
                onPress={() =>
                  open &&
                  void send(
                    { type: "rename-device", deviceId: open.id, name: name.trim() },
                    "devices",
                  ).then((done) => {
                    if (!done) return;
                    close();
                    void refresh();
                  })
                }
              />
              <Button label="Revoke access" tone="destructive" onPress={() => setRevoking(true)} />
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
            <Field label="Name" value={name} onChangeText={setName} maxLength={64} />
          </View>
        )}
      </Sheet>
    </>
  );
}

export default function DevicesScreen() {
  return <ServerPageScreen title="Devices">{(page) => <Devices {...page} />}</ServerPageScreen>;
}

const styles = StyleSheet.create({
  form: { paddingHorizontal: 16 },
  words: { paddingHorizontal: 20, paddingBottom: 8 },
});
