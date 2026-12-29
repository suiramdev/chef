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
import { IconDelete } from "@pixilui/icons/react/delete";

export function DeleteAgentDialogView({
  name,
  open,
  onOpenChange,
  onDelete,
}: {
  name: string;
  open: boolean;
  onOpenChange(open: boolean): void;
  onDelete(): void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogMedia>
            <IconDelete />
          </AlertDialogMedia>
          <AlertDialogTitle>Delete {name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Its chat with you is deleted too. You can no longer mention it or ask it for help, and
            its name becomes free. Its replies stay in your missions.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Button type="button" variant="destructive" onClick={onDelete}>
            Delete agent
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
