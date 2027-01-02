export interface Pose {
  hop: number;
  tilt: number;
  stretch: number;
  lean: number;
  swell: number;
  lift: number;
  gazeX: number;
  gazeY: number;
  blink: number;
}

export type Eyes = "own" | "big" | "tight" | "happy" | "closed" | "crossed" | "narrow";

export type Sign = "dots" | "badge" | "snore";

export interface Worn {
  x: number;
  y: number;
  turn: number;
  width: number;
  height: number;
  flex: number;
  shown: number;
  orbit: number;
}

export type Puffs = readonly [left: number, middle: number, right: number];

export interface Move {
  readonly length: number;
  readonly loops: boolean;
  readonly sign?: Sign;
  readonly runsOnCuff?: boolean;
  readonly eyes?: (time: number) => Eyes;
  readonly wear?: (time: number) => Partial<Worn>;
  readonly puffs?: (time: number) => Puffs;
  readonly at: (time: number) => Partial<Pose>;
}

export const rest: Readonly<Pose> = {
  hop: 0,
  tilt: 0,
  stretch: 0,
  lean: 0,
  swell: 0,
  lift: 0,
  gazeX: 0,
  gazeY: 0,
  blink: 0,
};

export const worn: Readonly<Worn> = {
  x: 0,
  y: 0,
  turn: 0,
  width: 1,
  height: 1,
  flex: 0,
  shown: 1,
  orbit: 0,
};

export const smooth = (progress: number): number => progress * progress * (3 - 2 * progress);

export const wave = (time: number, period: number, offset = 0): number =>
  Math.sin((time / period + offset) * Math.PI * 2);

const bounce = (time: number, period: number) => Math.abs(Math.sin((time / period) * Math.PI));

export const bump = (time: number, from: number, to: number) =>
  time > from && time < to ? Math.sin((Math.PI * (time - from)) / (to - from)) : 0;

type Key = readonly [time: number, value: number];

export function keys(time: number, ...frames: readonly [Key, ...Key[]]): number {
  let [from] = frames;

  for (const to of frames) {
    if (time < to[0])
      return to === from
        ? from[1]
        : from[1] + (to[1] - from[1]) * smooth((time - from[0]) / (to[0] - from[0]));

    from = to;
  }

  return from[1];
}

const blinks = (time: number, ...moments: number[]) =>
  Math.max(...moments.map((moment) => 1 - Math.min(1, Math.abs(time - moment) / 0.09)));

export const during =
  (from: number, to: number, eyes: Eyes) =>
  (time: number): Eyes =>
    time > from && time < to ? eyes : "own";

const loop = (length: number, move: Omit<Move, "length" | "loops">): Move => ({
  ...move,
  length,
  loops: true,
});

export const once = (length: number, move: Omit<Move, "length" | "loops">): Move => ({
  ...move,
  length,
  loops: false,
});

