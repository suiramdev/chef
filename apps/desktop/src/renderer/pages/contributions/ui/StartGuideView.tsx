import { Button } from "@chef/ui/components/button";
import { IconBookOpen } from "@pixilui/icons/react/book-open";
import type { ReactNode } from "react";

export function StartGuideView({
  open,
  again = false,
  modelPicker,
  starting,
  ready,
  error,
  onStart,
  onCancel,
}: {
  open: boolean;
  again?: boolean;
  modelPicker: ReactNode;
  starting: boolean;
  ready: boolean;
  error?: string;
  onStart(): void;
  onCancel?(): void;
}) {
  return (
    <section
      aria-label="Write a guide"
      className="flex min-w-0 flex-col items-start gap-4 rounded-container border px-6 py-8"
    >
      <IconBookOpen aria-hidden="true" className="size-6 text-muted-foreground" />
      <div className="flex max-w-lg flex-col gap-1.5">
        <h2 className="text-subtitle weight-semibold">
          {again ? "Write the guide again" : "Read these changes in order"}
        </h2>
        <p className="text-body text-pretty text-muted-foreground">
          {!open
            ? "This is no longer open, so Chef can’t write a guide for it."
            : again
              ? "Chef starts over with new sections. Your questions and what you ticked as read go away."
              : "Chef sorts the changes into sections and explains each one in plain words, with diagrams next to the code. Only you see the guide."}
        </p>
      </div>
      {open && (
        <div className="flex flex-wrap items-center gap-2">
          <Button disabled={!ready} loading={starting} onClick={onStart}>
            {again ? "Write it again" : "Write a guide"}
          </Button>
          {modelPicker}
          {onCancel && (
            <Button variant="ghost" disabled={starting} onClick={onCancel}>
              Cancel
            </Button>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-body text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
