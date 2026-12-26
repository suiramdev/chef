import { expect, test } from "bun:test";

import { scanCode } from "../src/scan";
import { targetStatus } from "../src/targets";

test("overrides are found in minified code, in constants and behind escapes", () => {
  const code = String.raw`let r=/['"]/;var a="desktop:app/A#A@1c9e4f";e.component(a,b);e.press("desktop:app/B#B/Button[Don\u2019t]",x);e.function('daemon:c/d#D.run',g),e.operation("mission.start",f);t("see desktop:app/x#y")`;

  expect(scanCode(code)).toEqual({
    targets: [
      { target: "desktop:app/A#A@1c9e4f", call: null },
      { target: "desktop:app/B#B/Button[Don’t]", call: "press" },
      { target: "daemon:c/d#D.run", call: "function" },
      { target: "mission.start", call: "operation" },
    ],
    unreadable: [],
  });
});

test("an address put together while the plug-in runs is reported, not guessed", () => {
  expect(scanCode("e.press(`desktop:app/A#${name}`, x)")).toEqual({
    targets: [],
    unreadable: ["desktop:app/A#${name}"],
  });
});

test("a target works while its part exists, unchanged and unambiguous", () => {
  const addresses = { "a#A": "111111", "a#A/b[Go]": "222222", "a#A/b[Go]~2": "333333" };

  expect(targetStatus("a#A", addresses)).toBe("on");
  expect(targetStatus("a#A@111111", addresses, "function")).toBe("on");
  expect(targetStatus("a#A@999999", addresses)).toBe("changed");
  expect(targetStatus("a#A", addresses, "element")).toBe("missing");
  expect(targetStatus("a#B", addresses)).toBe("missing");
  expect(targetStatus("a#A/b[Go]", addresses)).toBe("changed");
  expect(targetStatus("a#A/b[Go]@222222", addresses, "element")).toBe("on");
});
