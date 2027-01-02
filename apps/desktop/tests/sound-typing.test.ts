/// <reference types="bun-types" />

import { afterAll, beforeAll, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import {
  resolveKeystroke,
  watchEditorKey,
  type Keystroke,
} from "../src/renderer/shared/lib/sound/typing";

beforeAll(() => GlobalRegistrator.register());

afterAll(() => GlobalRegistrator.unregister());

function edit(html: string, inputType: string, data: string | null = null) {
  document.body.innerHTML = html;

  return resolveKeystroke({ target: document.querySelector("[data-target]"), inputType, data });
}

const field = `<textarea data-target></textarea>`;

test.each<[string, string | null, Keystroke | null]>([
  ["insertText", "a", "character"],
  ["insertText", " ", "space"],
  ["insertLineBreak", null, "enter"],
  ["insertParagraph", null, "enter"],
  ["deleteContentBackward", null, "delete"],
  ["deleteWordBackward", null, "delete"],
  ["deleteByCut", null, null],
  ["insertFromPaste", "text", null],
  ["insertCompositionText", "か", null],
  ["historyUndo", null, null],
])("%s of %p sounds like %p", (inputType, data, keystroke) => {
  expect(edit(field, inputType, data)).toBe(keystroke);
});

test.each([
  ["password", `<input type="password" data-target />`],
  ["revealed secret", `<input type="text" data-sound="off" data-target />`],
  ["terminal", `<div class="xterm"><textarea data-target></textarea></div>`],
  ["code editor", `<div class="monaco-editor"><textarea data-target></textarea></div>`],
])("typing in a %s stays silent", (_, html) => {
  expect(edit(html, "insertText", "a")).toBeNull();
});

test.each<[string, string, string, Keystroke[]]>([
  ["Backspace that removes text", "Backspace", "<p>h</p>", ["delete"]],
  ["Backspace with nothing left to remove", "Backspace", "<p>hi</p>", []],
  ["Enter that adds a line", "Enter", "<p>hi</p><p></p>", ["enter"]],
  ["Enter that sends the message", "Enter", "<p></p>", []],
])("in the composer, %s", async (_, key, after, expected) => {
  document.body.innerHTML = `<div contenteditable="true" data-target><p>hi</p></div>`;
  const editor = document.querySelector("[data-target]");
  const heard: Keystroke[] = [];

  watchEditorKey({ target: editor, key }, (keystroke) => heard.push(keystroke));

  if (editor) editor.innerHTML = after;
  await new Promise((resolve) => setTimeout(resolve));

  expect(heard).toEqual(expected);
});
