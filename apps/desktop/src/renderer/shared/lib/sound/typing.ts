export type Keystroke = "character" | "space" | "delete" | "enter";

const quiet = "[data-sound=off],.xterm,.monaco-editor,input[type=password]";

const richEditor = "[contenteditable]:not([contenteditable=false])";

type EditorContent = { text: string; elements: number };

function content(editor: Element): EditorContent {
  return { text: editor.textContent ?? "", elements: editor.querySelectorAll("*").length };
}

export function watchEditorKey(
  { target, key }: Pick<KeyboardEvent, "target" | "key">,
  heard: (keystroke: Keystroke) => void,
) {
  const deleting = key === "Backspace" || key === "Delete";

  if (!deleting && key !== "Enter") return;
  if (!(target instanceof Element) || target.closest(quiet)) return;
  const editor = target.closest(richEditor);

  if (!editor) return;
  const before = content(editor);

  setTimeout(() => {
    const after = content(editor);
    const sameText = after.text === before.text;

    if (deleting) {
      if (!sameText || after.elements < before.elements) heard("delete");
    } else if (sameText && after.elements > before.elements) heard("enter");
  });
}

export function resolveKeystroke({
  target,
  inputType,
  data,
}: Pick<InputEvent, "target" | "inputType" | "data">): Keystroke | null {
  if (!(target instanceof Element) || target.closest(quiet)) return null;
  if (inputType === "insertText") return data === " " ? "space" : "character";
  if (target.closest(richEditor)) return null;
  if (inputType === "insertLineBreak" || inputType === "insertParagraph") return "enter";

  return inputType.startsWith("deleteContent") ||
    inputType.startsWith("deleteWord") ||
    inputType.startsWith("deleteSoftLine") ||
    inputType.startsWith("deleteHardLine")
    ? "delete"
    : null;
}
