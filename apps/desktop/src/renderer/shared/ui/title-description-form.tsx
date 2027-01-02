import { pullRequestDescriptionLimit } from "@chef/protocol";
import { Button } from "@chef/ui/components/button";
import { Input } from "@chef/ui/components/input";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";

import { RequestError, userMessage } from "../api";
import { MarkdownEditor } from "./markdown-editor";

export function TitleDescriptionForm({
  label,
  submitLabel,
  initialTitle,
  initialBody = "",
  note,
  fields,
  onSubmit,
  onCancel,
}: {
  label: string;
  submitLabel: string;
  initialTitle: string;
  initialBody?: string;
  note?: ReactNode;
  fields?: (busy: boolean) => ReactNode;
  onSubmit(fields: { title: string; body: string }): Promise<void>;
  onCancel(): void;
}) {
  const id = useId();
  const [title, setTitle] = useState(initialTitle);
  const [body, setBody] = useState(initialBody);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; field: "title" | "body" }>();
  const titleField = useRef<HTMLInputElement>(null);
  const bodyField = useRef<HTMLTextAreaElement>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (error && !busy) (error.field === "body" ? bodyField : titleField).current?.focus();
  }, [error, busy]);

  async function submit(event: FormEvent) {
    event.preventDefault();

    if (busy) return;

    if (body.length > pullRequestDescriptionLimit)
      return setError({
        message: `Shorten the description to ${pullRequestDescriptionLimit.toLocaleString("en-US")} characters or fewer.`,
        field: "body",
      });

    setBusy(true);
    setError(undefined);

    try {
      await onSubmit({ title, body });
    } catch (failure) {
      if (!mounted.current) return;
      setBusy(false);
      setError({
        message: userMessage(failure),
        field: failure instanceof RequestError && failure.field === "body" ? "body" : "title",
      });
    }
  }

  return (
    <form
      aria-label={label}
      className="w-full flex flex-col gap-3"
      onSubmit={(event) => void submit(event)}
    >
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-title`} className="text-body weight-semibold">
          Title
        </label>
        <Input
          id={`${id}-title`}
          ref={titleField}
          value={title}
          disabled={busy}
          aria-invalid={error?.field === "title"}
          aria-describedby={error?.field === "title" ? `${id}-error` : undefined}
          onChange={(event) => setTitle(event.target.value)}
          autoFocus
        />
      </div>
      {fields?.(busy)}
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-body`} className="text-body weight-semibold">
          Description
        </label>
        <MarkdownEditor
          id={`${id}-body`}
          fieldRef={bodyField}
          value={body}
          disabled={busy}
          invalid={error?.field === "body"}
          describedBy={error?.field === "body" ? `${id}-error` : undefined}
          onChange={setBody}
        />
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-body text-destructive">
          {error.message}
        </p>
      )}
      {note && <p className="text-caption text-muted-foreground">{note}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" loading={busy}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
