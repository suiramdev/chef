import type { HarnessId } from "@chef/domain";
import { Effect } from "effect";

import { claudeCodeDriver } from "./claude/ClaudeCodeDriver";
import { EngineUnavailable, type EngineDriver, type EngineKind } from "./Engine";
import { piDriver } from "./pi/PiDriver";

const engines: Readonly<Record<HarnessId, EngineKind | null>> = {
  claude: "claude-code",
  codex: null,
  opencode: null,
  amp: null,
  pi: "pi",
};

const drivers: Readonly<Record<EngineKind, EngineDriver>> = {
  "claude-code": claudeCodeDriver,
  pi: piDriver,
};

export const EngineRegistry = {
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
