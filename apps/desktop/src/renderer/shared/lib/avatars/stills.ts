import type { AgentAvatarId } from "@chef/domain";

import { drawFace } from "./face";
import { openFelt } from "./felt";
import { posing } from "./figure";
import { layoutOf } from "./layout";

const sheets = {
  small: { cell: 96, size: 20 },
  large: { cell: 216, size: 72 },
} as const;

const sharpness = 2;
const mostKept = 256;
const kept = new Map<string, string>();

export function stillOf(avatar: AgentAvatarId, sheet: keyof typeof sheets): string | null {
  const key = `${sheet} ${avatar}`;
  const seen = kept.get(key);

  if (seen) return seen;
  const felt = openFelt();
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");

  if (!felt || felt.lost || !context) return null;
  const { cell, size } = sheets[sheet];
  const span = cell * sharpness;
  const moment = posing(avatar);
  const layout = layoutOf(moment);

  canvas.width = cell;
  canvas.height = cell;
  felt.clear(span);
  felt.draw(moment, layout, size, { left: 0, bottom: felt.canvas.height - span, span, room: 1 });
  context.imageSmoothingQuality = "high";
  context.drawImage(felt.canvas, 0, 0, span, span, 0, 0, cell, cell);
  context.scale(cell / 100, cell / 100);
  drawFace(context, moment, layout, size);
  const still = canvas.toDataURL("image/webp", 0.9);

  kept.set(key, still);
  const [oldest] = kept.keys();

  if (kept.size > mostKept && oldest) kept.delete(oldest);

  return still;
}
