import { expect, test } from "bun:test";

import { installUrl, isInstalled, suggestedFirst } from "../src/provider-setup";

test("an agent Chef didn't find links to its install page, and the others don't", () => {
  const url = "https://opencode.ai/docs";

  const agents = [{ installed: false, installUrl: url }, { installed: true, installUrl: url }, {}];

  expect(agents.map(isInstalled)).toEqual([false, true, true]);
  expect(agents.map(installUrl)).toEqual([url, undefined, undefined]);
});

test("installed agents come first, and less common ones that are missing are folded away", () => {
  const { shown, more } = suggestedFirst([
    { id: "claude", installed: false },
    { id: "pi", installed: true },
    { id: "junie", installed: false },
  ]);

  expect(shown.map(({ id }) => id)).toEqual(["pi", "claude"]);
  expect(more.map(({ id }) => id)).toEqual(["junie"]);
});
