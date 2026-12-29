import { formatCompactRelativeTime } from "@chef/client-runtime/relative-time";
import type { Device } from "@chef/protocol";
import { useEffect, useState } from "react";

import { useNow } from "../../model/clock";
import { environments } from "../../model/environments";
import { useRemote, useSend } from "../../model/remote";
import {
  DeviceRowView,
  DeviceSheetView,
  DevicesLocked,
  DevicesView,
} from "../../screens/settings/devices-view";
import { type ServerPage, ServerPageScreen } from "../../settings/server-page";
import { Loading, Problem } from "../../ui/feedback";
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

  if (!editable) return <DevicesLocked />;

  if (remote.error && !remote.value)
    return <Problem message={remote.error} onRetry={() => void refresh()} />;

  if (!remote.value) return <Loading label="Loading devices" />;
  const { devices, listener } = remote.value;
  const close = () => {
    setOpen(null);
    setRevoking(false);
  };

  return (
    <DevicesView
      network={listener.state}
      address={listener.publicUrl ?? listener.url}
      count={devices.length}
      sheet={
        <DeviceSheetView
          open={open !== null}
          device={open?.name}
          name={name}
          revoking={revoking}
          revokePending={pending === "revoke-device"}
          savePending={pending === "rename-device"}
          busy={busy}
          onName={setName}
          onClose={close}
          onAskRevoke={() => setRevoking(true)}
          onRevoke={() =>
            open &&
            void send({ type: "revoke-device", deviceId: open.id }, "devices").then((done) => {
              if (!done) return;
              close();
              void refresh();
              toast("Access revoked");
            })
          }
          onSave={() =>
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
      }
    >
      {devices.map((device) => (
        <DeviceRowView
          key={device.id}
          phone={device.clientKind === "mobile"}
          name={device.name}
          scopes={device.scopes.map((scope) => scopeNames[scope]).join(", ")}
          seen={
            device.online
              ? "Online"
              : device.lastSeenAt
                ? formatCompactRelativeTime(device.lastSeenAt, now)
                : "Never seen"
          }
          onPress={() => {
            setOpen(device);
            setName(device.name);
          }}
        />
      ))}
    </DevicesView>
  );
}

export default function DevicesScreen() {
  return <ServerPageScreen title="Devices">{(page) => <Devices {...page} />}</ServerPageScreen>;
}
