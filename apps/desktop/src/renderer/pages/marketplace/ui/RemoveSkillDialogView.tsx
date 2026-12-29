import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "@chef/ui/components/alert-dialog";
import { Button } from "@chef/ui/components/button";
import { Spinner } from "@chef/ui/components/spinner";
import { IconDelete } from "@pixilui/icons/react/delete";

import { CommandError } from "../../../shared/ui/command-error";

export function RemoveSkillDialogView({
  name,
  directory,
  fromSkillsSh,
  pending,
  error,
  open,
  onOpenChange,
  onRemove,
}: {
  name: string;
  directory: string;
  fromSkillsSh: boolean;
  pending: boolean;
  error: string | undefined;
  open: boolean;
  onOpenChange(open: boolean): void;
  onRemove(): void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogMedia>
            <IconDelete />
          </AlertDialogMedia>
          <AlertDialogTitle>
            {fromSkillsSh ? "Remove" : "Delete"} “{name}”?
          </AlertDialogTitle>
          <AlertDialogDescription>
            {fromSkillsSh
              ? "Removes it with the skills CLI. You can add it again from skills.sh."
              : `This deletes ${directory} and every file in it.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <CommandError message={error} />}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button type="button" variant="destructive" disabled={pending} onClick={onRemove}>
            {pending && <Spinner data-icon="inline-start" aria-hidden />}
            {fromSkillsSh ? "Remove" : "Delete"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
