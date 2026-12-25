import { botAvatar, piAvatar, type Mission } from "@chef/domain";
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
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";

import { useAccountModels } from "../../../features/select-model";
import { missionOwner } from "../../../features/select-owner";
import { useDesktopState } from "../../../shared/api";
import { reuseEqual } from "../../../shared/lib/reuse-equal";
import { receiptImage, receiptWidth } from "../lib/receipt-image";
import { missionReceipt, type MissionReceipt } from "../model/mission-receipt";
import { useMissionUsageTotal, type MissionThreadUsage } from "../model/mission-thread-usage";
import { useMissionLineChanges } from "../model/use-mission-line-changes";
import { useMissionPullRequests } from "../model/use-mission-pull-requests";

type ReceiptDialogProps = {
  mission: Mission;
  usage: MissionThreadUsage;
  open: boolean;
  onOpenChange(open: boolean): void;
};

export function MissionReceiptDialog({ mission, usage, open, onOpenChange }: ReceiptDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-full flex-col">
        <DialogHeader>
          <DialogTitle>Mission receipt</DialogTitle>
          <DialogDescription>Made on your computer. Nothing is uploaded.</DialogDescription>
        </DialogHeader>
        <Receipt mission={mission} usage={usage} />
      </DialogContent>
    </Dialog>
  );
}

function Receipt({ mission, usage }: Pick<ReceiptDialogProps, "mission" | "usage">) {
  const { view } = useDesktopState();
  const catalog = useAccountModels(mission.agentAccountId);
  const total = useMissionUsageTotal(usage);
  const lookup = useMissionPullRequests(mission);
  const lineChanges = useMissionLineChanges(mission, lookup);
  const [hideNames, setHideNames] = useState(false);
  const hide = useId();
  const owner = view.status === "ready" ? missionOwner(mission, view.snapshot.bots) : undefined;
  const avatar = owner ? botAvatar(owner) : piAvatar;

  const latest = missionReceipt({
    mission,
    ownerName: owner?.name,
    usage: total.usage,
    partial: total.usage.partial || total.loading || total.error !== undefined,
    modelNames: new Map(catalog.all.map((model) => [model.id, model.name])),
    pullRequests: lookup.pullRequests ?? [],
    lineChanges,
    hideNames,
  });

  const [previous, setPrevious] = useState(latest);
  const receipt = reuseEqual(previous, latest);

  if (receipt !== previous) setPrevious(receipt);

  const [drawn, setDrawn] = useState<{ receipt: MissionReceipt; blob: Blob; url: string }>();
  const [failed, setFailed] = useState(false);
  const currentBlob = drawn?.receipt === receipt ? drawn.blob : undefined;

  useEffect(() => {
    let current = true;

    receiptImage(receipt, avatar).then(
      (image) => {
        if (!current) return;
        setFailed(false);
        setDrawn({ receipt, blob: image, url: URL.createObjectURL(image) });
      },
      () => {
        if (current) setFailed(true);
      },
    );

    return () => {
      current = false;
    };
  }, [receipt, avatar]);

  useEffect(() => {
    if (!drawn) return;

    return () => URL.revokeObjectURL(drawn.url);
  }, [drawn]);

  function copy() {
    if (!currentBlob) return;
    void navigator.clipboard.write([new ClipboardItem({ "image/png": currentBlob })]).then(
      () => toast.success("Receipt copied."),
      () => toast.error("Couldn't copy the receipt."),
    );
  }

  function save() {
    if (!drawn || !currentBlob) return;
    const link = document.createElement("a");

    link.href = drawn.url;
    link.download = "chef-receipt.png";
    link.click();
  }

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
        ) : drawn ? (
          <img
            src={drawn.url}
            alt=""
            width={receiptWidth}
            className="mx-auto h-auto max-w-full rounded-xl"
          />
        ) : (
          <Skeleton className="h-120 w-full" />
        )}
        <ReceiptText receipt={receipt} />
      </ScrollArea>
      <Field orientation="horizontal">
        <FieldLabel htmlFor={hide}>Hide names</FieldLabel>
        <Switch id={hide} checked={hideNames} onCheckedChange={setHideNames} />
      </Field>
      <DialogFooter>
        <Button type="button" variant="outline" disabled={!currentBlob} onClick={save}>
          <IconDownload aria-hidden="true" />
          Save image
        </Button>
        <Button type="button" disabled={!currentBlob} onClick={copy}>
          <IconClipboard aria-hidden="true" />
          Copy image
        </Button>
      </DialogFooter>
    </>
  );
}

function ReceiptText({ receipt }: { receipt: MissionReceipt }) {
  return (
    <div className="sr-only">
      {receipt.name !== null && <p>{receipt.name}</p>}
      {receipt.servedBy !== null && <p>Served by {receipt.servedBy}</p>}
      <p>{receipt.date}</p>
      <dl>
        {[...receipt.sections.flat(), receipt.total].map(({ label, value }, index) => (
          <div key={`${index}:${label}`}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p>API-equivalent estimate in USD, not an invoice.</p>
    </div>
  );
}
