import { plural } from "@chef/client-runtime/plural";
import { Button } from "@chef/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import { Label } from "@chef/ui/components/label";
import { Textarea } from "@chef/ui/components/textarea";
import { useId, type ReactNode } from "react";

export function PublishedCommentView({
  place,
  body,
  inSummary = false,
  disabled = false,
  onBodyChange,
  onLeaveOut,
}: {
  place: string;
  body: string;
  inSummary?: boolean;
  disabled?: boolean;
  onBodyChange(body: string): void;
  onLeaveOut(): void;
}) {
  const id = useId();

  return (
    <li className="flex min-w-0 flex-col gap-1.5">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <label htmlFor={id} className="min-w-0 truncate font-mono text-caption">
          {place}
        </label>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          aria-label={`Leave out ${place}`}
          disabled={disabled}
          onClick={onLeaveOut}
        >
          Leave out
        </Button>
      </div>
      <Textarea
        id={id}
        value={body}
        disabled={disabled}
        aria-describedby={inSummary ? `${id}-help` : undefined}
        onChange={(event) => onBodyChange(event.target.value)}
      />
      {inSummary && (
        <p id={`${id}-help`} className="text-caption text-muted-foreground">
          Goes in the summary, because the forge can’t comment on this line.
        </p>
      )}
    </li>
  );
}

export function PublishFindingsView({
  open,
  forgeName,
  viewer,
  children,
  onOpenChange,
}: {
  open: boolean;
  forgeName: string;
  viewer: string;
  children: ReactNode;
  onOpenChange(open: boolean): void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{`Publish comments on ${forgeName}`}</DialogTitle>
          <DialogDescription>
            {`Edit anything first. They are posted as ${viewer}, as one review without a decision.`}
          </DialogDescription>
        </DialogHeader>
        {open && children}
      </DialogContent>
    </Dialog>
  );
}

export function PublishFormView({
  summary,
  count,
  sending,
  empty,
  error,
  children,
  onSummaryChange,
  onSend,
  onCancel,
}: {
  summary: string;
  count: number;
  sending: boolean;
  empty: boolean;
  error?: string;
  children: ReactNode;
  onSummaryChange(summary: string): void;
  onSend(): void;
  onCancel(): void;
}) {
  const id = useId();

  return (
    <form
      aria-label="Comments to publish"
      className="flex min-w-0 flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSend();
      }}
    >
      <div className="-m-1 flex max-h-96 min-w-0 flex-col gap-4 overflow-y-auto p-1">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={id}>Summary (optional)</Label>
          <Textarea
            id={id}
            value={summary}
            disabled={sending}
            onChange={(event) => onSummaryChange(event.target.value)}
          />
        </div>
        <ul className="flex min-w-0 flex-col gap-4">{children}</ul>
      </div>
      {error && (
        <p role="alert" className="text-body text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="ghost" disabled={sending} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={empty} loading={sending}>
          {error ? "Try again" : `Publish ${plural(count, "comment")}`}
        </Button>
      </DialogFooter>
    </form>
  );
}
