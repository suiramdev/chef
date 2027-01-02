/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import { reaction } from "../src/moods";
import { type Move, moves, rest, worn } from "../src/moves";
import { signatures } from "../src/signatures";

const wholeTurns: ReadonlySet<string> = new Set(["turn", "orbit"]);

const everyMove: ReadonlyArray<readonly [string, Move]> = [
  ...Object.entries(moves),
  ...Object.entries(signatures).map(([name, move]) => [`${name} signature`, move] as const),
];

const jointsAt = (move: Move, time: number): ReadonlyArray<readonly [string, number]> =>
  Object.entries({ ...rest, ...move.at(time), ...worn, ...move.wear?.(time) });

const restJoints: ReadonlyArray<readonly [string, number]> = Object.entries({ ...rest, ...worn });

function expectSame(
  one: ReadonlyArray<readonly [string, number]>,
  other: ReadonlyArray<readonly [string, number]>,
) {
  const values = new Map(other);

  for (const [joint, value] of one) {
    const gap = Math.abs(value - values.get(joint)!);
    const turns = gap / (Math.PI * 2);

    expect(wholeTurns.has(joint) ? Math.abs(turns - Math.round(turns)) : gap, joint).toBeLessThan(
      0.02,
    );
  }
}

for (const [name, move] of everyMove.filter(([, item]) => item.loops))
  test(`${name} ends where it starts, so the loop has no jump`, () => {
    expectSame(jointsAt(move, 0), jointsAt(move, move.length));
  });

for (const [name, move] of everyMove.filter(([item, { loops }]) => !loops && item !== "fail"))
  test(`${name} brings the avatar back to rest`, () => {
    expectSame(jointsAt(move, move.length), restJoints);

    expect(move.eyes?.(move.length) ?? "own").toBe("own");
  });

test("an agent celebrates only after working, and nods only when it starts", () => {
  expect(reaction("working", "finished")).toBe("done");
  expect(reaction("idle", "finished")).toBeNull();
  expect(reaction("finished", "thinking")).toBe("nod");
  expect(reaction("thinking", "working")).toBeNull();
  expect(reaction("working", "news")).toBe("perk");
});
