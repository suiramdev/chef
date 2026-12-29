import { accessSummary, type Device, deviceKind, deviceStatus } from "../model/devices";
import { DeviceRowView } from "./DeviceRowView";

export function DeviceRow({
  device,
  now,
  ...actions
}: {
  device: Device;
  now: number;
  here: string;
  rename(name: string): Promise<void>;
  remove(): Promise<void>;
  onChangeAccess(): void;
}) {
  const status = deviceStatus(device, now);

  return (
    <DeviceRowView
      name={device.name}
      kind={deviceKind(device)}
      online={status.online}
      status={status.text}
      access={accessSummary(device.scopes)}
      {...actions}
    />
  );
}
