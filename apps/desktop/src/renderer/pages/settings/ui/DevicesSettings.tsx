import { IconDevices } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDevices";
import { IconQrCode } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconQrCode";
import { Button } from "@chef/ui/components/button";
import { Spinner } from "@chef/ui/components/spinner";
import { useState } from "react";

import { useDesktopState } from "../../../shared/api";
import { useMinuteClock } from "../../../shared/lib/relative-time";
import { thisComputer } from "../model/devices";
import { useRemoteAccess } from "../model/use-remote-access";
import { CommandError } from "./CommandError";
import { DeviceRow } from "./DeviceRow";
import { NetworkAccess } from "./NetworkAccess";
import { PairDeviceDialog } from "./PairDeviceDialog";
import { SettingsPage, SettingsSection, settingsCard } from "./SettingsLayout";

export function DevicesSettings() {
  const { view } = useDesktopState();
  const { load, adapter, applyListener, applyDevices, trackPairing } = useRemoteAccess();
  const [pairing, setPairing] = useState(false);
  const now = useMinuteClock();

  if (view.status !== "ready") return null;
  const machine = view.snapshot.machine;
  const here = thisComputer(machine.platform);

  const description = (
    <>
      Phones and computers that use Chef on{" "}
      <span className="font-medium text-foreground">{machine.name}</span> through its daemon.
    </>
  );

  if (load.status !== "ready")
    return (
      <SettingsPage eyebrow="Preferences" title="Devices" description={description}>
        {load.status === "loading" ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Spinner aria-hidden />
            Loading devices…
          </div>
        ) : (
          <CommandError message={load.message} />
        )}
      </SettingsPage>
    );

  const { access } = load;
  const listening = access.listener.state === "listening";

  return (
    <SettingsPage eyebrow="Preferences" title="Devices" description={description}>
      <SettingsSection
        title="Paired devices"
        description="Each device has its own token and its own access."
        action={
          <Button type="button" disabled={!listening} onClick={() => setPairing(true)}>
            <IconQrCode data-icon="inline-start" aria-hidden="true" />
            Pair a device
          </Button>
        }
      >
        {access.devices.length === 0 ? (
          <div className="flex items-center gap-3 rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">
            <IconDevices aria-hidden="true" className="size-4 shrink-0" />
            {access.listener.state === "off" ? (
              <span>
                No device yet. Turn on{" "}
                <span className="font-medium text-foreground">Listen on the network</span> below,
                then pair your phone with a QR code.
              </span>
            ) : (
              <span>No device yet. Pair your phone with a QR code.</span>
            )}
          </div>
        ) : (
          <>
            <ul aria-label="Paired devices" className={settingsCard}>
              {access.devices.map((device) => (
                <DeviceRow
                  key={device.id}
                  device={device}
                  now={now}
                  here={here}
                  machineName={machine.name}
                  rename={async (name) => applyDevices(await adapter.renameDevice(device.id, name))}
                  revoke={async () => applyDevices(await adapter.revokeDevice(device.id))}
                />
              ))}
            </ul>
            <p className="mt-3 text-xs text-muted-foreground">
              Revoking a device closes its connections at once. Its missions keep running on {here}.
            </p>
          </>
        )}
      </SettingsSection>
      <SettingsSection
        title="Network access"
        description={`How a paired device reaches the daemon. Off, only ${here} can, through the local socket.`}
      >
        <NetworkAccess
          key={`${access.listener.state}:${access.listener.host}:${access.listener.port}:${access.listener.publicUrl}`}
          access={access}
          here={here}
          machineName={machine.name}
          adapter={adapter}
          applyListener={applyListener}
        />
      </SettingsSection>
      <PairDeviceDialog
        open={pairing}
        onOpenChange={setPairing}
        machineName={machine.name}
        here={here}
        listener={access.listener}
        adapter={adapter}
        trackPairing={trackPairing}
      />
    </SettingsPage>
  );
}
