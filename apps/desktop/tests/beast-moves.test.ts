/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import { reaction } from "../src/renderer/shared/lib/beasts/moods";
import { type MoveName, moves, type Pose, rest } from "../src/renderer/shared/lib/beasts/moves";

const names = Object.keys(moves).filter((name): name is MoveName => name in moves);
const joints = Object.keys(rest).filter((name): name is keyof Pose => name in rest);
const wholeTurns: ReadonlySet<keyof Pose> = new Set(["spin", "hatSpin", "step"]);
const unseenAtRest: ReadonlySet<keyof Pose> = new Set(["burst", "step"]);

const poseAt = (name: MoveName, time: number): Pose => ({ ...rest, ...moves[name].at(time) });

for (const name of names.filter((item) => moves[item].loops))
  test(`${name} ends where it starts, so the loop has no jump`, () => {
    const start = poseAt(name, 0);
    const end = poseAt(name, moves[name].length);

    for (const joint of joints) {
      const gap = Math.abs(end[joint] - start[joint]);
      const jump = wholeTurns.has(joint) ? Math.abs(gap - Math.round(gap)) : gap;

      expect(jump, joint).toBeLessThan(0.02);
    }
  });

for (const name of names.filter((item) => !moves[item].loops && item !== "fail"))
  test(`${name} brings the beast back to rest`, () => {
    const end = poseAt(name, moves[name].length);

    for (const joint of joints.filter((item) => !unseenAtRest.has(item))) {
      const gap = Math.abs(end[joint] - rest[joint]);

      expect(wholeTurns.has(joint) ? gap % 1 : gap, joint).toBeLessThan(0.02);
    }

    expect(moves[name].eyes?.(moves[name].length) ?? "own").toBe("own");
  });

test("an agent celebrates only after working, and nods only when it starts", () => {
  expect(reaction("working", "finished")).toBe("done");
  expect(reaction("idle", "finished")).toBeNull();
  expect(reaction("finished", "thinking")).toBe("nod");
  expect(reaction("thinking", "working")).toBeNull();
  expect(reaction("working", "news")).toBe("perk");
});
