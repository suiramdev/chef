import type { EffortLevel } from "@chef/domain";
import { Data } from "effect";

import type { EngineDriver } from "./Engine";

export type EngineOption = "effort" | "model";

export class EngineOptionUnsupported extends Data.TaggedError("EngineOptionUnsupported")<{
  readonly option: EngineOption;
  readonly message: string;
}> {}

export interface RequestedEngineOptions {
  readonly effort: EffortLevel | null;
}

export function unsupportedEngineOption(
  driver: Pick<EngineDriver, "displayName" | "capabilities">,
  options: RequestedEngineOptions,
): EngineOptionUnsupported | null {
  return options.effort !== null && !driver.capabilities.options.effort
    ? new EngineOptionUnsupported({
        option: "effort",
        message: `${driver.displayName} doesn't support effort levels. Use the default effort.`,
      })
    : null;
}
