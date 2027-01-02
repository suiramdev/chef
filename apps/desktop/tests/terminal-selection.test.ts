import { expect, test } from "bun:test";

import {
  terminalCodeBlock,
  terminalSelectionLimit,
  withCodeBlock,
} from "../src/renderer/pages/mission/lib/terminal-selection";

test("a selection becomes plain text without trailing spaces or control characters", () => {
  expect(terminalCodeBlock("\r\n  error: no\u00a0jam   \r\n\r\n\tat\u0007 shelf\t \r\n")).toBe(
    "```\n  error: no jam\n\n\tat shelf\n```\n",
  );
});

test("the fence is longer than any run of backticks in the selection", () => {
  expect(terminalCodeBlock("```ts\nconst a = `b`;\n```")).toBe(
    "````\n```ts\nconst a = `b`;\n```\n````\n",
  );
});

test("a selection at the limit is whole, and past it keeps its end and says so", () => {
  const whole = "a".repeat(terminalSelectionLimit);

  expect(terminalCodeBlock(whole)).toBe(`\`\`\`\n${whole}\n\`\`\`\n`);

  expect(terminalCodeBlock(`start${"a".repeat(terminalSelectionLimit - 3)}end`)).toBe(
    `\`\`\`\n[Cut to the last 20,000 characters of the selection]\n${"a".repeat(terminalSelectionLimit - 3)}end\n\`\`\`\n`,
  );
});

test("a cut never leaves half a character", () => {
  const block = terminalCodeBlock(`\u{1f353}${"a".repeat(terminalSelectionLimit - 1)}`);

  expect(block.isWellFormed()).toBe(true);
});

test("the block goes after what is written, on its own paragraph", () => {
  expect(withCodeBlock("", "B")).toBe("B");
  expect(withCodeBlock("Fix this", "B")).toBe("Fix this\n\nB");
  expect(withCodeBlock("Fix this\n", "B")).toBe("Fix this\n\nB");
  expect(withCodeBlock("Fix this\n\n", "B")).toBe("Fix this\n\nB");
});
