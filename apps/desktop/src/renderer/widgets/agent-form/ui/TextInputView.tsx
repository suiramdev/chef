import { Field, FieldDescription, FieldError, FieldLabel } from "@chef/ui/components/field";
import { Input } from "@chef/ui/components/input";
import { Textarea } from "@chef/ui/components/textarea";

export function TextInputView({
  id,
  value,
  disabled = false,
  problem,
  label,
  hint,
  multiline,
  hiddenLabel = false,
  onValueChange,
  onBlur,
  onEnter,
  ...props
}: {
  id: string;
  value: string;
  disabled?: boolean;
  problem?: string;
  label: string;
  hint?: string;
  hiddenLabel?: boolean;
  multiline?: { rows: number; className?: string };
  maxLength: number;
  placeholder: string;
  onValueChange(value: string): void;
  onBlur?(): void;
  onEnter?(): void;
}) {
  const invalid = problem !== undefined;
  const describedBy = invalid ? `${id}-error` : hint ? `${id}-hint` : undefined;
  const shared = {
    id,
    value,
    disabled,
    "aria-invalid": invalid || undefined,
    "aria-describedby": describedBy,
    onBlur,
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
          onChange={(event) => onValueChange(event.target.value)}
        />
      ) : (
        <Input
          {...shared}
          autoComplete="off"
          onChange={(event) => onValueChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || !onEnter || event.nativeEvent.isComposing) return;
            event.preventDefault();
            onEnter();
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
