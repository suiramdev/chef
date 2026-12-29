import type { AgentEditor, TextField } from "../model/editor";
import { TextInputView } from "./TextInputView";

export function TextInput({
  editor,
  field,
  ...props
}: {
  editor: AgentEditor;
  field: TextField;
  label: string;
  hint?: string;
  hiddenLabel?: boolean;
  multiline?: { rows: number; className?: string };
  maxLength: number;
  placeholder: string;
}) {
  return (
    <TextInputView
      {...props}
      id={`${editor.id}-${field}`}
      value={editor.value[field]}
      disabled={editor.disabled}
      problem={editor.problems[field]}
      onValueChange={(text) => editor.type(field, text)}
      onBlur={() => editor.commit(field)}
      onEnter={editor.autosaves ? () => editor.commit(field) : undefined}
    />
  );
}
