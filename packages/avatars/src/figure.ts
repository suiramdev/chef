import type { AgentAvatarId } from "@chef/domain";

import { type AgentMood, lasting, reaction } from "./moods";
import { type Eyes, type MoveName, moves, type Pose, rest, type Sign, smooth } from "./moves";

export interface Moment {
  readonly avatar: AgentAvatarId;
  readonly pose: Readonly<Pose>;
  readonly eyes: Eyes;
  readonly sign: Sign | undefined;
  readonly time: number;
  readonly runsOnCuff: boolean;
}

const blendSeconds = 0.22;
const napAfterSeconds = 180;
const treatEvery = 3;
const springSteps = 3;

const springs = {
  lean: { stiffness: 210, damping: 13 },
  stretch: { stiffness: 260, damping: 15 },
} as const;

const loose = ["lean", "stretch"] as const;
const immediate: ReadonlySet<keyof Pose> = new Set(["blink", "hatSpin"]);

// SAFETY: rest is a literal Pose, so its own keys are exactly the keys of Pose.
const poseKeys = Object.keys(rest) as ReadonlyArray<keyof Pose>;

export const posing = (avatar: AgentAvatarId): Moment => ({
  avatar,
  pose: rest,
  eyes: "own",
  sign: undefined,
  time: 0,
  runsOnCuff: false,
});

export class Figure {
  private move: MoveName;
  private next: MoveName | null = null;
  private startedAt: number;
  private restingSince: number;
  private blend = 1;
  private pose: Pose = { ...rest };
  private from: Pose = { ...rest };

  private readonly swings = {
    lean: { value: 0, velocity: 0 },
    stretch: { value: 0, velocity: 0 },
  };

  constructor(
    public avatar: AgentAvatarId,
    private mood: AgentMood,
    now: number,
  ) {
    this.restingSince = now;
    this.move = lasting[mood];
    this.startedAt = moves[this.move].loops ? now : now - moves[this.move].length;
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

  arrive(now: number) {
    this.perform("arrive", lasting[this.mood], now);
    this.blend = 1;
  }

  advance(now: number, elapsed: number): Moment {
    const time = this.timeAt(now);
    const move = moves[this.move];
    const target = { ...rest, ...move.at(time) };

    this.blend = Math.min(1, this.blend + elapsed / blendSeconds);
    const mix = smooth(this.blend);

    for (const key of poseKeys)
      this.pose[key] = immediate.has(key)
        ? target[key]
        : this.from[key] + (target[key] - this.from[key]) * mix;

    return {
      avatar: this.avatar,
      pose: { ...this.pose, ...this.swung(elapsed) },
      eyes: move.eyes?.(time) ?? "own",
      sign: move.sign,
      time,
      runsOnCuff: move.runsOnCuff ?? false,
    };
  }

  private perform(move: MoveName, next: MoveName | null, now: number) {
    this.move = move;
    this.next = next;
    this.startedAt = now;
    this.from = { ...this.pose };
    this.blend = 0;
  }

  private timeAt(now: number): number {
    const { length, loops } = moves[this.move];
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
      this.perform("flip", "idle", now);

      return 0;
    }

    return time % length;
  }

  private swung(elapsed: number): Pick<Pose, (typeof loose)[number]> {
    const step = elapsed / springSteps;

    for (const key of loose) {
      const swing = this.swings[key];
      const { stiffness, damping } = springs[key];

      for (let index = 0; index < springSteps; index++) {
        swing.velocity +=
          ((this.pose[key] - swing.value) * stiffness - swing.velocity * damping) * step;

        swing.value += swing.velocity * step;
      }
    }

    return { lean: this.swings.lean.value, stretch: this.swings.stretch.value };
  }
}
