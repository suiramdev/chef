/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { markdownChunkStarts } from "../src/renderer/shared/lib/markdown-chunks";
import { ResponseMarkdown } from "../src/renderer/shared/ui/markdown";

const fragment = /<span data-stream-fragment="(\d+)">([^<]*)<\/span>/g;

const unescape = (html: string) =>
  html
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#x27;", "'")
    .replaceAll("&amp;", "&");

function restored(text: string): string {
  return renderToStaticMarkup(createElement(ResponseMarkdown, { text }));
}

function streamed(text: string): string {
  const html = renderToStaticMarkup(createElement(ResponseMarkdown, { text, streaming: true }));

  for (const [, offset, content] of html.matchAll(fragment)) {
    const value = unescape(content ?? "");

    expect(text.slice(Number(offset), Number(offset) + value.length)).toBe(value);
  }

  return html.replace(fragment, "$2");
}

function expectSameRendering(text: string) {
  const chunked = streamed(text);

  if (chunked !== restored(text))
    throw new Error(
      `Chunked rendering differs for ${JSON.stringify(text)} split at ${markdownChunkStarts(text).join(", ")}`,
    );
}

const documents = [
  "# Title\n\nFirst paragraph.\n\nSecond paragraph with `code` and **bold**.\n",
  "Intro\n\n- one\n- two\n\n- loose three\n\nAfter the list.\n\n1. first\n2. second\n\nEnd.",
  "Steps:\n\n1. Run this:\n   ```bash\n   bun install\n\n   bun run lint\n   ```\n2. Then that.\n\nDone.\n\nMore text.",
  "```ts\nconst a = 1;\n\nconst b = 2;\n```\n\nAfter the fence.\n\n~~~\ntilde\n\n```\nstill tilde\n~~~\n\nEnd.",
  "Unterminated:\n\n```js\nlet x;\n\nplain line inside the open fence\n\n# not a heading",
  "Para\n\n    indented code\n\n    more code\n\nBack to text.\n\n> quote\n> more\n\nlazy after quote?\n\nFinal.",
  "| a | b |\n| - | - |\n| 1 | 2 |\n\nText.\n\nSetext\n===\n\nAnother\n---\n\n---\n\n* * *\n\n  indented after break\n\nTail.",
  "See [the docs][docs] first.\n\nMore text.\n\n[docs]: https://example.invalid/docs\n\nEnd.",
  "Footnote[^1] here.\n\nAnother paragraph.\n\n[^1]: The note.\n\nEnd.",
  "Before.\n\n<!-- hidden\n\nstill hidden -->\n\nAfter the comment.\n\n<div>\nblock\n</div>\n\nEnd.",
  "- item\nlazy continuation\n\n  ```\n  code in item\n\n  more\n  ```\n\nAfter.\n\n```\ntop\n\nfence\n```\n\nEnd.",
  "-\n\n  not part of the empty item\n\n  ```\n  fence\n\n  body\n  ```\n\nEnd.\n\nLast.",
  "Text\n2. not a list\n   ```\n   fence\n\n   body\n   ```\n\nEnd.\n\nLast.",
  "- - -\n  ```\n  a\n\n  b\n  ```\n\nEnd.\n\nLast.",
  "Windows\r\n\r\nline endings\r\n\r\n```\r\ncode\r\n\r\nmore\r\n```\r\n\r\nEnd.\r\n",
  "\tTabbed start\n\nNext.\n\n- a\n\n\tb\n\nEnd.",
  "Astral \u{1F469}\u200D\u{1F373} and accents éà.\n\nSecond \u{1F372} paragraph.\n\n- \u{1F345} item\n\nThird.",
  "",
  "\n\n\nLeading blank lines.\n\n\n\nMany blanks.\n\n",
  "-      wide marker gap\n  ```\n  x\n\nPara.\n\n```\ncode\n\ncode\n```\n\nEnd.",
  "- a\n  - b\n    ```\n    code\n  text\n    ```\n\n\nAfter.\n\nLast.",
  "* bullet\n  continuation\n   ```sh\n\n\n\\- escaped\n\n\n***\n",
  "- - -\n\n  ```\ncode\n\ncode\n\nstill code\n",
  "Title\n-\n  ```\ncode\n\ncode\n\nstill code\n",
];

describe("a streamed reply renders like the same text restored from history", () => {
  for (const [index, document] of documents.entries())
    test(`document ${index}, at every length it streams through`, () => {
      for (let length = 0; length <= document.length; length++)
        expectSameRendering(document.slice(0, length));
    });

  test("random documents built from block-level edge cases", () => {
    const lines = [
      ...Array.from({ length: 24 }, () => ""),
      ...Array.from({ length: 8 }, (_, index) => `Paragraph ${index} with some prose.`),
      "Plain paragraph text.",
      "Another line of prose with `code`.",
      "# Heading",
      "## Second heading",
      "- bullet",
      "- bullet with **bold**",
      "* star bullet",
      "+ plus bullet",
      "-",
      "1. ordered",
      "2. second ordered",
      "7) seventh",
      "  - nested bullet",
      "    - deep bullet",
      "  continuation in item",
      "   three spaces",
      "    four spaces",
      "      six spaces",
      "```",
      "```js",
      "  ```",
      "   ```sh",
      "    ```",
      "~~~",
      "~~~~",
      "````",
      "> quote",
      "> - quoted bullet",
      "> ```",
      "---",
      "- - -",
      "***",
      "===",
      "| a | b |",
      "| - | - |",
      "const value = 1;",
      "[label](https://example.invalid)",
      "Text ending a paragraph\\",
      "\\- escaped",
      "1986\\. A great year",
      "term",
      ": not a definition list",
    ];

    let seed = 20261110;
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);

      value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;

      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };

    const runs = Number(process.env.CHEF_MARKDOWN_FUZZ_RUNS ?? 2000);
    let split = 0;

    for (let run = 0; run < runs; run++) {
      const document = Array.from(
        { length: 4 + Math.floor(random() * 20) },
        () => lines[Math.floor(random() * lines.length)]!,
      ).join("\n");

      split += markdownChunkStarts(document).length - 1;
      expectSameRendering(document);
    }

    expect(split).toBeGreaterThan(runs / 2);
  }, 120_000);
});

describe("chunk boundaries", () => {
  test("paragraphs, fences and lists become separate chunks", () => {
    const text = "Intro.\n\n```ts\nconst a = 1;\n\nconst b = 2;\n```\n\n- one\n\n- two\n\nOutro.";

    expect(markdownChunkStarts(text).map((start) => text.slice(start).split("\n")[0])).toEqual([
      "Intro.",
      "```ts",
      "Outro.",
    ]);
  });

  test("earlier boundaries stay where they are while the text grows", () => {
    const text = "One.\n\nTwo.\n\n```\ncode\n\ncode\n```\n\nThree.\n\nFour.";
    const final = markdownChunkStarts(text);

    for (let length = 0; length <= text.length; length++) {
      const starts = markdownChunkStarts(text.slice(0, length));

      expect(final.slice(0, starts.length - 1)).toEqual(starts.slice(0, -1));
    }
  });
});
