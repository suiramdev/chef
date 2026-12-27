import { expect, test } from "bun:test";

import { embedPlaceholder } from "../src/embed-placeholder";

test("an embed that can't be drawn names itself a file unless it looks like an image", () => {
  expect(embedPlaceholder("/tmp/demo.webm", "Demo")).toBe("[File: Demo]");
  expect(embedPlaceholder("/tmp/shot.PNG", "Shot")).toBe("[Image: Shot]");
  expect(embedPlaceholder("")).toBe("[Image]");
});
