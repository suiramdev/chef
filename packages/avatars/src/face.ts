import type { Moment } from "./figure";
import { type Eyes, type Sign, wave } from "./moves";

export const detail = { small: 24, medium: 60 } as const;

const badge = "#1f8fee";

function drawCurve(context: CanvasRenderingContext2D, bend: number) {
  context.beginPath();
  context.moveTo(-5, -bend);
  context.bezierCurveTo(-2.5, bend, 2.5, bend, 5, -bend);
  context.stroke();
}

function drawCross(context: CanvasRenderingContext2D) {
  context.beginPath();
  context.moveTo(-4, -4);
  context.lineTo(4, 4);
  context.moveTo(-4, 4);
  context.lineTo(4, -4);
  context.stroke();
}

function drawOval(
  context: CanvasRenderingContext2D,
  eyes: "own" | "big" | "tight" | "narrow",
  side: -1 | 1,
  open: number,
) {
  const tilts = { own: 0.17, big: 0.17, tight: side * 0.45, narrow: 0 };
  const size = eyes === "big" ? 1.14 : 1;
  const width = eyes === "narrow" ? 5.3 : 4.1 * size;
  const height = eyes === "narrow" ? 3 : 7.8 * size;

  context.rotate(tilts[eyes]);
  context.beginPath();
  context.ellipse(0, 0, width, Math.max(1.5, height * open), 0, 0, Math.PI * 2);
  context.fill();
}

function drawEye(context: CanvasRenderingContext2D, eyes: Eyes, side: -1 | 1, open: number) {
  if (eyes === "happy") drawCurve(context, -3);
  else if (eyes === "closed") drawCurve(context, 3);
  else if (eyes === "crossed") drawCross(context);
  else drawOval(context, eyes, side, open);
}

export function drawFace(
  context: CanvasRenderingContext2D,
  { pose, eyes }: Moment,
  ink: string,
  size: number,
) {
  const small = size <= detail.small;
  const scale = small ? 1.3 : 1;
  const gap = small ? 9.5 : 8.5;

  context.fillStyle = ink;
  context.strokeStyle = ink;
  context.lineWidth = 4.6;
  context.lineCap = "round";

  for (const side of [-1, 1] as const) {
    context.save();
    context.translate(51 + side * gap + pose.gazeX, 57 - pose.gazeY);
    context.scale(scale, scale);
    drawEye(context, eyes, side, 1 - pose.blink * 0.85);
    context.restore();
  }
}

function drawBadge(context: CanvasRenderingContext2D, time: number, small: boolean) {
  context.fillStyle = badge;
  context.beginPath();
  context.arc(95, 12, (small ? 13 : 8.5) * (1 + 0.08 * wave(time, 1.3)), 0, Math.PI * 2);
  context.fill();
}

function drawDots(context: CanvasRenderingContext2D, time: number) {
  for (const index of [0, 1, 2]) {
    const lift = Math.max(0, wave(time, 1.2, -index * 0.16));

    context.beginPath();
    context.arc(86 + index * 10, 7 - 4 * lift, 2.75 + 1.25 * lift, 0, Math.PI * 2);
    context.fill();
  }
}

function drawSnore(context: CanvasRenderingContext2D, time: number) {
  context.lineWidth = 2.6;
  context.lineCap = "round";
  context.lineJoin = "round";

  for (const index of [0, 1, 2]) {
    const drift = (time / 4 + index / 3) % 1;
    const x = 78 + drift * 16;
    const y = 30 - drift * 34;
    const half = 3 + 3 * drift;

    context.globalAlpha = Math.sin(drift * Math.PI);
    context.beginPath();
    context.moveTo(x - half, y - half);
    context.lineTo(x + half, y - half);
    context.lineTo(x - half, y + half);
    context.lineTo(x + half, y + half);
    context.stroke();
  }
}

const drawers: Readonly<
  Record<Sign, (context: CanvasRenderingContext2D, time: number, small: boolean) => void>
> = {
  badge: drawBadge,
  dots: (context, time, small) => {
    if (!small) drawDots(context, time);
  },
  snore: (context, time, small) => {
    if (!small) drawSnore(context, time);
  },
};

export function drawSign(
  context: CanvasRenderingContext2D,
  { sign, time }: Moment,
  color: string,
  size: number,
) {
  if (!sign) return;
  context.save();
  context.translate(5, -3);
  context.fillStyle = color;
  context.strokeStyle = color;
  drawers[sign](context, time, size <= detail.small);
  context.restore();
}
