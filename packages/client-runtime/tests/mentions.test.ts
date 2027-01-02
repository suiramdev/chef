/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import { payloadOf, sentMention } from "../src/mentions";

test("a mention of no agent in particular reads Agent and keeps the text and target it was sent with", () => {
  const mention = sentMention({ type: "assistant" }, "@Chef", []);

  expect(mention.label).toBe("Agent");
  expect(mention.title).toBeUndefined();
  expect(mention.text).toBe("@Chef");
  expect(payloadOf(mention).target).toEqual({ type: "assistant" });
});
