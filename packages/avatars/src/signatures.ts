import type { AvatarAccessory } from "@chef/domain";

import { bump, during, type Eyes, keys, type Move, once, smooth } from "./moves";

const turn = Math.PI * 2;

const shake = (time: number, from: number, to: number, perSecond: number) =>
  Math.sin(turn * perSecond * (time - from)) * bump(time, from, to);

const toss = (time: number, from: number, to: number, height: number) => {
  const progress = (time - from) / (to - from);

  return progress <= 0 || progress >= 1 ? 0 : 4 * height * progress * (1 - progress);
};

const land = (time: number, at: number) =>
  -0.16 * bump(time, at, at + 0.14) + 0.05 * bump(time, at + 0.14, at + 0.3);

const judging = (time: number): Eyes => {
  if (time > 0.5 && time < 1.6) return "narrow";

  return time > 1.85 && time < 2.4 ? "happy" : "own";
};

export const signatures: Readonly<Record<AvatarAccessory, Move>> = {
  none: once(2.2, {
    eyes: during(1.4, 1.95, "happy"),
    puffs: (t) => [bump(t, 0.2, 1), bump(t, 0.4, 1.2), bump(t, 0.6, 1.4)],
    at: (t) => ({
      stretch: 0.12 * bump(t, 0.2, 1.4) - 0.12 * bump(t, 1.4, 1.9),
      gazeY: 5 * bump(t, 0.3, 1.4),
    }),
  }),
  crown: once(2, {
    eyes: during(1.25, 1.8, "happy"),
    at: (t) => ({
      stretch: -0.14 * bump(t, 0.05, 0.3) + 0.1 * bump(t, 0.3, 0.6) + land(t, 1.2),
      gazeY: keys(t, [0.3, 0], [0.5, 6], [1.1, 6], [1.25, 0]),
    }),
    wear: (t) => ({ y: -toss(t, 0.3, 1.2, 38), turn: turn * keys(t, [0.3, 0], [1.2, 1]) }),
  }),
  headphones: once(2.4, {
    eyes: during(0.2, 2, "closed"),
    at: (t) => {
      const beat = Math.sin((t * Math.PI) / 0.5) * smooth(Math.min(1, Math.max(0, (2 - t) * 3)));

      return { stretch: -0.12 * Math.abs(beat), tilt: 5 * beat };
    },
    wear: (t) => ({
      flex: Math.max(0, Math.cos((t * turn) / 0.5)) * Math.max(0, Math.min(1, t * 5, (2 - t) * 4)),
    }),
  }),
  glasses: once(2.6, {
    at: (t) => ({
      gazeY: -2 * bump(t, 0.3, 1.5),
      tilt: keys(t, [0.3, 0], [0.6, 5], [1.4, 5], [1.7, 0]),
      stretch: -0.06 * bump(t, 0.3, 1.5),
    }),
    wear: (t) => ({
      y: keys(t, [0.2, 0], [0.7, 13], [1.4, 13], [1.6, -2], [1.75, 0]),
      flex: t > 1.75 && t < 2.35 ? (t - 1.75) / 0.6 : 0,
    }),
  }),
  antennae: once(2, {
    at: (t) => ({ lean: 5 * shake(t, 0.1, 1.8, 1.2), gazeX: 5 * shake(t, 0.1, 1.8, 1.2) }),
    wear: (t) => ({ flex: shake(t, 0.1, 1.8, 2.4) }),
  }),
  orbit: once(2.4, {
    at: (t) => ({
      gazeX: 6 * Math.cos(smooth(Math.min(1, t / 2.2)) * turn * 2) * bump(t, 0, 2.3),
      tilt: -3 * bump(t, 0.2, 2.1),
    }),
    wear: (t) => ({
      orbit: turn * 2 * keys(t, [0.1, 0], [2.2, 1]),
      turn: 0.12 * shake(t, 0.2, 2.2, 1),
    }),
  }),
  cap: once(2.4, {
    eyes: during(0.6, 1.5, "happy"),
    at: (t) => ({
      stretch: -0.06 * bump(t, 0.2, 0.4) - 0.06 * bump(t, 1.5, 1.7),
      tilt: -4 * bump(t, 0.3, 1.6),
    }),
    wear: (t) => ({
      width: keys(t, [0.25, 1], [0.55, -1], [1.55, -1], [1.85, 1]),
      y: -7 * bump(t, 0.25, 0.55) - 7 * bump(t, 1.55, 1.85),
    }),
  }),
  pencil: once(2.4, {
    at: (t) => ({
      gazeX: keys(t, [0.2, 0], [0.5, 5], [1.6, 5], [1.9, 0]),
      gazeY: keys(t, [0.2, 0], [0.5, -3], [1.6, -3], [1.9, 0]),
      tilt: 3 * bump(t, 0.3, 1.9),
    }),
    wear: (t) => {
      const held = keys(t, [0.2, 0], [0.55, 1], [1.6, 1], [2, 0]);
      const scribble = shake(t, 0.55, 1.6, 4);

      return { x: held * 6 + 5 * scribble, y: held * 30, turn: held * 0.5 + 0.12 * scribble };
    },
  }),
  bolt: once(1.8, {
    eyes: during(0.4, 0.95, "big"),
    at: (t) => ({
      hop: toss(t, 0.4, 0.75, 10),
      stretch: -0.14 * bump(t, 0.15, 0.4) + 0.12 * bump(t, 0.4, 0.75) + land(t, 0.75),
      tilt: 3 * shake(t, 0.4, 1, 6),
    }),
    wear: (t) => {
      const flash = Math.max(bump(t, 0.36, 0.6), 0.8 * bump(t, 0.66, 0.95));

      return { flex: flash, width: 1 + 0.3 * flash, height: 1 + 0.3 * flash };
    },
  }),
  beret: once(2.6, {
    eyes: judging,
    at: (t) => ({
      tilt: keys(t, [0.2, 0], [0.6, -9], [1.5, -9], [1.8, 0]),
      gazeX: keys(t, [0.2, 0], [0.6, -4], [1, -4], [1.2, 4], [1.5, 4], [1.8, 0]),
      stretch: -0.1 * bump(t, 1.85, 2.1) - 0.08 * bump(t, 2.1, 2.35),
    }),
    wear: (t) => ({
      turn: 0.22 * keys(t, [0.3, 0], [0.8, -1], [1.5, -1], [1.9, 0]),
      x: -3 * bump(t, 0.4, 1.8),
    }),
  }),
  friedEgg: once(2, {
    eyes: during(1.15, 1.7, "happy"),
    at: (t) => ({
      stretch: -0.16 * bump(t, 0.05, 0.3) + 0.12 * bump(t, 0.3, 0.55) + land(t, 1.1),
      gazeY: keys(t, [0.3, 0], [0.45, 6], [1, 6], [1.15, 0]),
    }),
    wear: (t) => ({
      y: -toss(t, 0.3, 1.1, 40),
      height: Math.cos(turn * keys(t, [0.3, 0], [1.1, 1])),
      width: 1 + 0.12 * bump(t, 1.1, 1.3),
    }),
  }),
  flower: once(2.2, {
    eyes: during(0.9, 1.9, "happy"),
    at: (t) => {
      const glance = bump(t, 0.1, 1.8);

      return { tilt: 5 * glance, gazeX: 4 * glance, gazeY: 4 * glance };
    },
    wear: (t) => {
      const bloom = 1 + 0.18 * bump(t, 0.1, 1.8);

      return { turn: turn * 2 * keys(t, [0.1, 0], [1.8, 1]), width: bloom, height: bloom };
    },
  }),
  sprout: once(2.2, {
    eyes: during(0.45, 1.65, "happy"),
    at: (t) => ({
      hop: 11 * keys(t, [0.4, 0], [0.8, 1], [1.4, 1], [1.7, 0]),
      stretch: -0.12 * bump(t, 0.15, 0.42) + land(t, 1.7),
    }),
    wear: (t) => ({
      flex: Math.sin(turn * 5 * t) * Math.max(0, Math.min(1, (t - 0.15) * 5, (1.75 - t) * 5)),
    }),
  }),
  catEars: once(2.2, {
    at: (t) => ({
      gazeX: keys(t, [0.2, 0], [0.35, 5], [0.9, 5], [1.1, -5], [1.6, -5], [1.8, 0]),
      tilt: keys(t, [0.2, 0], [0.4, 3], [0.9, 3], [1.2, -3], [1.6, -3], [1.8, 0]),
    }),
    wear: (t) => ({
      flex: Math.abs(shake(t, 0.35, 0.95, 2.5)) - Math.abs(shake(t, 1.05, 1.65, 2.5)),
    }),
  }),
  stem: once(2.2, {
    eyes: during(0.4, 1.9, "happy"),
    at: (t) => ({ tilt: 12 * shake(t, 0.1, 2.1, 1), lean: -3 * shake(t, 0.1, 2.1, 1) }),
    wear: (t) => ({ flex: 0.7 * Math.abs(shake(t, 0.1, 2.1, 1)) }),
  }),
  scarf: once(2.4, {
    eyes: during(0.5, 1.8, "narrow"),
    at: (t) => {
      const brace = bump(t, 0.1, 2.2);

      return { lean: -6 * brace, tilt: -3 * brace, gazeX: 3 * brace };
    },
    wear: (t) => ({ flex: keys(t, [0.1, 0], [0.5, 1], [1.8, 1], [2.3, 0]) }),
  }),
  bearEars: once(2.6, {
    eyes: during(0.35, 1.75, "closed"),
    at: (t) => ({
      stretch: 0.16 * bump(t, 0.2, 1.7) - 0.1 * bump(t, 1.7, 2.1),
      swell: 0.3 * bump(t, 0.2, 1.7),
      tilt: 4 * bump(t, 0.4, 1.7),
    }),
    wear: (t) => ({ flex: shake(t, 1.75, 2.5, 3) }),
  }),
  bow: once(2, {
    eyes: during(0.5, 1.5, "big"),
    at: (t) => ({
      hop: 9 * keys(t, [0.5, 0], [0.8, 1], [1.2, 1], [1.5, 0]),
      stretch: -0.12 * bump(t, 0.2, 0.5) + land(t, 1.5),
    }),
    wear: (t) => ({ turn: turn * 3 * keys(t, [0.1, 0], [1.7, 1]) }),
  }),
  leaf: once(2.8, {
    eyes: during(2.1, 2.6, "happy"),
    at: (t) => ({
      gazeX: keys(t, [0.2, 0], [0.5, 6], [1.1, 7], [1.4, 0]),
      gazeY: keys(t, [0.2, 0], [0.5, 4], [1.1, -6], [1.4, 0], [1.7, 5], [2.2, 5], [2.5, 0]),
      stretch: -0.08 * bump(t, 1.3, 1.6) + 0.08 * bump(t, 1.6, 2.1),
    }),
    wear: (t) => {
      if (t >= 1.2) {
        const grown = keys(t, [1.5, 0], [2, 1.18], [2.25, 1]);

        return { width: grown, height: grown };
      }

      const drift = shake(t, 0.1, 1.2, 1.4);

      return {
        x: keys(t, [0.1, 0], [1.2, 16]) + 7 * drift,
        y: keys(t, [0.1, 0], [1.2, 58]),
        turn: 0.8 * drift + keys(t, [0.1, 0], [1.2, 0.7]),
        shown: keys(t, [0.8, 1], [1.2, 0]),
      };
    },
  }),
  flame: once(2, {
    eyes: during(0.35, 1.25, "tight"),
    at: (t) => ({
      stretch: -0.12 * bump(t, 0.1, 0.4) + 0.12 * bump(t, 0.4, 1.2),
      swell: 0.25 * bump(t, 0.4, 1.3),
      tilt: 2 * shake(t, 0.4, 1.3, 6),
    }),
    wear: (t) => ({
      flex: keys(t, [0.1, 0], [0.35, -0.6], [0.55, 1.5], [1.1, 1.1], [1.4, -0.5], [1.8, 0]),
    }),
  }),
};
