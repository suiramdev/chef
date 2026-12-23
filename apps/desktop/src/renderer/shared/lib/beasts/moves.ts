export interface Pose {
  yaw: number;
  pitch: number;
  roll: number;
  spin: number;
  x: number;
  y: number;
  stretch: number;
  size: number;
  gazeX: number;
  gazeY: number;
  blink: number;
  hatLift: number;
  hatRoll: number;
  hatStretch: number;
  hatSpin: number;
  step: number;
  stride: number;
  wing: number;
  tail: number;
  ear: number;
  arm: number;
  tool: number;
  burst: number;
}

export type Eyes = "own" | "big" | "tight" | "happy" | "closed" | "crossed";

export type Sign = "dots" | "badge" | "snore" | "rays";

export interface Move {
  readonly length: number;
  readonly loops: boolean;
  readonly sign?: Sign;
  readonly eyes?: (time: number) => Eyes;
  readonly at: (time: number) => Partial<Pose>;
}

export const rest: Readonly<Pose> = {
  yaw: -0.32,
  pitch: 0.12,
  roll: 0,
  spin: 0,
  x: 0,
  y: 0,
  stretch: 0,
  size: 1,
  gazeX: 0,
  gazeY: 0,
  blink: 0,
  hatLift: 0,
  hatRoll: 0,
  hatStretch: 0,
  hatSpin: 0,
  step: 0,
  stride: 0,
  wing: 0,
  tail: 0,
  ear: 0,
  arm: 0,
  tool: 0,
  burst: 0,
};

export const smooth = (progress: number): number => progress * progress * (3 - 2 * progress);

export const wave = (time: number, period: number, offset = 0): number =>
  Math.sin((time / period + offset) * Math.PI * 2);

