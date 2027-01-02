import { missionOwner } from "@chef/client-runtime/mission-owner";
import { reuseEqual } from "@chef/client-runtime/reuse-equal";
import { botAvatar, type Mission } from "@chef/domain";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { useAccountModels } from "../../../features/select-model";
import { useDesktopState } from "../../../shared/api";
import { receiptImage, receiptWidth } from "../lib/receipt-image";
import { missionReceipt, type MissionReceipt } from "../model/mission-receipt";
import { useMissionUsageTotal, type MissionThreadUsage } from "../model/mission-thread-usage";
import { useMissionLineChanges } from "../model/use-mission-line-changes";
import { useMissionPullRequests } from "../model/use-mission-pull-requests";
import {
  MissionReceiptDialogView,
  ReceiptRowView,
  ReceiptTextView,
  ReceiptView,
} from "./MissionReceiptDialogView";

type ReceiptDialogProps = {
  mission: Mission;
  usage: MissionThreadUsage;
  open: boolean;
  onOpenChange(open: boolean): void;
};

export function MissionReceiptDialog({ mission, usage, open, onOpenChange }: ReceiptDialogProps) {
  return (
    <MissionReceiptDialogView open={open} onOpenChange={onOpenChange}>
      <Receipt mission={mission} usage={usage} />
    </MissionReceiptDialogView>
  );
}

function Receipt({ mission, usage }: Pick<ReceiptDialogProps, "mission" | "usage">) {
  const { view } = useDesktopState();
  const catalog = useAccountModels(mission.agentAccountId);
  const total = useMissionUsageTotal(usage);
  const lookup = useMissionPullRequests(mission);
  const lineChanges = useMissionLineChanges(mission, lookup);
  const [hideNames, setHideNames] = useState(false);
  const owner = view.status === "ready" ? missionOwner(mission, view.snapshot.bots) : undefined;
  const avatar = owner && botAvatar(owner);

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
    <ReceiptView
      image={drawn?.url}
      width={receiptWidth}
      failed={failed}
      hideNames={hideNames}
      onHideNamesChange={setHideNames}
      onSave={currentBlob && save}
      onCopy={currentBlob && copy}
    >
      <ReceiptTextView name={receipt.name} servedBy={receipt.servedBy} date={receipt.date}>
        {[...receipt.sections.flat(), receipt.total].map(({ label, value }, index) => (
          <ReceiptRowView key={`${index}:${label}`} label={label} value={value} />
        ))}
      </ReceiptTextView>
    </ReceiptView>
  );
}
