import { expect, test } from "bun:test";

import { installUrl, isInstalled } from "../src/provider-setup";

test("an agent Chef didn't find links to its install page, and the others don't", () => {
  const url = "https://opencode.ai/docs";

  const agents = [{ installed: false, installUrl: url }, { installed: true, installUrl: url }, {}];

  expect(agents.map(isInstalled)).toEqual([false, true, true]);
  expect(agents.map(installUrl)).toEqual([url, undefined, undefined]);
});
