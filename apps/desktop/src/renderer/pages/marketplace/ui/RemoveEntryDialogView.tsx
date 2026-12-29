import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@chef/ui/components/alert-dialog";
import { Button } from "@chef/ui/components/button";
import { Checkbox } from "@chef/ui/components/checkbox";
import { Field, FieldLabel } from "@chef/ui/components/field";
import { Spinner } from "@chef/ui/components/spinner";
import { useId } from "react";

import { CommandError } from "../../../shared/ui/command-error";

export function RemoveEntryDialogView({
  name,
  description,
  skills,
  alsoRemove,
  onAlsoRemoveChange,
  pending,
  error,
  onClose,
  onRemove,
}: {
  name: string;
  description: string;
  skills: string | undefined;
  alsoRemove: boolean;
  onAlsoRemoveChange(alsoRemove: boolean): void;
  pending: boolean;
  error: string | undefined;
  onClose(): void;
  onRemove(): void;
}) {
  const id = useId();

  return (
    <AlertDialog open onOpenChange={(next) => !next && !pending && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {name}?</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {skills && (
          <Field orientation="horizontal">
            <Checkbox
              id={`${id}-skills`}
              checked={alsoRemove}
              disabled={pending}
              onCheckedChange={onAlsoRemoveChange}
            />
            <FieldLabel htmlFor={`${id}-skills`}>Also remove {skills}</FieldLabel>
          </Field>
        )}
        {error && <CommandError message={error} />}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button type="button" variant="destructive" disabled={pending} onClick={onRemove}>
            {pending && <Spinner data-icon="inline-start" aria-hidden />}
            Remove
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
