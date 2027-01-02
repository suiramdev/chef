import type { AgentAvatarId } from "@chef/domain";

import { lookOf } from "./cast";
import { type AgentMood, lasting, reaction } from "./moods";
import {
  type Eyes,
  type Move,
  type MoveName,
  moves,
  type Pose,
  type Puffs,
  rest,
  type Sign,
  smooth,
  wave,
  type Worn,
  worn,
} from "./moves";
import { signatures } from "./signatures";

export interface Moment {
  readonly avatar: AgentAvatarId;
  readonly pose: Readonly<Pose>;
  readonly eyes: Eyes;
  readonly sign: Sign | undefined;
  readonly time: number;
  readonly clock: number;
  readonly runsOnCuff: boolean;
  readonly puffs: Puffs;
  readonly worn: Readonly<Worn>;
  readonly wobble: number;
  readonly trail: number;
}

type Playing = MoveName | "signature";

const blendSeconds = 0.22;
const napAfterSeconds = 180;
const treatEvery = 3;
const springSteps = 3;

const springs = {
  lean: { stiffness: 210, damping: 13 },
  stretch: { stiffness: 260, damping: 15 },
  sway: { stiffness: 190, damping: 11 },
  bob: { stiffness: 420, damping: 17 },
} as const;

const immediate: ReadonlySet<keyof Pose> = new Set(["blink"]);

// SAFETY: rest is a literal Pose, so its own keys are exactly the keys of Pose.
const poseKeys = Object.keys(rest) as ReadonlyArray<keyof Pose>;

// SAFETY: worn is a literal Worn, so its own keys are exactly the keys of Worn.
const wornKeys = Object.keys(worn) as ReadonlyArray<keyof Worn>;

const restingOrbit = 0.6;

const between = (value: number, least: number, most: number) =>
  Math.min(most, Math.max(least, value));

const sameAngle = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

const swelling = (swell: number, time: number): Puffs => {
  const puff = (index: number) => swell * 1.6 * Math.max(0, wave(time, 1.2, -index * 0.27));

  return [puff(0), puff(1), puff(2)];
};

export const posing = (avatar: AgentAvatarId): Moment => ({
  avatar,
  pose: rest,
  eyes: "own",
  sign: undefined,
  time: 0,
  clock: 0,
  runsOnCuff: false,
  puffs: [0, 0, 0],
  worn: { ...worn, orbit: restingOrbit },
  wobble: 0,
  trail: 0,
});

export class Figure {
  private move: Playing;
  private next: Playing | null = null;
  private startedAt: number;
  private restingSince: number;
  private blend = 1;
  private pose: Pose = { ...rest };
  private from: Pose = { ...rest };
  private worn: Worn = { ...worn };
  private wornFrom: Worn = { ...worn };

  private readonly swings = {
    lean: { value: 0, velocity: 0 },
    stretch: { value: 0, velocity: 0 },
    sway: { value: 0, velocity: 0 },
    bob: { value: 0, velocity: 0 },
  };

  constructor(
    public avatar: AgentAvatarId,
    private mood: AgentMood,
    now: number,
  ) {
    this.restingSince = now;
    this.move = lasting[mood];
    this.startedAt = this.playing.loops ? now : now - this.playing.length;
  }

  private get playing(): Move {
    return this.move === "signature" ? signatures[lookOf(this.avatar).accessory] : moves[this.move];
  }

  get resting(): boolean {
    return this.move === "idle" || this.move === "sleep";
  }

  feel(mood: AgentMood, now: number) {
    if (mood === this.mood) return;
    const first = reaction(this.mood, mood);

    this.mood = mood;
    this.restingSince = now;

    if (first) this.perform(first, lasting[mood], now);
    else this.perform(lasting[mood], null, now);
  }

  greet(now: number) {
    if (!this.resting) return;
    this.restingSince = now;
    this.perform("greet", "idle", now);
  }

  wear(avatar: AgentAvatarId, now: number) {
    const changed = lookOf(avatar).accessory !== lookOf(this.avatar).accessory;

    this.avatar = avatar;

    if (!changed) return;
    this.restingSince = now;
    this.perform("dress", lasting[this.mood], now);
    this.worn = { ...worn, ...moves.dress.wear?.(0) };
    this.wornFrom = { ...this.worn };
  }

  advance(now: number, elapsed: number): Moment {
    const time = this.timeAt(now);
    const move = this.playing;
    const target = { ...rest, ...move.at(time) };
    const wearing = { ...worn, ...move.wear?.(time) };

    this.blend = Math.min(1, this.blend + elapsed / blendSeconds);
    const mix = smooth(this.blend);

    for (const key of poseKeys)
      this.pose[key] = immediate.has(key)
        ? target[key]
        : this.from[key] + (target[key] - this.from[key]) * mix;

    for (const key of wornKeys)
      this.worn[key] = this.wornFrom[key] + (wearing[key] - this.wornFrom[key]) * mix;

    const pose = {
      ...this.pose,
      lean: this.swung("lean", this.pose.lean, elapsed),
      stretch: this.swung("stretch", this.pose.stretch, elapsed),
    };

    const turned = ((pose.tilt + pose.lean * 0.6) * Math.PI) / 180;

    return {
      avatar: this.avatar,
      pose,
      eyes: move.eyes?.(time) ?? "own",
      sign: move.sign,
      time,
      clock: now,
      runsOnCuff: move.runsOnCuff ?? false,
      puffs: move.puffs?.(time) ?? swelling(pose.swell, time),
      worn: { ...this.worn },
      wobble: between((this.swung("sway", turned, elapsed) - turned) * 2, -0.5, 0.5),
      trail: between((this.swung("bob", pose.hop, elapsed) - pose.hop) * 0.8, -3, 9),
    };
  }

  private perform(move: Playing, next: Playing | null, now: number) {
    this.move = move;
    this.next = next;
    this.startedAt = now;
    this.from = { ...this.pose };
    this.wornFrom = {
      ...this.worn,
      turn: sameAngle(this.worn.turn),
      orbit: sameAngle(this.worn.orbit),
    };

    this.blend = 0;
  }

  private timeAt(now: number): number {
    const { length, loops } = this.playing;
    const time = Math.max(0, now - this.startedAt);

    if (!loops) {
      if (time < length || this.next === null) return Math.min(time, length);
      this.perform(this.next, null, now);

      return 0;
    }

    if (this.move === "idle" && now - this.restingSince > napAfterSeconds) {
      this.perform("sleep", null, now);

      return 0;
    }

    if (this.move === "idle" && time >= length * treatEvery) {
      this.perform("signature", "idle", now);

      return 0;
    }

    return time % length;
  }

  private swung(name: keyof typeof springs, target: number, elapsed: number): number {
    const step = elapsed / springSteps;
    const swing = this.swings[name];
    const { stiffness, damping } = springs[name];

    for (let index = 0; index < springSteps; index++) {
      swing.velocity += ((target - swing.value) * stiffness - swing.velocity * damping) * step;
      swing.value += swing.velocity * step;
    }

    return swing.value;
  }
}
