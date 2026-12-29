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
import { Label } from "@chef/ui/components/label";
import { Spinner } from "@chef/ui/components/spinner";

import { CommandError } from "../../../shared/ui/command-error";

export function RemovePluginDialogView({
  name,
  description,
  hasData,
  deleteData,
  onDeleteDataChange,
  pending,
  error,
  onClose,
  onRemove,
}: {
  name: string;
  description: string;
  hasData: boolean;
  deleteData: boolean;
  onDeleteDataChange(deleteData: boolean): void;
  pending: boolean;
  error: string | null;
  onClose(): void;
  onRemove(): void;
}) {
  return (
    <AlertDialog open onOpenChange={(next) => !pending && !next && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {name}?</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {hasData && (
          <Label>
            <Checkbox
              checked={deleteData}
              disabled={pending}
              onCheckedChange={(checked) => onDeleteDataChange(checked)}
            />
            Also delete any data and secrets it saved
          </Label>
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
