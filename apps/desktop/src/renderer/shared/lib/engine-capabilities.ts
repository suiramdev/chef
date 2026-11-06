import type { EngineCapabilities } from "@chef/domain";

type CapabilityGroup = keyof EngineCapabilities;

type CapabilityFlag<G extends CapabilityGroup> = {
  [K in keyof EngineCapabilities[G]]: EngineCapabilities[G][K] extends boolean ? K : never;
}[keyof EngineCapabilities[G]] &
  string;

export type EngineCapability = {
  [G in CapabilityGroup]: `${G}.${CapabilityFlag<G>}`;
}[CapabilityGroup];

export interface EngineAccount {
  readonly capabilities?: EngineCapabilities;
}

export function engineSupports(
  account: EngineAccount | undefined,
  capability: EngineCapability,
): boolean {
  if (!account?.capabilities) return true;
  const [group, flag] = capability.split(".");

  return Object.entries(account.capabilities).some(
    ([name, flags]) =>
      name === group &&
      Object.entries(flags).some(([key, value]) => key === flag && value === true),
  );
}
