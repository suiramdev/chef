/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import {
  flowLayout,
  type Box,
  type FlowDirection,
} from "../src/renderer/pages/contributions/lib/flow-layout";

const node = (id: string, label = id) => ({ id, label, detail: null });
const edge = (from: string, to: string, label: string | null = null) => ({ from, to, label });

const nodes = [
  node("read", "Read the saved choice"),
  node("known", "Is it a theme we know?"),
  node("saved", "Use the saved choice"),
  node("system", "Use System"),
  node("page", "The page"),
];

const edges = [
  edge("read", "known"),
  edge("known", "saved", "Yes"),
  edge("known", "system", "No, or empty"),
  edge("saved", "page"),
  edge("system", "page"),
  edge("read", "page", "On a reload"),
  edge("page", "read", "When it changes"),
  edge("system", "system", "Again"),
];

const overlap = (left: Box, right: Box) =>
  left.x < right.x + right.width &&
  right.x < left.x + left.width &&
  left.y < right.y + right.height &&
  right.y < left.y + left.height;

const within = (box: Box, width: number, height: number) =>
  box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height;

for (const direction of ["across", "down"] satisfies FlowDirection[])
  test(`a flow drawn ${direction} keeps every box apart and inside, even with loops`, () => {
    const layout = flowLayout(nodes, edges, direction);
    const boxes = [...layout.boxes.values()];

    expect(boxes).toHaveLength(nodes.length);
    expect(layout.edges).toHaveLength(edges.length);

    for (const [index, box] of boxes.entries()) {
      expect(within(box, layout.width, layout.height)).toBe(true);
      expect(boxes.slice(index + 1).some((other) => overlap(box, other))).toBe(false);
    }

    for (const { path, label, edge: drawn } of layout.edges) {
      expect(path).toMatch(/^M [\d.]+ [\d.]+( L [\d.]+ [\d.]+){3,}$/);

      if (drawn.label === null) continue;

      expect(label && within(label, layout.width, layout.height)).toBe(true);
      expect(boxes.some((box) => label && overlap(box, label))).toBe(false);
    }
  });

test("the label of a loop stays clear of the boxes beside it", () => {
  const layout = flowLayout(
    [node("import"), node("clear"), node("keep"), node("use")],
    [
      edge("import", "clear"),
      edge("import", "keep"),
      edge("clear", "use"),
      edge("keep", "use"),
      edge("use", "import", "On a reload"),
    ],
    "down",
  );

  const label = layout.edges.at(-1)?.label;

  expect(label).toBeTruthy();
  expect([...layout.boxes.values()].some((box) => label && overlap(box, label))).toBe(false);
});
