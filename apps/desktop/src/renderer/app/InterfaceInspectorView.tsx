import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@chef/ui/components/item";
import type { ReactNode, Ref } from "react";

export function InterfacePickerView({
  frame,
  name,
}: {
  frame?: Ref<HTMLDivElement>;
  name?: string;
}) {
  return (
    <>
      <div
        ref={frame}
        aria-hidden="true"
        className="pointer-events-none fixed top-0 left-0 z-50 rounded-sm bg-primary/10 ring-2 ring-primary"
      />
      <div
        role="status"
        className="pointer-events-none fixed inset-x-0 bottom-4 z-50 mx-auto w-fit max-w-lg rounded-lg border bg-popover px-3 py-2 text-center text-sm text-popover-foreground shadow-md"
      >
        <p className="truncate font-medium">{name ?? "Point at any part of Chef"}</p>
        <p className="text-xs text-muted-foreground">
          Click it, or Tab to it and press Enter. Escape stops.
        </p>
      </div>
    </>
  );
}

export function PartsDialogView({
  empty,
  children,
  onClose,
}: {
  empty: boolean;
  children?: ReactNode;
  onClose(): void;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-full overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Parts you can override</DialogTitle>
          <DialogDescription>
            {empty
              ? "Nothing here can be overridden. Pick another part."
              : "From the closest to the one that contains everything. A plug-in uses the address to change that part."}
          </DialogDescription>
        </DialogHeader>
        <ul className="grid gap-2">{children}</ul>
      </DialogContent>
    </Dialog>
  );
}

export function InterfacePartView({
  name,
  kind,
  address,
  onCopyAddress,
  onCopyStarter,
}: {
  name: string;
  kind: "component" | "element";
  address: string;
  onCopyAddress(): void;
  onCopyStarter(): void;
}) {
  return (
    <li>
      <Item variant="outline" size="sm">
        <ItemContent className="min-w-0">
          <ItemTitle className="break-all">
            {name}
            <Badge variant="outline">{kind === "component" ? "Component" : "Element"}</Badge>
          </ItemTitle>
          <ItemDescription className="break-all">{address}</ItemDescription>
        </ItemContent>
        <ItemActions>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={`Copy the address of ${name}`}
            onClick={onCopyAddress}
          >
            Copy address
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={`Copy a starter override for ${name}`}
            onClick={onCopyStarter}
          >
            Copy override
          </Button>
        </ItemActions>
      </Item>
    </li>
  );
}
