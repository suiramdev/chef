import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import type { ReactNode } from "react";

export function EditItemDialogView({
  open,
  noun,
  reference,
  forgeName,
  children,
  onOpenChange,
}: {
  open: boolean;
  noun: string;
  reference: string;
  forgeName: string;
  children: ReactNode;
  onOpenChange(open: boolean): void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{`Edit ${noun} ${reference}`}</DialogTitle>
          <DialogDescription>{`Changes are saved to ${forgeName}.`}</DialogDescription>
        </DialogHeader>
        {open && children}
      </DialogContent>
    </Dialog>
  );
}
