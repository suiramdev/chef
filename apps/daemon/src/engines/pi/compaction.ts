import type { CompactionWindow } from "@chef/domain";
import type { CompactionModelOverride } from "@earendil-works/pi-coding-agent";

import type { PiModel } from "./sdk";

export interface PiCompaction {
  readonly window: CompactionWindow;
  readonly background: boolean;
}

export const defaultPiCompaction: PiCompaction = { window: "400k", background: false };

const reservedTokens = 16_384;

const backgroundShare = 0.8;

const caps: Readonly<Record<CompactionWindow, number>> = {
  "200k": 200_000,
  "400k": 400_000,
  "model-max": Number.POSITIVE_INFINITY,
};

export const isVirtualModel = (model: Pick<PiModel, "api">) => model.api === "pi-virtual";

export const compactionWindow = (contextWindow: number, window: CompactionWindow) =>
  Math.min(contextWindow, caps[window]);

export function compactionOverrides(
  models: ReadonlyArray<Pick<PiModel, "provider" | "id" | "api" | "contextWindow">>,
  window: CompactionWindow,
): Record<string, CompactionModelOverride> {
  return Object.fromEntries(
    models.map((model) => {
      const keepsDefault = isVirtualModel(model) || !Number.isSafeInteger(model.contextWindow);
      const excess = keepsDefault
        ? 0
        : model.contextWindow - compactionWindow(model.contextWindow, window);

      return [`${model.provider}/${model.id}`, { reserveTokens: excess + reservedTokens }];
    }),
  );
}

export const exceedsBackgroundThreshold = (
  usedTokens: number,
  contextWindow: number,
  window: CompactionWindow,
) => usedTokens > compactionWindow(contextWindow, window) * backgroundShare;
