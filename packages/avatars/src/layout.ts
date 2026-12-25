import { lookOf } from "./cast";
import type { Moment } from "./figure";
import { type Head, heads } from "./shapes";

export interface Place {
  readonly x: number;
  readonly y: number;
  readonly turn: number;
}

export interface Layout {
  readonly head: Head;
  readonly headPlace: Place;
  readonly headScale: readonly [x: number, y: number];
  readonly hatPlace: Place;
  readonly hatScale: number;
}

export const detail = { small: 24, medium: 40 } as const;

const center = 50;
const headHeight = 66;
const headRadius = 28;
const hatSize = 0.74;
const jauntyTilt = -8;
const floor = 96;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

export function layoutOf({ avatar, pose }: Moment): Layout {
  const head = heads[lookOf(avatar).shape];
  const tall = 1 + pose.stretch * 0.5;
  const wide = 1 + (1 - tall) * 0.7;
  const turn = radians(pose.tilt);
  const settled = headHeight + (1 - tall) * headRadius;
  const y = floor + (settled - floor) * pose.size - pose.hop;
  const reach = (head.hatHeight * tall + pose.hatLift) * pose.size;

  return {
    head,
    headPlace: { x: center, y, turn },
    headScale: [wide * pose.size, tall * pose.size],
    hatPlace: {
      x: center + Math.sin(turn) * reach,
      y: y - Math.cos(turn) * reach,
      turn: radians(pose.tilt + jauntyTilt - pose.hatLift * 0.4) + pose.hatSpin * Math.PI * 2,
    },
    hatScale: hatSize * pose.size,
  };
}
