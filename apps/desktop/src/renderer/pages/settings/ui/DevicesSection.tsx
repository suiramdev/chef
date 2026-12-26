import { Alert, AlertAction, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { Spinner } from "@chef/ui/components/spinner";
import { IconQrCode } from "@pixilui/icons/react/qr-code";
import { IconSmartphone } from "@pixilui/icons/react/smartphone";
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
import { NetworkAccess } from "./NetworkAccess";
import { PairDeviceDialog } from "./PairDeviceDialog";
import { SettingsCard, SettingsSection } from "./SettingsLayout";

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
    <Alert variant="warning" data-testid="network-down">
      <AlertTitle>Devices can't reach {here}</AlertTitle>
      <AlertDescription>{problem?.message ?? unreachableMessage(listener)}</AlertDescription>
      <AlertAction>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={pending}
          onClick={() => void retry()}
        >
          {pending && <Spinner data-icon="inline-start" aria-hidden />}
          Try again
        </Button>
      </AlertAction>
    </Alert>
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
  const description = `Phones and computers that can use Chef on ${here}.`;

  if (load.status !== "ready")
    return (
      <SettingsSection title="Devices" description={description}>
        {load.status === "loading" ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Spinner aria-hidden />
            Loading devices…
          </div>
        ) : (
          <CommandError message={load.message} />
        )}
      </SettingsSection>
    );

  const { access } = load;
  const { listener } = access;

  const pair = (device: Device | null) => {
    setReplacing(device);
    setPairing(true);
  };

  return (
    <SettingsSection
      title="Devices"
      description={description}
      action={
        <Button type="button" variant="outline" onClick={() => pair(null)}>
          <IconQrCode data-icon="inline-start" aria-hidden="true" />
          Pair a device
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        {listener.state === "unreachable" && (
          <Unreachable
            listener={listener}
            here={here}
            adapter={adapter}
            applyListener={applyListener}
          />
        )}
        {access.devices.length === 0 ? (
          <div className="rounded-lg border border-dashed">
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <IconSmartphone aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle>No devices yet</EmptyTitle>
                <EmptyDescription>
                  Pair your phone to follow and direct missions from it.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </div>
        ) : (
          <SettingsCard render={<ul aria-label="Paired devices" />}>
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
          </SettingsCard>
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
      </div>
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
    </SettingsSection>
  );
}
