import { expect, test } from "bun:test";

import { editPrompt, insertMention, mentionQuery, type Prompt, trimmed } from "../src/model/prompt";

const pi = { type: "pi" } as const;

const withLead = (): Prompt =>
  insertMention({ text: "Ask @le", mentions: [] }, { start: 4, end: 7 }, "@Lead", pi);

const said = ({ text, mentions }: Prompt) =>
  mentions.map(({ start, end }) => text.slice(start, end));

test("a mention keeps pointing at its words while the prompt around it changes", () => {
  const before = editPrompt(withLead(), "Please ask @Lead ");

  expect(said(before)).toEqual(["@Lead"]);
  expect(said(editPrompt(before, "Please ask @Lead to plan it"))).toEqual(["@Lead"]);
});

test("editing inside a mention turns it back into text", () => {
  expect(editPrompt(withLead(), "Ask @Lad ").mentions).toEqual([]);
});

test("only a marker that starts a word asks for a mention", () => {
  const at = (text: string) => mentionQuery({ text, mentions: [] }, text.length);

  expect(at("Look at @the")).toMatchObject({ trigger: "@", query: "the", start: 8 });
  expect(at("mail maya@the")).toBeNull();
  expect(at("Fix !11")).toMatchObject({ trigger: "!", query: "11" });
});

test("trimming a prompt moves its mentions with it", () => {
  const spaced = insertMention({ text: "  @l", mentions: [] }, { start: 2, end: 4 }, "@Lead", pi);

  expect(said(trimmed(spaced))).toEqual(["@Lead"]);
});
