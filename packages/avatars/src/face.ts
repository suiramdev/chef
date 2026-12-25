import type { AvatarEyes } from "@chef/domain";

import { lookOf } from "./cast";
import type { Moment } from "./figure";
import { detail, type Layout } from "./layout";
import { type Eyes, type Sign, wave } from "./moves";

type Mark = readonly [width: number, height: number, tilt: number];

export const gazes: Readonly<Record<AvatarEyes, readonly [left: Mark, right: Mark]>> = {
  lean: [
    [6.5, 14, 11],
    [6.5, 14, 11],
  ],
  wink: [
    [7, 13, 7],
    [12, 5, 6],
  ],
  angry: [
    [6, 13, -28],
    [6, 13, 28],
  ],
  round: [
    [11, 12, 0],
    [11, 12, 0],
  ],
  odd: [
    [7.5, 14, -3],
    [7, 7, 0],
  ],
  sly: [
    [11, 5, 17],
    [11, 5, -17],
  ],
  wide: [
    [9, 18, 9],
    [9, 18, 9],
  ],
  sleepy: [
    [11, 5, 5],
    [11, 5, 5],
  ],
};

export const cotton = { puff: "#f3f1ec", cuff: "#dcd8cf" } as const;

const inks = { dark: "#1c1917", light: "#f6eee1" } as const;
const readableContrast = 2.5;
const badge = "#1f8fee";
const eyeGap = { small: 10.5, large: 9.5 } as const;

function brightness(color: string): number {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((from) => {
    const level = Number.parseInt(color.slice(from, from + 2), 16) / 255;

    return level <= 0.04045 ? level / 12.92 : ((level + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

export const inkOn = (color: string): string =>
  (brightness(color) + 0.05) / (brightness(inks.dark) + 0.05) < readableContrast
    ? inks.light
    : inks.dark;

function pill(context: CanvasRenderingContext2D, width: number, height: number) {
  context.beginPath();
  context.roundRect(-width / 2, -height / 2, width, height, Math.min(width, height) / 2);
  context.fill();
}

function drawEye(
  context: CanvasRenderingContext2D,
  eyes: Eyes,
  [width, height, tilt]: Mark,
  scale: number,
  open: number,
) {
  if (eyes === "own" || eyes === "big" || eyes === "tight") {
    context.rotate((tilt * Math.PI) / 180);
    pill(context, width * scale, Math.max(3.2 * scale, height * scale * open));

    return;
  }

  context.scale(scale, scale);
  context.beginPath();

  if (eyes === "crossed") {
    context.moveTo(-4.2, -4.2);
    context.lineTo(4.2, 4.2);
    context.moveTo(-4.2, 4.2);
    context.lineTo(4.2, -4.2);
  } else {
    const bend = eyes === "happy" ? -3 : 3;

    context.moveTo(-5.6, -bend);
    context.bezierCurveTo(-2.7, bend, 2.7, bend, 5.6, -bend);
  }

  context.stroke();
}

const markOf = (eyes: Eyes, gaze: AvatarEyes, eye: 0 | 1): Mark => {
  if (eyes === "own") return gazes[gaze][eye];
  if (eyes === "tight") return [6, 13, eye === 0 ? -32 : 32];

  return [10, 15, 0];
};

export function drawFace(
  context: CanvasRenderingContext2D,
  { avatar, pose, eyes }: Moment,
  { head, headPlace, headScale }: Layout,
  size: number,
) {
  const look = lookOf(avatar);
  const ink = inkOn(look.color);
  const small = size <= detail.small;
  const scale = small ? 1.36 : size <= detail.medium ? 1.09 : 0.95;
  const gap = small ? eyeGap.small : eyeGap.large;

  context.save();
  context.translate(headPlace.x, headPlace.y);
  context.rotate(headPlace.turn);
  context.scale(...headScale);
  context.fillStyle = ink;
  context.strokeStyle = ink;
  context.lineWidth = 5;
  context.lineCap = "round";

  for (const eye of [0, 1] as const) {
    context.save();
    context.translate((eye === 0 ? -gap : gap) + pose.gazeX, -head.eyeHeight - pose.gazeY);
    drawEye(context, eyes, markOf(eyes, look.eyes, eye), scale, 1 - pose.blink * 0.85);
    context.restore();
  }

  context.restore();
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
  { avatar, sign, time }: Moment,
  size: number,
) {
  if (!sign) return;
  context.save();
  context.fillStyle = lookOf(avatar).color;
  context.strokeStyle = lookOf(avatar).color;
  drawers[sign](context, time, size <= detail.small);
  context.restore();
}
