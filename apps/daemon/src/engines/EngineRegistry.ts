import type { HarnessId } from "@chef/domain";
import { Effect } from "effect";

import { EngineUnavailable, type EngineDriver, type EngineKind } from "./Engine";
import { piDriver } from "./pi/PiDriver";

const engines: Readonly<Record<HarnessId, EngineKind>> = {
  pi: "pi",
};

const drivers: Readonly<Record<EngineKind, EngineDriver>> = {
  pi: piDriver,
};

const driverOf = (harnessId: HarnessId): EngineDriver | null =>
  // SAFETY: only own keys; an inherited key like `constructor` must not resolve to a driver.
  Object.hasOwn(engines, harnessId) ? drivers[engines[harnessId]] : null;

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
