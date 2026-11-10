/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import { reuseEqual } from "../src/renderer/shared/lib/reuse-equal";

test("an equal value keeps the previous identity at every depth", () => {
  const previous = {
    missions: [{ id: "a", name: "Soup", workspaces: [{ branch: "main" }] }],
    activity: [],
    revision: 1,
  };

  const next = {
    missions: [{ id: "a", name: "Soup", workspaces: [{ branch: "main" }] }],
    activity: [],
    revision: 2,
  };

  const shared = reuseEqual(previous, next);

  expect(shared).toEqual(next);
  expect(shared).not.toBe(previous);
  expect(shared.missions).toBe(previous.missions);
  expect(shared.activity).toBe(previous.activity);
  expect(reuseEqual(previous, structuredClone(previous))).toBe(previous);
});

test("only the changed branch gets a new identity", () => {
  const previous = [
    { id: "a", text: "kept", steps: [{ kind: "tool", callId: "1" }] },
    { id: "b", text: "grow", steps: [] },
  ];

  const next = [
    { id: "a", text: "kept", steps: [{ kind: "tool", callId: "1" }] },
    { id: "b", text: "growing", steps: [] },
  ];

  const shared = reuseEqual(previous, next);

  expect(shared).toEqual(next);
  expect(shared[0]).toBe(previous[0]);
  expect(shared[1]).not.toBe(previous[1]);
  expect(shared[1]!.steps).toBe(previous[1]!.steps);
});

test("entries that move or follow an insertion are matched by id", () => {
  const previous = [
    { id: "a", text: "first" },
    { id: "b", text: "second" },
  ];

  const next = [
    { id: "new", text: "inserted" },
    { id: "b", text: "second" },
    { id: "a", text: "first" },
  ];

  const shared = reuseEqual(previous, next);

  expect(shared).toEqual(next);
  expect(shared[1]).toBe(previous[1]);
  expect(shared[2]).toBe(previous[0]);
});

test("a removed, added or explicitly undefined key is a change", () => {
  const previous: { id: string; error?: string | undefined; done?: boolean } = { id: "a" };

  expect(reuseEqual(previous, { id: "a", error: undefined })).not.toBe(previous);
  expect(reuseEqual({ id: "a", done: true }, previous)).toEqual({ id: "a" });
  expect(reuseEqual(["a", "b"], ["a"])).toEqual(["a"]);
  expect(reuseEqual({ value: null }, { value: 0 })).toEqual({ value: 0 });
  expect(reuseEqual([], {})).toEqual({});
});
