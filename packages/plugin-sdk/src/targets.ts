import type { OperationName } from "./daemon";

export type TargetStatus = "on" | "missing" | "changed";

export type TargetKind = "function" | "element";

export type Addresses = Readonly<Record<string, string>>;

export const operationNames = [
  "mission.start",
  "mission.archive",
  "message.send",
  "changes.commit",
  "pull-request.open",
] as const satisfies ReadonlyArray<OperationName>;

export function splitTarget(target: string): {
  readonly address: string;
  readonly fingerprint: string | undefined;
} {
  const [address = target, fingerprint] = target.split("@");

  return { address, fingerprint };
}

export const targetKind = (address: string): TargetKind =>
  address.includes("/", address.indexOf("#")) ? "element" : "function";

export function targetStatus(
  target: string,
  addresses: Addresses,
  kind?: TargetKind,
): TargetStatus {
  const { address, fingerprint } = splitTarget(target);
  const current = Object.hasOwn(addresses, address) ? addresses[address] : undefined;

  if (current === undefined || (kind !== undefined && kind !== targetKind(address)))
    return "missing";

  const ambiguous = /~\d+$/.test(address) || Object.hasOwn(addresses, `${address}~2`);

  return (fingerprint === undefined ? ambiguous : fingerprint !== current) ? "changed" : "on";
}
