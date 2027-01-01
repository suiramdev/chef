import type { HarnessId } from "@chef/domain";
import { Effect } from "effect";

import { adapterDriver } from "./adapter/driver";
import { EngineUnavailable, type EngineDriver, type EngineKind } from "./engine";

const drivers: Readonly<Record<EngineKind, EngineDriver>> = { chef: adapterDriver };

const driverOf = (harnessId: HarnessId): EngineDriver | null =>
  Object.hasOwn(drivers, harnessId) ? drivers[harnessId] : null;

export const EngineRegistry = {
  driver: (kind: EngineKind): EngineDriver => drivers[kind],
  get: (harnessId: HarnessId): Effect.Effect<EngineDriver, EngineUnavailable> => {
    const driver = driverOf(harnessId);

    return driver
      ? Effect.succeed(driver)
      : Effect.fail(
          new EngineUnavailable({
            message: `This Chef build has no conversation adapter for ${harnessId}.`,
          }),
        );
  },

  find: driverOf,

  displayName: (harnessId: HarnessId): string => driverOf(harnessId)?.displayName ?? harnessId,
};
