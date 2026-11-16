/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import { activityPeriod } from "../src/renderer/shared/lib/relative-time";

test("activity periods follow local calendar days, not elapsed hours", () => {
  const now = new Date(2026, 10, 16, 0, 30).getTime();
  const at = (...date: [number, number, number, number?]) =>
    new Date(date[0], date[1], date[2], date[3] ?? 12).toISOString();

  expect(activityPeriod(at(2026, 10, 16, 0), now)).toBe("Today");
  expect(activityPeriod(at(2026, 10, 15, 23), now)).toBe("Yesterday");
  expect(activityPeriod(at(2026, 10, 9), now)).toBe("Previous 7 days");
  expect(activityPeriod(at(2026, 10, 8), now)).toBe("Previous 30 days");
  expect(activityPeriod(at(2026, 9, 17), now)).toBe("Previous 30 days");
  expect(activityPeriod(at(2026, 9, 16), now)).toBe("Older");
  expect(activityPeriod(at(2026, 10, 16, 23), now)).toBe("Today");
});
