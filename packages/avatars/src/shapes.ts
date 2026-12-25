import type { AvatarShape } from "@chef/domain";

export type Point = readonly [x: number, y: number];

export interface Head {
  readonly corners: ReadonlyArray<Point>;
  readonly rounding: number;
  readonly hatHeight: number;
  readonly eyeHeight: number;
}

export const mostCorners = 12;

const ring = (count: number, radius: number, turn = 0): ReadonlyArray<Point> =>
  Array.from({ length: count }, (_, index) => {
    const angle = (index / count) * Math.PI * 2 + turn;

    return [radius * Math.sin(angle), radius * Math.cos(angle)];
  });

const arch = (count: number, width: number, height: number, floor: number): ReadonlyArray<Point> =>
  Array.from({ length: count }, (_, index) => {
    const angle = (index / (count - 1)) * Math.PI;

    return [-width * Math.cos(angle), floor + height * Math.sin(angle)];
  });

export const heads: Readonly<Record<AvatarShape, Head>> = {
  circle: { corners: ring(12, 2), rounding: 30, hatHeight: 17, eyeHeight: -4 },
  halfCircle: { corners: arch(11, 31, 36, -23), rounding: 6, hatHeight: 12, eyeHeight: -9 },
  triangle: {
    corners: [
      [0, 24],
      [27, -19],
      [-27, -19],
    ],
    rounding: 10,
    hatHeight: 14,
    eyeHeight: -9,
  },
  square: {
    corners: [
      [21, 20],
      [21, -20],
      [-21, -20],
      [-21, 20],
    ],
    rounding: 9,
    hatHeight: 18,
    eyeHeight: -4,
  },
  diamond: {
    corners: [
      [0, 27],
      [30, 0],
      [0, -26],
      [-30, 0],
    ],
    rounding: 6,
    hatHeight: 15,
    eyeHeight: -2,
  },
  pentagon: { corners: ring(5, 25), rounding: 10, hatHeight: 18, eyeHeight: -3 },
  hexagon: { corners: ring(6, 26, Math.PI / 6), rounding: 8, hatHeight: 17, eyeHeight: -4 },
  pill: {
    corners: [
      [0.5, 11],
      [0.5, -9],
      [-0.5, -9],
      [-0.5, 11],
    ],
    rounding: 23,
    hatHeight: 17,
    eyeHeight: -4,
  },
};
