import { IconBroom } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBroom";
import type { Thread } from "@chef/domain";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@chef/ui/components/alert-dialog";
import { Button } from "@chef/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@chef/ui/components/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "@chef/ui/components/input-group";
import { Spinner } from "@chef/ui/components/spinner";
import { useId, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

export function PruneArchivedThreads({ threads }: { threads: ReadonlyArray<Thread> }) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);

  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
      <AlertDialogTrigger render={<Button type="button" variant="outline" size="sm" />}>
        <IconBroom aria-hidden />
        Prune
      </AlertDialogTrigger>
      <AlertDialogContent>
        <PruneForm
          threads={threads}
          pending={pending}
          onPendingChange={setPending}
          onDone={() => setOpen(false)}
        />
      </AlertDialogContent>
    </AlertDialog>
  );
}

function PruneForm({
  threads,
  pending,
  onPendingChange,
  onDone,
}: {
  threads: ReadonlyArray<Thread>;
  pending: boolean;
  onPendingChange: (pending: boolean) => void;
  onDone: () => void;
}) {
  const { view } = useDesktopState();
  const inputId = useId();
  const [openedAt] = useState(Date.now);
  const [hours, setHours] = useState("24");
  const [error, setError] = useState<string>();
  const threshold = hours.trim() === "" ? Number.NaN : Number(hours);
  const valid = Number.isFinite(threshold) && threshold >= 0;
  const cutoff = valid ? new Date(openedAt - threshold * 60 * 60_000).toISOString() : "";

  const busy = new Set(
    view.status === "ready"
      ? [
          ...view.snapshot.activity.map((entry) => entry.threadId),
          ...view.snapshot.sessions.flatMap((session) =>
            session.kind === "terminal" && session.status === "running" ? [session.threadId] : [],
          ),
        ]
      : [],
  );

  const old = valid
    ? threads.filter((thread) => thread.archivedAt !== null && thread.archivedAt <= cutoff)
    : [];

  const running = old.filter((thread) => busy.has(thread.id)).length;
  const count = old.length - running;
  const worktrees = old.reduce(
    (total, thread) =>
      total + (thread.mode === "worktree" && !busy.has(thread.id) ? thread.workspaces.length : 0),
    0,
  );

  async function prune(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!valid || count === 0 || pending) return;
    onPendingChange(true);
    setError(undefined);

    try {
      await desktop.request({ type: "prune-archived-threads", olderThanHours: threshold });
    } catch (failure) {
      setError(userMessage(failure));

      return;
    } finally {
      onPendingChange(false);
    }

    onDone();
    toast.success(`${plural(count, "archived thread")} pruned`);
  }

  const summary = !valid
    ? "Enter a number of hours, 0 or more."
    : count === 0
      ? `No archived thread is older than ${plural(threshold, "hour")}.`
      : `${plural(count, "thread")} of ${threads.length} will be deleted${
          worktrees > 0 ? `, with the ${plural(worktrees, "worktree")} Chef created for them` : ""
        }.`;

  return (
    <form className="contents" onSubmit={(event) => void prune(event)}>
      <AlertDialogHeader>
        <AlertDialogMedia>
          <IconBroom />
        </AlertDialogMedia>
        <AlertDialogTitle>Prune archived threads?</AlertDialogTitle>
        <AlertDialogDescription>
          Deletes threads archived before the threshold, including their conversations and any
          uncommitted changes in their worktrees. Branches and your repository checkouts stay on
          disk. This can’t be undone.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <Field data-invalid={!valid || undefined}>
        <FieldLabel htmlFor={inputId}>Archived more than</FieldLabel>
        <InputGroup>
          <InputGroupInput
            id={inputId}
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            value={hours}
            autoComplete="off"
            disabled={pending}
            aria-invalid={!valid || undefined}
            aria-describedby={`${inputId}-summary`}
            onChange={(event) => setHours(event.target.value)}
          />
          <InputGroupAddon align="inline-end">
            <InputGroupText>hours ago</InputGroupText>
          </InputGroupAddon>
        </InputGroup>
        <FieldDescription id={`${inputId}-summary`} aria-live="polite">
          {summary}
          {valid &&
            running > 0 &&
            ` ${plural(running, "thread")} still running will be kept; stop ${
              running === 1 ? "it" : "them"
            } first to prune ${running === 1 ? "it" : "them"}.`}
        </FieldDescription>
      </Field>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <AlertDialogFooter>
        <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
        <Button type="submit" variant="destructive" disabled={!valid || count === 0 || pending}>
          {pending && <Spinner aria-hidden />}
          {count === 0 ? "Prune" : `Prune ${plural(count, "thread")}`}
        </Button>
      </AlertDialogFooter>
    </form>
  );
}
