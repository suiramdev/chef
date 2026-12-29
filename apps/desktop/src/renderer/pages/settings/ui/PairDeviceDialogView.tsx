import { Dialog, DialogContent } from "@chef/ui/components/dialog";
import type { ReactNode } from "react";

export function PairDeviceDialogView({
  open,
  onOpenChange,
  children,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-full overflow-y-auto sm:max-w-lg" showCloseButton={false}>
        {children}
      </DialogContent>
    </Dialog>
  );
}
