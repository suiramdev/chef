import { Button } from "@chef/ui/components/button";
import { Spinner } from "@chef/ui/components/spinner";
import { useEffect, useId, useRef, type ReactNode } from "react";

import { MarkdownEditor } from "../../../shared/ui/markdown-editor";

export function WriteBoxView({
  label,
  placeholder,
  body,
  sendLabel,
  busyLabel,
  busy = false,
  error,
  autoFocus = false,
  children,
  onBodyChange,
  onSend,
  onCancel,
}: {
  label: string;
  placeholder: string;
  body: string;
  sendLabel: string;
  busyLabel: string;
  busy?: boolean;
  error?: string;
  autoFocus?: boolean;
  children?: ReactNode;
  onBodyChange(body: string): void;
  onSend(): void;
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
      <div className="flex min-w-0 flex-col gap-2 rounded-xl border p-2">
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
          <span className="flex-1 ps-1 text-xs text-muted-foreground">Markdown</span>
          {onCancel && (
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onCancel}>
              Cancel
            </Button>
          )}
          {children}
          <Button
            type="submit"
            variant={error ? "default" : "secondary"}
            size="sm"
            disabled={busy || !body.trim()}
          >
            {busy && <Spinner data-icon="inline-start" aria-hidden />}
            {busy ? busyLabel : error ? "Try again" : sendLabel}
          </Button>
        </div>
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
