import { Field, FieldDescription, FieldError, FieldLabel } from "@chef/ui/components/field";
import { Input } from "@chef/ui/components/input";
import { Textarea } from "@chef/ui/components/textarea";

import type { AgentEditor, TextField } from "../model/editor";

export function TextInput({
  editor,
  field,
  label,
  hint,
  multiline,
  hiddenLabel = false,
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
  const problem = editor.problems[field];
  const invalid = problem !== undefined;
  const id = `${editor.id}-${field}`;
  const describedBy = invalid ? `${id}-error` : hint ? `${id}-hint` : undefined;
  const shared = {
    id,
    value: editor.value[field],
    disabled: editor.disabled,
    "aria-invalid": invalid || undefined,
    "aria-describedby": describedBy,
    onBlur: () => editor.commit(field),
    ...props,
  };

  return (
    <Field data-invalid={invalid || undefined}>
      {hiddenLabel ? (
        <label htmlFor={id} className="sr-only">
          {label}
        </label>
      ) : (
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
      )}
      {multiline ? (
        <Textarea
          {...shared}
          rows={multiline.rows}
          className={multiline.className}
          onChange={(event) => editor.type(field, event.target.value)}
        />
      ) : (
        <Input
          {...shared}
          autoComplete="off"
          onChange={(event) => editor.type(field, event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || !editor.autosaves || event.nativeEvent.isComposing) return;
            event.preventDefault();
            editor.commit(field);
          }}
        />
      )}
      {invalid ? (
        <FieldError id={`${id}-error`}>{problem}</FieldError>
      ) : (
        hint && <FieldDescription id={`${id}-hint`}>{hint}</FieldDescription>
      )}
    </Field>
  );
}