const library = {
  idle: loop(9.6, {
    at: (t) => ({
      stretch: 0.035 * wave(t, 2.4),
      lean: 2 * wave(t, 4.8),
      gazeX: keys(t, [3, 0], [3.25, 4], [5, 4], [5.25, 0]),
      blink: blinks(t, 0.9, 4.4, 5.1, 8.6),
    }),
  }),
  look: loop(2.8, {
    at: (t) => {
      const side = keys(t, [0, -1], [2.24, 1], [2.8, -1]);

      return {
        gazeX: 7 * side,
        gazeY: -2,
        tilt: 2.5 * side,
        lean: 3 * side,
        blink: blinks(t, 2.5),
      };
    },
  }),
  think: loop(3.6, {
    sign: "dots",
    eyes: () => "big",
    at: (t) => ({
      tilt: -4 + 1.5 * wave(t, 3.6),
      lean: -4,
      swell: 0.3,
      gazeX: 4 * wave(t, 3.6),
      gazeY: 5,
      blink: blinks(t, 3.2),
    }),
  }),
  work: loop(1.1, {
    runsOnCuff: true,
    eyes: () => "tight",
    at: (t) => ({
      stretch: -0.16 + 0.26 * bounce(t, 0.55),
      lean: 7 * wave(t, 1.1),
      tilt: 2 * wave(t, 1.1, 0.25),
      gazeY: -1,
    }),
  }),
  walk: loop(0.9, {
    at: (t) => ({
      hop: 9 * bounce(t, 0.45),
      tilt: 7 * wave(t, 0.9),
      lean: -7 * wave(t, 0.9, 0.12),
      stretch: -0.1 + 0.16 * bounce(t, 0.45),
      gazeX: 3,
    }),
  }),
  wait: loop(2.6, {
    sign: "badge",
    eyes: () => "big",
    at: (t) => {
      const jump = bump(t, 0.1, 0.5) + 0.6 * bump(t, 0.55, 0.85);

      return {
        hop: 7 * jump,
        tilt: -5,
        stretch: 0.12 * jump - 0.14 * bump(t, 0, 0.14),
        lift: 13 + 8 * jump,
        gazeY: 1,
        blink: blinks(t, 2.2),
      };
    },
  }),
  sleep: loop(4, {
    sign: "snore",
    eyes: () => "closed",
    at: (t) => ({ stretch: -0.26 + 0.07 * wave(t, 4), lean: 6, tilt: 3, gazeY: -3 }),
  }),
  greet: once(1.5, {
    eyes: during(0.2, 1.25, "happy"),
    at: (t) => {
      const lift = keys(t, [0.05, 0], [0.35, 1], [1, 1], [1.4, 0]);

      return { tilt: -5 * lift, lift: 15 * lift, stretch: 0.05 * lift };
    },
  }),
  nod: once(1.1, {
    at: (t) => ({
      stretch: keys(t, [0, 0], [0.18, 0.06], [0.4, -0.14], [0.6, 0.03], [0.8, -0.09], [1.05, 0]),
      gazeY: keys(t, [0, 0], [0.4, -4], [0.6, 0], [0.8, -3], [1.05, 0]),
      blink: blinks(t, 0.4),
    }),
  }),
  done: once(2.1, {
    eyes: during(0.1, 1.9, "happy"),
    at: (t) => {
      const jump = bump(t, 0.22, 0.85);

      return {
        hop: 15 * jump,
        lift: 23 * jump,
        tilt: t < 0.85 ? 12 * wave(Math.max(0, t - 0.22), 0.63) : 0,
        stretch: 0.16 * jump - 0.24 * bump(t, 0, 0.24) - 0.2 * bump(t, 0.85, 1.1),
      };
    },
  }),
  fail: once(2, {
    eyes: (t) => (t > 0.3 ? "crossed" : "big"),
    at: (t) => {
      const slump = keys(t, [0, 0], [0.5, 1]);

      return {
        stretch: -0.42 * slump,
        lean: 9 * slump,
        tilt: 3 * wave(t, 0.22) * (1 - Math.min(1, t / 0.7)),
        gazeY: -3 * slump,
      };
    },
  }),
  perk: once(2.4, {
    sign: "badge",
    eyes: during(0.06, 2, "big"),
    at: (t) => {
      const jump = bump(t, 0.1, 0.55);

      return {
        hop: 9 * jump,
        lift: 6 * jump,
        tilt: keys(t, [0, 0], [0.3, -3], [2, -3], [2.35, 0]),
        stretch: 0.15 * jump - 0.12 * bump(t, 0.55, 0.8),
        gazeX: keys(t, [0.4, 0], [0.6, 4], [1.9, 4], [2.2, 0]),
        gazeY: keys(t, [0.4, 0], [0.6, 3], [1.9, 3], [2.2, 0]),
        blink: blinks(t, 2),
      };
    },
  }),
  dress: once(1, {
    at: (t) => ({
      stretch: keys(t, [0, 0], [0.12, 0.05], [0.3, 0], [0.4, -0.13], [0.58, 0.04], [0.8, 0]),
      gazeY: keys(t, [0, 0], [0.12, 5], [0.3, 5], [0.45, 0]),
      blink: blinks(t, 0.7),
    }),
    wear: (t) => ({
      y: keys(t, [0, -20], [0.32, 0]),
      width: keys(t, [0, 0.4], [0.2, 1], [0.32, 1], [0.42, 1.12], [0.62, 1]),
      height: keys(t, [0, 0.4], [0.2, 1], [0.32, 1], [0.42, 0.88], [0.62, 1]),
      shown: keys(t, [0, 0], [0.12, 1]),
    }),
  }),
} satisfies Record<string, Move>;

export type MoveName = keyof typeof library;

export const moves: Readonly<Record<MoveName, Move>> = library;
