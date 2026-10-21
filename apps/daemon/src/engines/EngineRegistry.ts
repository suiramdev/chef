import type { HarnessId } from "@chef/domain";
import { Effect } from "effect";

import { ompDriver, opencodeAcpDriver } from "./acp/AcpDriver";
import { claudeCodeDriver } from "./claude/ClaudeCodeDriver";
import { EngineUnavailable, type EngineDriver, type EngineKind } from "./Engine";

const engines: Readonly<Record<HarnessId, EngineKind | null>> = {
  claude: "claude-code",
  codex: null,
  opencode: null,
  amp: null,
};

const drivers: Readonly<Record<EngineKind, EngineDriver>> = {
  "claude-code": claudeCodeDriver,
  omp: ompDriver,
  "opencode-acp": opencodeAcpDriver,
};

export const EngineRegistry = {
  driver: (kind: EngineKind): EngineDriver => drivers[kind],
  get: (harnessId: HarnessId): Effect.Effect<EngineDriver, EngineUnavailable> => {
    // SAFETY: only own keys; an inherited key like `constructor` must not resolve to a driver.
    const kind = Object.hasOwn(engines, harnessId) ? engines[harnessId] : null;

    return kind
      ? Effect.succeed(drivers[kind])
      : Effect.fail(
          new EngineUnavailable({
            message: `This Chef build has no conversation adapter for ${harnessId}.`,
          }),
        );
  },
};
