/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import { replySegments } from "../src/renderer/pages/mission/lib/reply-segments";

const program = 'root = Stack([title])\ntitle = TextContent("Done")';

describe("replySegments", () => {
  test("keeps a reply without an interface as one Markdown segment, unchanged", () => {
    const text = "Intro\n\n```ts\nconst a = 1;\n```\n\n~~~\nraw\n~~~";

    expect(replySegments(text)).toEqual([{ kind: "markdown", text }]);
  });

  test("splits Markdown around each openui-lang fence, in order", () => {
    expect(
      replySegments(
        `Before\n\n\`\`\`openui-lang\n${program}\n\`\`\`\n\nBetween\n\n~~~openui\nroot = Stack([])\n~~~\nAfter`,
      ),
    ).toEqual([
      { kind: "markdown", text: "Before\n" },
      { kind: "ui", code: program, closed: true },
      { kind: "markdown", text: "\nBetween\n" },
      { kind: "ui", code: "root = Stack([])", closed: true },
      { kind: "markdown", text: "After" },
    ]);
  });

  test("leaves an openui-lang fence quoted inside a longer code block as code", () => {
    const text = `\`\`\`\`markdown\n\`\`\`openui-lang\n${program}\n\`\`\`\n\`\`\`\``;

    expect(replySegments(text)).toEqual([{ kind: "markdown", text }]);
  });

  test("streams an unclosed fence as an open interface, and a shorter fence does not close it", () => {
    expect(replySegments(`Here:\n\`\`\`\`openui-lang\n${program}\n\`\`\`\nlabels = []`)).toEqual([
      { kind: "markdown", text: "Here:" },
      { kind: "ui", code: `${program}\n\`\`\`\nlabels = []`, closed: false },
    ]);
  });

  test("treats a tag that only starts with openui, or inline backticks, as Markdown", () => {
    const text = "```openui-langx\nroot = 1\n```\n\n``` openui-lang `inline` ```";

    expect(replySegments(text)).toEqual([{ kind: "markdown", text }]);
  });
});
