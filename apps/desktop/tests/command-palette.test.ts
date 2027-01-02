/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import { matchingEntries, paletteGroupLimit } from "../src/renderer/app/command-palette";

const entries = [
  { id: "stock", label: "Stock shelves", detail: "Pantry" },
  { id: "menu", label: "Write menu", detail: "Kitchen", keywords: "dinner" },
  { id: "pantry", label: "Paint the pantry", detail: "House" },
];

const found = (query: string) => matchingEntries(entries, query).map((entry) => entry.id);

test("an entry matches on its name, its detail and its keywords, in any word order", () => {
  expect(found("PANTRY shelves")).toEqual(["stock"]);
  expect(found("dinner")).toEqual(["menu"]);
  expect(found("shelves kitchen")).toEqual([]);
});

test("entries matching by name come before the others, which keep their order", () => {
  expect(found("pantry")).toEqual(["pantry", "stock"]);
  expect(found("  ")).toEqual(["stock", "menu", "pantry"]);
});

test("a long list is cut to the group limit after the best matches are found", () => {
  const many = Array.from({ length: 500 }, (_, index) => ({
    id: `${index}`,
    label: index === 499 ? "Pantry" : `Mission ${index}`,
    detail: "Pantry",
  }));

  const matches = matchingEntries(many, "pantry");

  expect(matches).toHaveLength(paletteGroupLimit);
  expect(matches[0]?.id).toBe("499");
});
