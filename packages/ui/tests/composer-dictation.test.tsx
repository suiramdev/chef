import { ComposerEditor, type ComposerEditorHandle } from "@chef/ui/components/composer-editor";
import { createRef } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { test } from "vitest";

import { render } from "./render";

const mentionless = (text: string) => ({ text, mentions: [] });

function open(text: string) {
  const editor = createRef<ComposerEditorHandle>();
  const onChange = fn();
  const { canvas } = render(
    <ComposerEditor
      ref={editor}
      aria-label="Message"
      value={mentionless(text)}
      onChange={onChange}
    />,
  );

  return { editor, onChange, input: canvas.getByRole("combobox", { name: "Message" }) };
}

test("dictated words land where the cursor is, and the changing ones are replaced", async () => {
  const { editor, onChange, input } = open("Fix it.");

  await userEvent.click(input);
  window.getSelection()?.collapse(within(input).getByText("Fix it.").firstChild, 6);
  await new Promise((resolve) =>
    document.addEventListener("selectionchange", resolve, { once: true }),
  );

  const dictation = editor.current!.dictate();

  dictation.write("if it is a", "ray");
  await waitFor(() => expect(input).toHaveTextContent("Fix it if it is a ray."));
  dictation.write("if it is a", "race");
  await waitFor(() => expect(input).toHaveTextContent("Fix it if it is a race."));
  dictation.finish("if it is a race");
  await waitFor(() =>
    expect(onChange).toHaveBeenLastCalledWith(mentionless("Fix it if it is a race.")),
  );
});

test("dictation follows an existing draft, and nothing heard leaves it alone", async () => {
  const { editor, onChange, input } = open("First.");
  const silent = editor.current!.dictate();

  silent.write("", "");
  silent.finish("");

  await expect(input).toHaveTextContent("First.");
  await expect(onChange).not.toHaveBeenCalled();

  const dictation = editor.current!.dictate();

  dictation.write("Second.", "");
  dictation.finish("Second.");
  await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(mentionless("First. Second.")));
});
