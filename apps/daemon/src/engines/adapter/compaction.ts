import type { CompactionWindow } from "@chef/domain";

export const compactionLimits: Readonly<Record<CompactionWindow, number | null>> = {
  "200k": 200_000,
  "400k": 400_000,
  "model-max": null,
};
