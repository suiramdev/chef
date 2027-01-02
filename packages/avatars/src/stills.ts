import type { AgentAvatarId } from "@chef/domain";

import { posing } from "./figure";
import { drawToque } from "./toque";

const sheets = {
  small: { cell: 96, size: 20 },
  large: { cell: 216, size: 72 },
} as const;

const mostKept = 256;
const kept = new Map<string, string>();

export function stillOf(avatar: AgentAvatarId, sheet: keyof typeof sheets): string | null {
  const key = `${sheet} ${avatar}`;
  const seen = kept.get(key);

  if (seen) return seen;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");

  if (!context) return null;
  const { cell, size } = sheets[sheet];

  canvas.width = cell;
  canvas.height = cell;
  context.scale(cell / 100, cell / 100);
  drawToque(context, posing(avatar), size);
  const still = canvas.toDataURL("image/webp", 0.92);

  kept.set(key, still);
  const [oldest] = kept.keys();

  if (kept.size > mostKept && oldest) kept.delete(oldest);

  return still;
}
