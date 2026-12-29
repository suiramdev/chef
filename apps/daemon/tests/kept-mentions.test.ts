import { expect, test } from "bun:test";

import type { PromptMention } from "@chef/domain";

import { keptMentions } from "../src/threads/kept-mentions";

const target = {
  type: "repository",
  repositoryId: "00000000-0000-4000-8000-000000000001",
} as const;

const labels = (text: string, mentions: ReadonlyArray<PromptMention>) =>
  mentions.map(({ start, end }) => `${start}:${text.slice(start, end)}`);

test("mentions follow their text in a changed message, and go when it does", () => {
  const before = "Fix @rice, then @peas and @rice";
  const mentions = [
    { start: 4, end: 9, target },
    { start: 16, end: 21, target },
    { start: 26, end: 31, target },
  ];

  const kept = (after: string) => labels(after, keptMentions(mentions, before, after));

  expect(kept(before)).toEqual(["4:@rice", "16:@peas", "26:@rice"]);
  expect(kept(`Please: ${before}`)).toEqual(["12:@rice", "24:@peas", "34:@rice"]);
  expect(kept("Fix @rice and @rice")).toEqual(["4:@rice", "14:@rice"]);
  expect(kept("Fix nothing")).toEqual([]);
});
