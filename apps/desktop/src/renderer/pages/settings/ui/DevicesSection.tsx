import { useState } from "react";

import { useDesktopState } from "../../../shared/api";
import { useMinuteClock } from "../../../shared/lib/relative-time";
import { CommandError } from "../../../shared/ui/command-error";
import type { RemoteAccessAdapter } from "../api/remote-access";
import {
  type Device,
  type RemoteListener,
  thisComputer,
  unreachableMessage,
} from "../model/devices";
import { useListener } from "../model/use-listener";
import { useRemoteAccess } from "../model/use-remote-access";
import { DeviceRow } from "./DeviceRow";
import {
  DeviceList,
  DevicesLoading,
  DevicesSectionView,
  DevicesUnreachable,
  NoDevices,
} from "./DevicesSectionView";
import { NetworkAccess } from "./NetworkAccess";
import { PairDeviceDialog } from "./PairDeviceDialog";

function Unreachable({
  listener,
  here,
  adapter,
  applyListener,
}: {
  listener: RemoteListener;
  here: string;
  adapter: RemoteAccessAdapter;
  applyListener(listener: RemoteListener): void;
}) {
  const { pending, problem, retry } = useListener({ listener, here, adapter, applyListener });

  return (
    <DevicesUnreachable
      here={here}
      message={problem?.message ?? unreachableMessage(listener)}
      pending={pending}
      onRetry={() => void retry()}
    />
  );
}

export function DevicesSection() {
  const { view } = useDesktopState();
  const { load, adapter, applyListener, applyDevices, trackPairing } = useRemoteAccess();
  const [pairing, setPairing] = useState(false);
  const [replacing, setReplacing] = useState<Device | null>(null);
  const [settingsOpen, setSettingsOpen] = useState<boolean | null>(null);
  const now = useMinuteClock();

  if (view.status !== "ready") return null;
  const here = thisComputer(view.snapshot.machine.platform);

  if (load.status !== "ready")
    return (
      <DevicesSectionView here={here}>
        {load.status === "loading" ? <DevicesLoading /> : <CommandError message={load.message} />}
      </DevicesSectionView>
    );

  const { access } = load;
  const { listener } = access;

  const pair = (device: Device | null) => {
    setReplacing(device);
    setPairing(true);
  };

  return (
    <DevicesSectionView
      here={here}
      onPair={() => pair(null)}
      dialog={
        <PairDeviceDialog
          open={pairing}
          onOpenChange={setPairing}
          replacing={replacing}
          here={here}
          listener={listener}
          adapter={adapter}
          applyListener={applyListener}
          applyDevices={applyDevices}
          trackPairing={trackPairing}
        />
      }
    >
      {listener.state === "unreachable" && (
        <Unreachable
          listener={listener}
          here={here}
          adapter={adapter}
          applyListener={applyListener}
        />
      )}
      {access.devices.length === 0 ? (
        <NoDevices />
      ) : (
        <DeviceList>
          {access.devices.map((device) => (
            <DeviceRow
              key={device.id}
              device={device}
              now={now}
              here={here}
              rename={async (name) => applyDevices(await adapter.renameDevice(device.id, name))}
              remove={async () => applyDevices(await adapter.revokeDevice(device.id))}
              onChangeAccess={() => pair(device)}
            />
          ))}
        </DeviceList>
      )}
      <NetworkAccess
        key={`${listener.state}:${listener.host}:${listener.port}:${listener.publicUrl}`}
        access={access}
        here={here}
        adapter={adapter}
        applyListener={applyListener}
        settingsOpen={settingsOpen}
        onSettingsOpenChange={setSettingsOpen}
      />
    </DevicesSectionView>
  );
}
