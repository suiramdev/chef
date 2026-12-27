import { expect, test } from "bun:test";

import { missionMention, skillMention } from "@chef/client-runtime/mentions";

import {
  editorValue,
  emptyPrompt,
  fileMention,
  type Prompt,
  promptOf,
  trimmed,
  withFilesOnly,
  withMention,
  withoutMention,
} from "../src/model/prompt";

const skill = skillMention({ name: "test", description: "Runs the tests" });
const mission = missionMention({ id: "mission", name: "Bake" });
const file = { localId: "file", name: "menu.png", mediaType: "image/png", size: 12 };

const said = ({ text, mentions }: Prompt) =>
  mentions.map(({ start, end }) => text.slice(start, end));

test("the editor's badges come back as the prompt they were made from", () => {
  const prompt = withMention(
    withMention({ text: "Look at", mentions: [] }, fileMention(file)),
    skill,
  );

  const value = editorValue(prompt, [], [file]);

  expect(prompt.text).toBe("Look at menu.png /test ");
  expect(value.mentions.map(({ mention }) => mention.kind)).toEqual(["image", "skill"]);
  expect(promptOf(value)).toEqual(prompt);
});

test("removing a badge takes its words out and keeps the other mentions in place", () => {
  const prompt = withMention(withMention(emptyPrompt, mission), skill);
  const [first] = prompt.mentions;
  const left = first ? withoutMention(prompt, first) : prompt;

  expect(left.text).toBe("/test ");
  expect(said(left)).toEqual(["/test"]);
});

test("a file that is no longer attached leaves the text", () => {
  const prompt = withMention(withMention(emptyPrompt, fileMention(file)), skill);

  expect(withFilesOnly(prompt, ["file"])).toBe(prompt);
  expect(withFilesOnly(prompt, []).text).toBe("/test ");
});

test("trimming a prompt moves its mentions with it", () => {
  const spaced = withMention({ text: "  ", mentions: [] }, skill);

  expect(said(trimmed(spaced))).toEqual(["/test"]);
});
