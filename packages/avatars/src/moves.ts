export interface Pose {
  hop: number;
  tilt: number;
  size: number;
  stretch: number;
  lean: number;
  swell: number;
  hatLift: number;
  hatSpin: number;
  gazeX: number;
  gazeY: number;
  blink: number;
}

export type Eyes = "own" | "big" | "tight" | "happy" | "closed" | "crossed";

export type Sign = "dots" | "badge" | "snore";

export interface Move {
  readonly length: number;
  readonly loops: boolean;
  readonly sign?: Sign;
  readonly runsOnCuff?: boolean;
  readonly eyes?: (time: number) => Eyes;
  readonly at: (time: number) => Partial<Pose>;
}

export const rest: Readonly<Pose> = {
  hop: 0,
  tilt: 0,
  size: 1,
  stretch: 0,
  lean: 0,
  swell: 0,
  hatLift: 0,
  hatSpin: 0,
  gazeX: 0,
  gazeY: 0,
  blink: 0,
};

export const smooth = (progress: number): number => progress * progress * (3 - 2 * progress);

export const wave = (time: number, period: number, offset = 0): number =>
  Math.sin((time / period + offset) * Math.PI * 2);

const bounce = (time: number, period: number) => Math.abs(Math.sin((time / period) * Math.PI));

const bump = (time: number, from: number, to: number) =>
  time > from && time < to ? Math.sin((Math.PI * (time - from)) / (to - from)) : 0;

type Key = readonly [time: number, value: number];

function keys(time: number, ...frames: readonly [Key, ...Key[]]): number {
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

const during =
  (from: number, to: number, eyes: Eyes) =>
  (time: number): Eyes =>
    time > from && time < to ? eyes : "own";

const loop = (length: number, move: Omit<Move, "length" | "loops">): Move => ({
  ...move,
  length,
  loops: true,
});

const once = (length: number, move: Omit<Move, "length" | "loops">): Move => ({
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
        hatLift: 13 + 8 * jump,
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

      return { tilt: -5 * lift, hatLift: 15 * lift, stretch: 0.05 * lift };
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
        hatLift: 23 * jump,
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
        hatLift: 6 * jump,
        tilt: keys(t, [0, 0], [0.3, -3], [2, -3], [2.35, 0]),
        stretch: 0.15 * jump - 0.12 * bump(t, 0.55, 0.8),
        gazeX: keys(t, [0.4, 0], [0.6, 4], [1.9, 4], [2.2, 0]),
        gazeY: keys(t, [0.4, 0], [0.6, 3], [1.9, 3], [2.2, 0]),
        blink: blinks(t, 2),
      };
    },
  }),
  flip: once(1.6, {
    eyes: during(1.05, 1.5, "happy"),
    at: (t) => ({
      stretch: keys(
        t,
        [0, 0],
        [0.2, -0.14],
        [0.34, 0.08],
        [0.6, 0],
        [0.98, 0],
        [1.08, -0.14],
        [1.4, 0],
      ),
      hatLift: keys(t, [0.2, 0], [0.6, 26], [1, 0]),
      hatSpin: keys(t, [0.2, 0], [0.98, 1]),
      gazeY: keys(t, [0.2, 0], [0.45, 5], [0.8, 5], [1, 0]),
    }),
  }),
  arrive: once(1.4, {
    at: (t) => ({
      size: keys(t, [0, 0.01], [0.3, 1.08], [0.45, 1]),
      hatLift: keys(t, [0.3, 30], [0.85, 0]),
      stretch: keys(
        t,
        [0, 0.2],
        [0.3, 0.1],
        [0.46, -0.1],
        [0.64, 0],
        [0.84, 0],
        [0.94, -0.16],
        [1.25, 0],
      ),
      gazeY: keys(t, [0.35, 0], [0.5, 5], [0.8, 5], [0.95, 0]),
      blink: blinks(t, 1.15),
    }),
  }),
} satisfies Record<string, Move>;

export type MoveName = keyof typeof library;

export const moves: Readonly<Record<MoveName, Move>> = library;
