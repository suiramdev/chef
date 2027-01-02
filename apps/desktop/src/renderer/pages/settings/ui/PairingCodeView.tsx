import { Button } from "@chef/ui/components/button";
import {
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import { Skeleton } from "@chef/ui/components/skeleton";
import { Speck } from "@chef/ui/components/speck";
import type { ReactNode } from "react";

import { CommandError } from "../../../shared/ui/command-error";
import { Summary, SummaryRow } from "./device-parts";
import { Disclosure } from "./Disclosure";
import { PairingQr } from "./PairingQr";

export function PairingCodeView({
  title,
  changing,
  stage,
  requirement,
  failure,
  link,
  shortCode,
  address,
  minutes,
  timeLeft,
  access,
  accessLabel,
  copyLink,
  optionsOpen,
  onOptionsOpenChange,
  onNewCode,
}: {
  title: string;
  changing: boolean;
  stage: "creating" | "offer" | "expired" | "failed";
  requirement: string;
  failure: string;
  link: string | null;
  shortCode: string;
  address: string | null;
  minutes: number;
  timeLeft: string;
  access: ReactNode;
  accessLabel: string;
  copyLink: ReactNode;
  optionsOpen: boolean;
  onOptionsOpenChange(open: boolean): void;
  onNewCode(): void;
}) {
  const started = stage === "offer";
  const ended = stage === "expired" || stage === "failed";

  return (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>
          {stage === "expired"
            ? "Make a new code to pair. It keeps the same access."
            : `${
                changing
                  ? "Choose the new access, then pair it again with this code. Its current access ends then."
                  : "In Chef on your phone, open Servers, tap + and scan this code."
              } ${requirement}`}
        </DialogDescription>
      </DialogHeader>
      {changing && access}
      {stage === "failed" ? (
        <CommandError message={failure} />
      ) : (
        <div className="flex flex-col items-center gap-4 text-center">
          {link !== null ? (
            <PairingQr link={link} expired={stage === "expired"} />
          ) : (
            <Skeleton className="size-52 shrink-0" />
          )}
          <div>
            <div
              className="flex items-center justify-center gap-2 text-body weight-semibold"
              role="status"
            >
              {!ended && <Speck state="busy" />}
              {stage === "expired"
                ? "Nobody used this code in time"
                : started
                  ? "Waiting for your device"
                  : "Making a code…"}
            </div>
            <p className="mt-0.5 min-h-4 text-caption text-muted-foreground">
              {stage === "expired" &&
                `Codes last ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`}
              {started && (
                <>
                  Expires in{" "}
                  <span
                    role="timer"
                    aria-live="off"
                    className="tabular-nums"
                    data-testid="pairing-countdown"
                  >
                    {timeLeft}
                  </span>{" "}
                  and works once.
                </>
              )}
            </p>
          </div>
        </div>
      )}
      {(!ended || !changing) && (
        <div className="min-w-0 divide-y overflow-hidden rounded-control border">
          {!ended && (
            <div className="flex items-center gap-3 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="text-body weight-semibold">Pairing a computer?</div>
                <p className="mt-0.5 text-caption text-muted-foreground">
                  Copy the link and paste it there, in Add server.
                </p>
              </div>
              {copyLink}
            </div>
          )}
          <Disclosure
            label={changing ? "Type it instead" : "More options"}
            value={changing ? undefined : accessLabel}
            open={optionsOpen}
            onOpenChange={onOptionsOpenChange}
          >
            <div className="flex flex-col gap-4 p-4">
              {!changing && access}
              {!ended && (
                <div className="flex flex-col gap-1.5" data-testid="pairing-typed">
                  {!changing && (
                    <p className="text-body weight-semibold">Type it instead of scanning</p>
                  )}
                  {started ? (
                    <Summary>
                      {address !== null && <SummaryRow label="Address" value={address} mono copy />}
                      <SummaryRow label="Code" value={shortCode} mono copy testId="pairing-code" />
                    </Summary>
                  ) : (
                    <Skeleton className="h-20 w-full" />
                  )}
                </div>
              )}
            </div>
          </Disclosure>
        </div>
      )}
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>
          {stage === "expired" ? "Close" : "Cancel"}
        </DialogClose>
        {ended && (
          <Button type="button" autoFocus onClick={onNewCode}>
            New code
          </Button>
        )}
      </DialogFooter>
    </>
  );
}
