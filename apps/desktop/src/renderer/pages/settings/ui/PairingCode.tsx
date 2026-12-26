import type { CommandScope } from "@chef/protocol";
import { Button } from "@chef/ui/components/button";
import {
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import { Skeleton } from "@chef/ui/components/skeleton";
import { Spinner } from "@chef/ui/components/spinner";

import { CommandError } from "../../../shared/ui/command-error";
import {
  accessSummary,
  countdown,
  type PairingStarted,
  type PairingState,
  pairingRequirement,
  reachedAddress,
  type RemoteListener,
} from "../model/devices";
import { CopyLinkButton, Summary } from "./device-parts";
import { Disclosure } from "./Disclosure";
import { AccessSelect } from "./PairingAccess";
import { PairingQr } from "./PairingQr";

function lifetimeMinutes({ offer }: PairingStarted): number {
  return Math.max(
    1,
    Math.round((Date.parse(offer.expiresAt) - Date.parse(offer.createdAt)) / 60_000),
  );
}

export function PairingCode({
  title,
  changing,
  state,
  now,
  listener,
  here,
  optionsOpen,
  onOptionsOpenChange,
  onAccess,
  onCustomize,
  onNewCode,
}: {
  title: string;
  changing: boolean;
  state: PairingState;
  now: number;
  listener: RemoteListener;
  here: string;
  optionsOpen: boolean;
  onOptionsOpenChange(open: boolean): void;
  onAccess(scopes: ReadonlyArray<CommandScope>): void;
  onCustomize(): void;
  onNewCode(): void;
}) {
  const { access, step } = state;
  const started = step.stage === "offer" ? step.started : null;
  const ended = step.stage === "expired" || step.stage === "failed";
  const minutes = step.stage === "expired" ? lifetimeMinutes(step.started) : 0;
  const reached = reachedAddress(listener);

  const accessSelect = (
    <AccessSelect scopes={access} here={here} onChoose={onAccess} onCustomize={onCustomize} />
  );

  return (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>
          {step.stage === "expired"
            ? "Make a new code to pair. It keeps the same access."
            : `${
                changing
                  ? "Choose the new access, then pair it again with this code. Its current access ends then."
                  : "In Chef on your phone, open Servers, tap + and scan this code."
              } ${pairingRequirement(listener, here)}`}
        </DialogDescription>
      </DialogHeader>
      {changing && accessSelect}
      {step.stage === "failed" ? (
        <CommandError message={step.message} />
      ) : (
        <div className="flex flex-col items-center gap-4 text-center">
          {step.stage === "offer" || step.stage === "expired" ? (
            <PairingQr link={step.started.link} expired={step.stage === "expired"} />
          ) : (
            <Skeleton className="size-52 shrink-0" />
          )}
          <div>
            <div
              className="flex items-center justify-center gap-2 text-sm font-medium"
              role="status"
            >
              {!ended && <Spinner aria-hidden />}
              {step.stage === "expired"
                ? "Nobody used this code in time"
                : started
                  ? "Waiting for your device"
                  : "Making a code…"}
            </div>
            <p className="mt-0.5 min-h-4 text-xs text-muted-foreground">
              {step.stage === "expired" &&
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
                    {countdown(started.offer, now).label}
                  </span>{" "}
                  and works once.
                </>
              )}
            </p>
          </div>
        </div>
      )}
      {(!ended || !changing) && (
        <div className="min-w-0 divide-y overflow-hidden rounded-lg border">
          {!ended && (
            <div className="flex items-center gap-3 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">Pairing a computer?</div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Copy the link and paste it there, in Add server.
                </p>
              </div>
              <CopyLinkButton key={started?.offer.id} link={started?.link ?? null} />
            </div>
          )}
          <Disclosure
            label={changing ? "Type it instead" : "More options"}
            value={changing ? undefined : accessSummary(access)}
            open={optionsOpen}
            onOpenChange={onOptionsOpenChange}
          >
            <div className="flex flex-col gap-4 p-4">
              {!changing && accessSelect}
              {!ended && (
                <div className="flex flex-col gap-1.5" data-testid="pairing-typed">
                  {!changing && <p className="text-sm font-medium">Type it instead of scanning</p>}
                  {started ? (
                    <Summary
                      rows={[
                        ...(reached
                          ? [{ label: "Address", value: reached, mono: true, copy: true }]
                          : []),
                        {
                          label: "Code",
                          value: started.shortCode,
                          mono: true,
                          copy: true,
                          testId: "pairing-code",
                        },
                      ]}
                    />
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
          {step.stage === "expired" ? "Close" : "Cancel"}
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
