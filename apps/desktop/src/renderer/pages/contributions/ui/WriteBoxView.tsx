import { Button } from "@chef/ui/components/button";
import { useEffect, useId, useRef, type ReactNode } from "react";

import { MarkdownEditor } from "../../../shared/ui/markdown-editor";

export function WriteBoxView({
  label,
  placeholder,
  body,
  sendLabel,
  busy = false,
  error,
  autoFocus = false,
  primary = false,
  note = "Markdown",
  resetLabel,
  secondaryLabel,
  children,
  onBodyChange,
  onSend,
  onReset,
  onSecondary,
  onCancel,
}: {
  label: string;
  placeholder: string;
  body: string;
  sendLabel: string;
  busy?: boolean;
  error?: string;
  autoFocus?: boolean;
  primary?: boolean;
  note?: string;
  resetLabel?: string;
  secondaryLabel?: string;
  children?: ReactNode;
  onBodyChange(body: string): void;
  onSend(): void;
  onReset?(): void;
  onSecondary?(): void;
  onCancel?(): void;
}) {
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (autoFocus) field.current?.focus();
  }, [autoFocus]);

  return (
    <form
      aria-label={label}
      className="flex min-w-0 flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        onSend();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          event.currentTarget.requestSubmit();
        } else if (event.key === "Escape" && onCancel && !body.trim()) {
          event.preventDefault();
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      <div className="flex min-w-0 flex-col gap-2 rounded-container border p-2">
        <label htmlFor={id} className="sr-only">
          {label}
        </label>
        <MarkdownEditor
          id={id}
          fieldRef={field}
          label={`${label} editor`}
          placeholder={placeholder}
          compact
          value={body}
          disabled={busy}
          invalid={error !== undefined}
          describedBy={error ? `${id}-error` : undefined}
          onChange={onBodyChange}
        />
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex-1 ps-1 text-caption text-muted-foreground">{note}</span>
          {resetLabel && (
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onReset}>
              {resetLabel}
            </Button>
          )}
          {onCancel && (
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onCancel}>
              Cancel
            </Button>
          )}
          {children}
          {secondaryLabel && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy || !body.trim()}
              onClick={onSecondary}
            >
              {secondaryLabel}
            </Button>
          )}
          <Button
            type="submit"
            variant={error || primary ? "default" : "secondary"}
            size="sm"
            disabled={!body.trim()}
            loading={busy}
          >
            {error ? "Try again" : sendLabel}
          </Button>
        </div>
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-body text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
