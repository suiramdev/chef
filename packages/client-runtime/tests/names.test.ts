import { expect, test } from "bun:test";

import { listNames } from "../src/names";

test("names read as a sentence, whatever their number", () => {
  const conjunction = new Intl.ListFormat("en", { type: "conjunction" });

  for (const names of [[], ["ada"], ["ada", "grace"], ["ada", "grace", "alan"]])
    expect(listNames(names)).toBe(conjunction.format(names));
});
