import { blend, luma, type Tone } from "./tone";

type Paint = (context: CanvasRenderingContext2D) => void;

export type Axis = readonly [top: number, bottom: number, left?: number, right?: number];

const area = { from: -60, span: 180 } as const;
const shadow = "#0a0620";
const mostKept = 512;
const kept = new Map<string, CanvasPattern>();
const ordered = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5] as const;

export const cellFor = (size: number): number => Math.max(2.1, Math.min(5, 110 / size));

function noise(x: number, y: number): number {
  const seed = Math.imul(x + 101, 374_761_393) ^ Math.imul(y + 57, 668_265_263) ^ 1_274_126_177;

  const mixed = Math.imul(seed ^ (seed >>> 13), 1_103_515_245);

  return ((mixed ^ (mixed >>> 16)) >>> 0) / 4_294_967_296;
}

export const threshold = (x: number, y: number): number =>
  (0.55 * (ordered[(y & 3) * 4 + (x & 3)]! + 0.5)) / 16 + 0.45 * noise(x, y);

function pixelated(
  key: string,
  cell: number,
  ramp: ReadonlyArray<string>,
  paint: Paint,
): CanvasPattern | string {
  const name = `${key} ${cell}`;
  const seen = kept.get(name);

  if (seen) return seen;
  const flat = ramp[ramp.length >> 1] ?? "#000000";
  const canvas = document.createElement("canvas");
  const count = Math.ceil(area.span / cell);

  canvas.width = count;
  canvas.height = count;
  const context = canvas.getContext("2d", { willReadFrequently: true });

  if (!context) return flat;
  context.scale(1 / cell, 1 / cell);
  context.translate(-area.from, -area.from);
  paint(context);
  const { data } = context.getImageData(0, 0, count, count);
  const lights = ramp.map(luma);

  context.setTransform(1, 0, 0, 1, 0, 0);

  for (let y = 0; y < count; y++)
    for (let x = 0; x < count; x++) {
      const at = (y * count + x) * 4;
      const light = 0.3 * data[at]! + 0.59 * data[at + 1]! + 0.11 * data[at + 2]!;
      let step = 0;

      while (step < ramp.length - 2 && light > lights[step + 1]!) step++;
      const share = (light - lights[step]!) / (lights[step + 1]! - lights[step]! || 1);

      context.fillStyle = ramp[share > threshold(x, y) ? step + 1 : step]!;
      context.fillRect(x, y, 1, 1);
    }

  const pattern = context.createPattern(canvas, "repeat");

  if (!pattern) return flat;
  pattern.setTransform(new DOMMatrix([cell, 0, 0, cell, area.from, area.from]));
  kept.set(name, pattern);
  const [oldest] = kept.keys();

  if (kept.size > mostKept && oldest) kept.delete(oldest);

  return pattern;
}

export function shaded(
  cell: number,
  from: string,
  to: string,
  [top, bottom, left = 0, right = left]: Axis,
): CanvasPattern | string {
  const ramp = [from, blend(from, to, 0.5), to].toSorted((one, other) => luma(one) - luma(other));

  return pixelated([from, to, top, bottom, left, right].join(), cell, ramp, (context) => {
    const gradient = context.createLinearGradient(left, top, right, bottom);

    gradient.addColorStop(0, from);
    gradient.addColorStop(1, to);
    context.fillStyle = gradient;
    context.fillRect(area.from, area.from, area.span, area.span);
  });
}

type Spot = readonly [x: number, y: number, radius: number, color: string, share: number];

export function glow(context: CanvasRenderingContext2D, [x, y, radius, color, share]: Spot) {
  const gradient = context.createRadialGradient(x, y, 0, x, y, radius);
  const strength = Math.round(share * 255)
    .toString(16)
    .padStart(2, "0");

  gradient.addColorStop(0, `${color}${strength}`);
  gradient.addColorStop(1, `${color}00`);
  context.fillStyle = gradient;
  context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

function crease(
  context: CanvasRenderingContext2D,
  [from, bend, to]: readonly [number, number, number],
  share: number,
) {
  const gradient = context.createLinearGradient(0, 22, 0, 44);

  gradient.addColorStop(0, `rgba(0, 0, 0, ${share})`);
  gradient.addColorStop(1, "rgba(0, 0, 0, 0)");
  context.strokeStyle = gradient;
  context.lineWidth = 2.6;
  context.lineCap = "round";
  context.beginPath();
  context.moveTo(from, 20);
  context.quadraticCurveTo(bend, 30, to, 42);
  context.stroke();
}

function lightHat(context: CanvasRenderingContext2D, { top, low }: Tone) {
  const light = blend(top, "#ffffff", 0.3);
  const across = context.createLinearGradient(20, 8, 74, 100);

  across.addColorStop(0, blend(top, "#ffffff", 0.1));
  across.addColorStop(0.48, blend(top, low, 0.5));
  across.addColorStop(1, blend(low, shadow, 0.16));
  context.fillStyle = across;
  context.fillRect(area.from, area.from, area.span, area.span);

  for (const spot of [
    [24, 34, 30, light, 0.75],
    [48, 14, 24, light, 0.5],
    [96, 58, 30, shadow, 0.34],
    [80, 96, 34, shadow, 0.22],
  ] as const)
    glow(context, spot);

  const under = context.createLinearGradient(0, 66, 0, 80);

  under.addColorStop(0, `${shadow}00`);
  under.addColorStop(0.75, `${shadow}6b`);
  under.addColorStop(0.86, `${shadow}00`);
  context.fillStyle = under;
  context.fillRect(area.from, 66, area.span, 14);
  crease(context, [34, 37.3, 38], 0.2);
  crease(context, [66, 62.7, 62], 0.36);
}

export function hatPaint(cell: number, tone: Tone): CanvasPattern | string {
  const { top, middle, low } = tone;
  const ramp = [blend(low, shadow, 0.3), low, middle, top, blend(top, "#ffffff", 0.38)];

  return pixelated(`hat ${ramp.join()}`, cell, ramp, (context) => lightHat(context, tone));
}
