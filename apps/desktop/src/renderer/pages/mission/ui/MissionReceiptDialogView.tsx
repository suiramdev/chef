import { Button } from "@chef/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import { Field, FieldLabel } from "@chef/ui/components/field";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Skeleton } from "@chef/ui/components/skeleton";
import { Switch } from "@chef/ui/components/switch";
import { IconClipboard } from "@pixilui/icons/react/clipboard";
import { IconDownload } from "@pixilui/icons/react/download";
import { useId, type ReactNode } from "react";

export function MissionReceiptDialogView({
  open,
  children,
  onOpenChange,
}: {
  open: boolean;
  children: ReactNode;
  onOpenChange(open: boolean): void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-full flex-col">
        <DialogHeader>
          <DialogTitle>Mission receipt</DialogTitle>
          <DialogDescription>Made on your computer. Nothing is uploaded.</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

export function ReceiptView({
  image,
  width,
  failed = false,
  hideNames,
  children,
  onHideNamesChange,
  onSave,
  onCopy,
}: {
  image?: string;
  width: number;
  failed?: boolean;
  hideNames: boolean;
  children: ReactNode;
  onHideNamesChange(hideNames: boolean): void;
  onSave?(): void;
  onCopy?(): void;
}) {
  const hide = useId();

  return (
    <>
      <ScrollArea
        className="flex min-h-0 flex-col"
        viewportProps={{ role: "region", "aria-label": "Receipt" }}
      >
        {failed ? (
          <p role="alert" className="text-destructive">
            Couldn't draw the receipt.
          </p>
        ) : image === undefined ? (
          <Skeleton className="h-120 w-full" />
        ) : (
          <img
            src={image}
            alt=""
            width={width}
            className="mx-auto h-auto max-w-full rounded-container"
          />
        )}
        {children}
      </ScrollArea>
      <Field orientation="horizontal">
        <FieldLabel htmlFor={hide}>Hide names</FieldLabel>
        <Switch id={hide} checked={hideNames} onCheckedChange={onHideNamesChange} />
      </Field>
      <DialogFooter>
        <Button type="button" variant="outline" disabled={!onSave} onClick={onSave}>
          <IconDownload aria-hidden="true" />
          Save image
        </Button>
        <Button type="button" disabled={!onCopy} onClick={onCopy}>
          <IconClipboard aria-hidden="true" />
          Copy image
        </Button>
      </DialogFooter>
    </>
  );
}

export function ReceiptRowView({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

export function ReceiptTextView({
  name,
  servedBy,
  date,
  children,
}: {
  name: string | null;
  servedBy: string | null;
  date: string;
  children: ReactNode;
}) {
  return (
    <div className="sr-only">
      {name !== null && <p>{name}</p>}
      {servedBy !== null && <p>Served by {servedBy}</p>}
      <p>{date}</p>
      <dl>{children}</dl>
      <p>API-equivalent estimate in USD, not an invoice.</p>
    </div>
  );
}
