import { type Accessory, accessories, type Fit } from "./accessories";
import { lookOf } from "./cast";
import { detail, drawFace, drawSign } from "./face";
import type { Moment } from "./figure";
import type { Pose, Puffs } from "./moves";
import { cellFor, glow, hatPaint, threshold } from "./pixels";
import { inkOn, type Tone, toneOf } from "./tone";

type Pen = CanvasRenderingContext2D;

const ground = 94;
const orbitPerSecond = 1.4;
const inset = { x: 4, y: 6, scale: 0.92 } as const;

export function outlineOf(puffs: Puffs = [0, 0, 0]): string {
  const [l, m, r] = [puffs[0] * 9, puffs[1] * 9, puffs[2] * 9];

  return [
    `M29 77L28 61`,
    `C${6 - l} ${62 + l * 0.4} ${3 - l} ${33 - l * 0.4} 25 30`,
    `C27 ${24 - m * 0.3} 31 ${21 - m * 0.3} 34 ${21 - m * 0.2}`,
    `C${39 - m * 0.3} ${8 - m} ${61 + m * 0.3} ${8 - m} 66 ${21 - m * 0.2}`,
    `C69 ${21 - m * 0.3} 73 ${24 - m * 0.3} 75 30`,
    `C${97 + r} ${33 - r * 0.4} ${94 + r} ${62 + r * 0.4} 72 61`,
    `L71 77C76 77 77 79 77 82L77 89Q77 94 72 94L28 94Q23 94 23 89L23 82C23 79 24 77 29 77Z`,
  ].join("");
}

function stand(pen: Pen, pose: Readonly<Pose>, lifted: number) {
  const tall = 1 + pose.stretch * 0.62;

  pen.translate(50, ground - pose.hop - lifted);
  pen.rotate((pose.tilt * Math.PI) / 180);
  pen.scale(1 + (1 - tall) * 0.7, tall);
  pen.transform(1, 0, -pose.lean / 80, 1, 0, 0);
  pen.translate(-50, -ground);
}

function wear(
  pen: Pen,
  accessory: Accessory,
  { pose, worn, wobble, trail, clock }: Moment,
  fit: Pick<Fit, "tone" | "cell">,
  layer: "behind" | "onHat" | "onFace",
) {
  const draw = accessory[layer];

  if (!draw || worn.shown <= 0 || worn.width === 0 || worn.height === 0) return;
  const [x, y] = accessory.pivot;

  pen.save();
  pen.globalAlpha = worn.shown;
  pen.translate(
    x + worn.x,
    y + worn.y - (Math.max(0, pose.lift) + Math.max(0, trail)) * accessory.tossed,
  );

  pen.rotate(worn.turn + wobble * accessory.swing);
  pen.scale(worn.width, worn.height);
  pen.translate(-x, -y);
  draw(pen, {
    ...fit,
    flex: worn.flex,
    orbit: worn.orbit + clock * orbitPerSecond,
    wobble,
    clock,
    upright: worn.height > 0,
  });

  pen.restore();
}

function runLight(pen: Pen, cell: number, time: number) {
  const middle = ((time / 1.1) % 1) * 96 - 22;

  pen.fillStyle = "rgba(255, 255, 255, 0.85)";
  pen.beginPath();

  for (let column = Math.floor((middle - 14) / cell); column * cell < middle + 14; column++)
    for (let row = Math.floor(77 / cell); row * cell < ground; row++) {
      const strength = 1 - Math.abs((column + 0.5) * cell - middle) / 14;

      if (strength > threshold(column, row)) pen.rect(column * cell, row * cell, cell, cell);
    }

  pen.fill();
}

function drawHat(pen: Pen, cell: number, tone: Tone, { puffs, runsOnCuff, time }: Moment) {
  const outline = new Path2D(outlineOf(puffs));

  pen.fillStyle = hatPaint(cell, tone);
  pen.fill(outline);

  if (!runsOnCuff) return;
  pen.save();
  pen.clip(outline);
  runLight(pen, cell, time);
  pen.restore();
}

function drawShadow(pen: Pen, tone: Tone, hop: number) {
  const height = Math.min(1, Math.max(0, hop) / 22);

  pen.save();
  pen.translate(50, 96.5);
  pen.scale(1, 0.15);
  glow(pen, [0, 0, (27 - 9 * height) * 1.25, tone.low, 0.5 - 0.25 * height]);
  pen.restore();
}

export function drawToque(pen: Pen, moment: Moment, size: number) {
  const { color, accessory: name } = lookOf(moment.avatar);
  const accessory = accessories[name];
  const tone = toneOf(color);
  const fit = { tone, cell: cellFor(size) };

  pen.save();
  pen.imageSmoothingEnabled = false;
  pen.translate(inset.x, inset.y);
  pen.scale(inset.scale, inset.scale);

  if (size > detail.medium) drawShadow(pen, tone, moment.pose.hop);

  pen.save();
  stand(pen, moment.pose, accessory.tossed === 0 ? Math.max(0, moment.pose.lift) * 0.5 : 0);
  wear(pen, accessory, moment, fit, "behind");
  drawHat(pen, fit.cell, tone, moment);
  wear(pen, accessory, moment, fit, "onHat");
  drawFace(pen, moment, inkOn(color), size);
  wear(pen, accessory, moment, fit, "onFace");
  pen.restore();

  drawSign(pen, moment, tone.middle, size);
  pen.restore();
}
