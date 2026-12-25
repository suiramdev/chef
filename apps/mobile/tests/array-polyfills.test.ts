/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import { toReversed, toSorted } from "../src/lib/array-polyfills";

test("the array copies match the engine's own and leave the original alone", () => {
  const items = [3, 10, 2];
  const byValue = (left: number, right: number) => left - right;

  expect(toSorted.call(items, undefined)).toEqual(items.toSorted());
  expect(toSorted.call(items, (left, right) => Number(left) - Number(right))).toEqual(
    items.toSorted(byValue),
  );

  expect(toReversed.call(items)).toEqual(items.toReversed());
  expect(items).toEqual([3, 10, 2]);
});
