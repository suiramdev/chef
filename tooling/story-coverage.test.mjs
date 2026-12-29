import { expect, test } from "bun:test";

import { checkCoverage, uncovered } from "./story-coverage.mjs";

const source = { from: "apps/desktop/src/renderer", stories: "apps/desktop/stories" };
const row = "apps/desktop/src/renderer/shared/ui/Row.tsx";
const missing = (...present) => uncovered([row], source, (file) => present.includes(file));

test("a component without a story is reported", () => {
  expect(missing()).toEqual([row]);
  expect(checkCoverage([row], {})).toEqual([`${row}: no story`]);
});

test("a story at the mirrored path covers it", () => {
  expect(missing("apps/desktop/stories/shared/ui/Row.stories.tsx")).toEqual([]);
});

test("a view covers its container only once the view has a story", () => {
  const view = "apps/desktop/src/renderer/shared/ui/RowView.tsx";

  expect(missing(view)).toEqual([row]);
  expect(missing(view, "apps/desktop/stories/shared/ui/RowView.stories.tsx")).toEqual([]);
});

test("an exemption needs a reason and a file to exempt", () => {
  expect(checkCoverage([row], { [row]: "Shows nothing." })).toEqual([]);
  expect(checkCoverage([row], { [row]: "" })).toHaveLength(1);
  expect(checkCoverage([], { [row]: "Shows nothing." })).toHaveLength(1);
});

test("a mobile route is covered by the view of its screen", () => {
  const screens = "apps/mobile/src/screens/drafts/draftId-view.tsx";
  const story = "apps/mobile/stories/screens/drafts/draftId-view.stories.tsx";
  const mobile = { from: "apps/mobile/src", stories: "apps/mobile/stories" };
  const routes = ["apps/mobile/src/app/drafts/[draftId].tsx"];

  expect(uncovered(routes, mobile, () => false)).toEqual(routes);
  expect(uncovered(routes, mobile, (file) => file === screens || file === story)).toEqual([]);
});
