import { plural } from "@chef/client-runtime/plural";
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
import { IconBroom } from "@pixilui/icons/react/broom";
import { useId, type ReactNode } from "react";

export function PruneArchivedMissionsView({
  open,
  onOpenChange,
  children,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  children: ReactNode;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogTrigger render={<Button type="button" variant="outline" size="sm" />}>
        <IconBroom aria-hidden />
        Prune
      </AlertDialogTrigger>
      <AlertDialogContent>{children}</AlertDialogContent>
    </AlertDialog>
  );
}

export function PruneFormView({
  hours,
  valid,
  total,
  count,
  running,
  worktrees,
  pending,
  error,
  onHoursChange,
  onPrune,
}: {
  hours: string;
  valid: boolean;
  total: number;
  count: number;
  running: number;
  worktrees: number;
  pending: boolean;
  error: string | undefined;
  onHoursChange(hours: string): void;
  onPrune(): void;
}) {
  const inputId = useId();

  const summary = !valid
    ? "Enter a number of hours, 0 or more."
    : count === 0
      ? `No archived mission is older than ${plural(Number(hours), "hour")}.`
      : `${plural(count, "mission")} of ${total} will be deleted${
          worktrees > 0 ? `, with the ${plural(worktrees, "worktree")} Chef created for them` : ""
        }.`;

  return (
    <form
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();

        if (valid && count > 0 && !pending) onPrune();
      }}
    >
      <AlertDialogHeader>
        <AlertDialogMedia>
          <IconBroom />
        </AlertDialogMedia>
        <AlertDialogTitle>Prune archived missions?</AlertDialogTitle>
        <AlertDialogDescription>
          Deletes missions archived before the threshold, including their conversations and any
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
            onChange={(event) => onHoursChange(event.target.value)}
          />
          <InputGroupAddon align="inline-end">
            <InputGroupText>hours ago</InputGroupText>
          </InputGroupAddon>
        </InputGroup>
        <FieldDescription id={`${inputId}-summary`} aria-live="polite">
          {summary}
          {valid &&
            running > 0 &&
            ` ${plural(running, "mission")} still running will be kept; stop ${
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
          {count === 0 ? "Prune" : `Prune ${plural(count, "mission")}`}
        </Button>
      </AlertDialogFooter>
    </form>
  );
}
