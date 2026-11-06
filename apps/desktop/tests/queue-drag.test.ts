/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import { dropMarker, slotIndex } from "../src/renderer/pages/mission/model/use-queue-drag";

const ids = ["a", "b", "c", "d"];

describe("queued message drop position", () => {
  test("the gaps around the dragged row keep it in place", () => {
    expect(slotIndex(2, 2)).toBe(2);
    expect(slotIndex(2, 3)).toBe(2);
    expect(dropMarker(ids, "c", 2)).toBeUndefined();
  });

  test("dropping above the first row moves the message to the top", () => {
    expect(slotIndex(2, 0)).toBe(0);
    expect(dropMarker(ids, "c", 0)).toEqual({ id: "a", edge: "before" });
  });

  test("dropping below the last row moves the message to the bottom", () => {
    expect(slotIndex(0, ids.length)).toBe(3);
    expect(dropMarker(ids, "a", 3)).toEqual({ id: "d", edge: "after" });
  });

  test("an unknown message has no drop marker", () => {
    expect(dropMarker(ids, "missing", 0)).toBeUndefined();
    expect(dropMarker(ids, "a", 9)).toBeUndefined();
  });
});