const hop = (time: number, period: number) => Math.abs(Math.sin((time / period) * Math.PI));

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
  idle: loop(4.8, {
    at: (t) => ({
      stretch: 0.03 * wave(t, 2.4),
      tail: 0.2 * wave(t, 2.4),
      ear: 0.06 * wave(t, 2.4, 0.2),
      wing: 0.1 * wave(t, 2.4),
      hatStretch: -0.04 * wave(t, 2.4),
      gazeX: keys(t, [2.2, 0], [2.45, 0.07], [3.6, 0.07], [3.85, 0]),
      blink: blinks(t, 0.9, 2.3, 3.8),
    }),
  }),
  look: loop(4.4, {
    at: (t) => ({
      yaw: rest.yaw + keys(t, [0.2, 0], [0.6, -0.3], [1.6, -0.3], [2.2, 0.8], [3.4, 0.8], [4, 0]),
      gazeX: keys(t, [0.1, 0], [0.35, -0.12], [1.5, -0.12], [1.8, 0.14], [3.3, 0.14], [3.7, 0]),
      gazeY: keys(t, [2.4, 0], [2.7, 0.06], [3.2, 0]),
      hatRoll: keys(t, [0.3, 0], [0.8, 0.1], [1.8, 0.1], [2.4, -0.14], [3.5, -0.1], [4.2, 0]),
      ear: 0.1 * wave(t, 1.1),
      tail: 0.15 * wave(t, 2.2),
      blink: blinks(t, 1.65, 3.5),
    }),
  }),
  think: loop(3.6, {
    sign: "dots",
    at: (t) => ({
      yaw: 0.12,
      pitch: -0.06,
      roll: 0.07 * wave(t, 3.6),
      gazeX: 0.07,
      gazeY: 0.11 + 0.02 * wave(t, 1.8),
      stretch: 0.02 * wave(t, 1.8),
      hatRoll: -0.1 + 0.05 * wave(t, 3.6, 0.2),
      tail: 0.28 * wave(t, 1.8),
      ear: 0.08 * wave(t, 1.8),
      arm: 0.12 * wave(t, 1.8),
      tool: 0.12 * wave(t, 1.8),
      blink: blinks(t, 2.7),
    }),
  }),
  work: loop(1.4, {
    eyes: () => "tight",
    at: (t) => ({
      pitch: 0.24,
      roll: 0.06 * wave(t, 1.4),
      y: 0.05 * hop(t, 0.35),
      stretch: -0.05 + 0.06 * hop(t, 0.35),
      gazeY: -0.05,
      gazeX: 0.05 * wave(t, 1.4),
      hatStretch: -0.12 * hop(t, 0.35),
      hatRoll: 0.07 * wave(t, 0.7),
      step: t / 0.7,
      stride: 0.35,
      wing: 0.25 * wave(t, 0.35),
      arm: 0.55 * wave(t, 0.7),
      tool: 0.5 * wave(t, 0.7),
      tail: 0.25 * wave(t, 0.7),
      ear: 0.12 * wave(t, 0.35),
    }),
  }),
  walk: loop(1, {
    at: (t) => ({
      yaw: -0.62,
      y: 0.07 * hop(t, 0.5),
      roll: 0.07 * wave(t, 1),
      stretch: 0.04 * wave(t, 0.5),
      step: t,
      stride: 1,
      hatRoll: -0.09 * wave(t, 1, 0.1),
      hatStretch: -0.1 * hop(t, 0.5),
      wing: 0.35 * wave(t, 0.5),
      tail: 0.35 * wave(t, 1),
      ear: 0.14 * wave(t, 0.5),
      arm: 0.3 * wave(t, 1),
      tool: 0.2 * wave(t, 1),
    }),
  }),
  wait: loop(2.6, {
    eyes: () => "big",
    sign: "badge",
    at: (t) => {
      const jump = t < 1.1 ? hop(t, 0.55) : 0;

      return {
        yaw: -0.08,
        pitch: 0,
        roll: 0.14 * keys(t, [1.1, 0], [1.4, 1], [2.3, 1], [2.6, 0]),
        y: 0.2 * jump,
        stretch:
          t < 1.1 ? 0.12 * jump - 0.06 : -0.06 * keys(t, [1.1, 1], [1.35, 0], [2.3, 0], [2.6, 1]),
        hatLift: 0.1 * jump,
        hatStretch: 0.1 * jump,
        stride: 0.4 * jump,
        step: 0.25,
        arm:
          0.8 *
          (t < 1.1
            ? jump
            : keys(t, [1.1, 0], [1.4, 1], [2.3, 1], [2.6, 0]) * (0.3 + 0.3 * wave(t, 0.4))),
        tool: 0.5 * wave(t, 0.52),
        wing: 0.7 * wave(t, 0.4) * keys(t, [0, 0], [0.1, 1], [1.5, 1], [1.7, 0]),
        ear: 0.15 * jump,
        tail: 0.4 * wave(t, 0.52),
        blink: blinks(t, 1.9),
      };
    },
  }),
  sleep: loop(4, {
    eyes: () => "closed",
    sign: "snore",
    at: (t) => ({
      pitch: 0.24,
      roll: 0.1,
      stretch: -0.05 + 0.06 * wave(t, 4),
      hatRoll: -0.24 + 0.05 * wave(t, 4, 0.1),
      hatStretch: -0.12 + 0.08 * wave(t, 4),
      gazeY: -0.07,
      ear: -0.12 + 0.03 * wave(t, 4),
      wing: -0.15,
      tail: -0.2 + 0.05 * wave(t, 4),
      arm: -0.35,
      tool: -0.25,
    }),
  }),
  greet: once(1.9, {
    eyes: during(0.35, 1.5, "happy"),
    at: (t) => {
      const lift = keys(t, [0.1, 0], [0.45, 1], [1.4, 1], [1.8, 0]);

      return {
        roll: -0.12 * lift,
        yaw: rest.yaw + 0.2 * lift,
        hatLift: 0.3 * lift,
        hatRoll: 0.34 * lift,
        arm: lift * (0.7 + 0.4 * wave(t, 0.36)),
        tool: lift * 0.4 * wave(t, 0.36),
        wing: lift * 0.7 * wave(t, 0.36),
        ear: lift * 0.15,
        tail: lift * 0.4 * wave(t, 0.36),
        stretch: 0.05 * lift,
      };
    },
  }),
  nod: once(1.1, {
    at: (t) => ({
      pitch:
        rest.pitch + keys(t, [0, 0], [0.18, -0.1], [0.4, 0.3], [0.6, 0], [0.8, 0.22], [1.05, 0]),
      gazeY: keys(t, [0, 0], [0.4, -0.05], [0.6, 0], [0.8, -0.04], [1.05, 0]),
      stretch: keys(t, [0, 0], [0.18, 0.05], [0.4, -0.07], [0.6, 0.02], [0.8, -0.05], [1.05, 0]),
      hatStretch: keys(t, [0.1, 0], [0.45, -0.2], [0.65, 0.08], [0.85, -0.12], [1.1, 0]),
      blink: blinks(t, 0.4),
    }),
  }),
  done: once(1.9, {
    sign: "rays",
    eyes: (t) => (t > 1.7 ? "own" : t > 0.25 ? "happy" : "tight"),
    at: (t) => ({
      y: keys(t, [0.28, 0], [0.6, 0.55], [0.92, 0]),
      stretch: keys(
        t,
        [0, 0],
        [0.24, -0.24],
        [0.4, 0.2],
        [0.8, 0.1],
        [0.94, -0.2],
        [1.15, 0.07],
        [1.4, 0],
      ),
      spin: keys(t, [0.28, 0], [0.92, 1]),
      hatLift: keys(t, [0.35, 0], [0.68, 0.36], [1.02, 0]),
      hatRoll: keys(t, [0.35, 0], [0.6, 0.22], [1, -0.12], [1.3, 0]),
      hatStretch: keys(t, [0.95, 0], [1.05, -0.34], [1.25, 0.12], [1.5, 0]),
      arm: keys(t, [0, 0], [0.2, -0.3], [0.5, 1.1], [1.3, 0.9], [1.8, 0]),
      tool: keys(t, [0, 0], [0.2, -0.2], [0.5, 0.5], [1, -0.1], [1.6, 0]),
      wing: keys(t, [0, 0], [0.2, -0.3], [0.5, 0.8], [0.9, -0.3], [1.4, 0]),
      ear: keys(t, [0, 0], [0.2, 0.2], [0.5, -0.3], [0.95, 0.3], [1.3, 0]),
      stride: keys(t, [0.25, 0], [0.5, 0.8], [0.9, 0]),
      step: 0.2,
      burst: keys(t, [0.9, 0], [1.5, 1]),
    }),
  }),
  fail: once(2.4, {
    eyes: (t) => (t > 0.5 ? "crossed" : "big"),
    at: (t) => ({
      x: t < 0.5 ? 0.05 * wave(t, 0.1) : 0,
      stretch: keys(t, [0, 0], [0.45, 0.04], [0.72, -0.34], [0.95, -0.24], [1.2, -0.28]),
      roll: keys(t, [0.5, 0], [0.8, 0.13]),
      pitch: rest.pitch + keys(t, [0.5, 0], [0.8, 0.12]),
      hatLift: keys(t, [0.45, 0], [0.62, 0.22], [0.86, -0.04]),
      hatRoll: keys(t, [0.45, 0], [0.65, 0.1], [0.95, -0.46], [1.2, -0.36]),
      hatStretch: keys(t, [0.8, 0], [0.98, -0.4], [1.3, -0.26]),
      arm: keys(t, [0, 0], [0.4, 0.4], [0.9, -0.6]),
      tool: keys(t, [0, 0], [0.4, 0.1], [0.9, -0.6]),
      ear: keys(t, [0, 0], [0.4, 0.2], [0.9, -0.35]),
      wing: keys(t, [0, 0], [0.4, 0.3], [0.9, -0.45]),
      tail: keys(t, [0, 0], [0.4, 0.3], [0.9, -0.4]),
      stride: 0.5 * keys(t, [0.5, 0], [0.8, 1]),
      step: 0.25,
    }),
  }),
  perk: once(1.5, {
    eyes: during(0.06, 1.2, "big"),
    sign: "rays",
    at: (t) => ({
      y: keys(t, [0.05, 0], [0.2, 0.2], [0.42, 0]),
      stretch: keys(
        t,
        [0, 0],
        [0.07, -0.1],
        [0.2, 0.18],
        [0.45, -0.06],
        [0.6, 0.04],
        [1.2, 0.03],
        [1.45, 0],
      ),
      pitch: rest.pitch - keys(t, [0.05, 0], [0.25, 0.16], [1.1, 0.12], [1.45, 0]),
      hatLift: keys(t, [0.08, 0], [0.28, 0.36], [0.52, 0]),
      hatStretch: keys(t, [0.48, 0], [0.56, -0.24], [0.8, 0]),
      ear: keys(t, [0.05, 0], [0.2, 0.3], [1.1, 0.2], [1.45, 0]),
      tail: keys(t, [0.05, 0], [0.2, 0.5], [1.1, 0.3], [1.45, 0]),
      arm: keys(t, [0.05, 0], [0.2, 0.9], [1.1, 0.7], [1.45, 0]),
      wing: keys(t, [0.05, 0], [0.2, 0.7], [0.6, 0.3], [1.4, 0]),
      burst: keys(t, [0.1, 0], [0.7, 1]),
    }),
  }),
  flip: once(1.8, {
    eyes: during(1.15, 1.65, "happy"),
    at: (t) => ({
      stretch: keys(
        t,
        [0, 0],
        [0.22, -0.16],
        [0.36, 0.1],
        [0.6, 0],
        [1.02, 0],
        [1.1, -0.12],
        [1.3, 0.04],
        [1.5, 0],
      ),
      hatLift: keys(t, [0.24, 0], [0.64, 0.85], [1.06, 0]),
      hatSpin: keys(t, [0.24, 0], [1.02, 1]),
      hatStretch: keys(t, [1.02, 0], [1.12, -0.4], [1.32, 0.12], [1.55, 0]),
      gazeY: keys(t, [0.24, 0], [0.5, 0.13], [0.85, 0.13], [1.08, 0]),
      pitch: rest.pitch - keys(t, [0.24, 0], [0.5, 0.1], [0.9, 0.1], [1.1, 0]),
      tail: 0.3 * wave(t, 0.6),
      arm: keys(t, [0, 0], [0.2, -0.2], [0.4, 0.6], [1.1, 0]),
    }),
  }),
  arrive: once(1.5, {
    at: (t) => ({
      size: keys(t, [0, 0.01], [0.3, 1.08], [0.45, 1]),
      stretch: keys(
        t,
        [0, 0.3],
        [0.3, 0.12],
        [0.46, -0.12],
        [0.64, 0.04],
        [0.86, 0],
        [0.94, -0.12],
        [1.15, 0.03],
        [1.3, 0],
      ),
      hatLift: keys(t, [0.3, 1], [0.9, 0]),
      hatRoll: keys(t, [0.3, 0.4], [0.9, 0]),
      hatStretch: keys(t, [0.88, 0], [0.98, -0.36], [1.18, 0.1], [1.4, 0]),
      gazeY: keys(t, [0.35, 0], [0.5, 0.12], [0.85, 0.1], [1, 0]),
      blink: blinks(t, 1.25),
    }),
  }),
} satisfies Record<string, Move>;

export type MoveName = keyof typeof library;

export const moves: Readonly<Record<MoveName, Move>> = library;
