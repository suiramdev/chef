import { Button } from "@chef/ui/components/button";
import { Checkbox } from "@chef/ui/components/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import { Input } from "@chef/ui/components/input";
import { InputCopy } from "@chef/ui/components/input-copy";
import { Progress } from "@chef/ui/components/progress";
import { Spinner } from "@chef/ui/components/spinner";
import { IconCheck } from "@pixilui/icons/react/check";
import { IconQrCode } from "@pixilui/icons/react/qr-code";
import { IconRegenerate } from "@pixilui/icons/react/regenerate";
import { IconWarning } from "@pixilui/icons/react/warning";
import { type ReactNode, useEffect, useId, useReducer, useState } from "react";

import { CommandError } from "../../../shared/ui/command-error";
import type { RemoteAccessAdapter } from "../api/remote-access";
import {
  type Device,
  type PairingChange,
  type PairingOffer,
  type RemoteListener,
  countdown,
  formatClock,
  initialPairing,
  modelLabel,
  pairingReducer,
  pendingOffer,
  reaches,
  scopeOptions,
} from "../model/devices";
import { Mono, ScopeChips, StatusDot, Tag } from "./device-parts";
import { PairingQr } from "./PairingQr";

const headerTile =
  "grid size-10 shrink-0 place-items-center rounded-lg border bg-muted/40 text-foreground [&_svg]:size-5";

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 250);

    return () => window.clearInterval(timer);
  }, [active]);

  return now;
}

function DialogHeading({
  icon,
  title,
  description,
}: {
  icon: ReactNode;
  title: ReactNode;
  description: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      {icon}
      <DialogHeader className="min-w-0 flex-1">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
    </div>
  );
}

function Label({ children }: { children: ReactNode }) {
  return <div className="text-xs text-muted-foreground">{children}</div>;
}

function Reaches({ listener }: { listener: RemoteListener }) {
  const route = reaches(listener);

  if (!route) return null;

  return (
    <span>
      <Mono>{route.address}</Mono>
      {route.via && <span className="text-muted-foreground"> {route.via}</span>}
    </span>
  );
}

export function PairDeviceDialog({
  open,
  onOpenChange,
  machineName,
  here,
  listener,
  adapter,
  trackPairing,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  machineName: string;
  here: string;
  listener: RemoteListener;
  adapter: RemoteAccessAdapter;
  trackPairing(listener: ((change: PairingChange) => void) | null): void;
}) {
  const [state, dispatch] = useReducer(pairingReducer, initialPairing);
  const now = useNow(open && state.stage === "offer");
  const offer = pendingOffer(state);

  useEffect(() => {
    if (state.stage === "offer") dispatch({ type: "tick", now });
  }, [now, state.stage]);

  useEffect(() => {
    trackPairing((change) => dispatch({ type: "change", change }));

    return () => trackPairing(null);
  }, [trackPairing]);

  const cancelOffer = () => {
    if (offer) void adapter.cancelPairing(offer.id).catch(() => undefined);
  };

  const create = async () => {
    dispatch({ type: "create" });

    try {
      dispatch({ type: "started", started: await adapter.startPairing(state.scopes) });
    } catch (cause) {
      dispatch({
        type: "failed",
        message: cause instanceof Error ? cause.message : "The request failed. Try again.",
      });
    }
  };

  const close = () => {
    cancelOffer();
    onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) onOpenChange(true);
        else close();
      }}
      onOpenChangeComplete={(next) => {
        if (!next) dispatch({ type: "reset" });
      }}
    >
      <DialogContent
        className={
          state.stage === "offer" || state.stage === "expired" ? "sm:max-w-150" : "sm:max-w-135"
        }
        showCloseButton={false}
      >
        {state.stage === "connected" ? (
          <Connected
            key={state.device.id}
            device={state.device}
            here={here}
            listener={listener}
            adapter={adapter}
            onDone={() => onOpenChange(false)}
            onPairAnother={() => dispatch({ type: "reset" })}
          />
        ) : state.stage === "offer" || state.stage === "expired" ? (
          <OfferView
            started={state.started}
            expired={state.stage === "expired"}
            now={now}
            listener={listener}
            onChangeAccess={() => {
              cancelOffer();
              dispatch({ type: "change-access" });
            }}
            onRegenerate={() => void create()}
            onClose={close}
          />
        ) : (
          <>
            <DialogHeading
              icon={
                <span aria-hidden="true" className={headerTile}>
                  <IconQrCode />
                </span>
              }
              title="Pair a device"
              description={`Choose what it can do on ${machineName}. The QR code comes next.`}
            />
            <ScopeList
              machineName={machineName}
              scopes={state.scopes}
              disabled={state.stage === "creating"}
              onToggle={(scope, checked) => dispatch({ type: "toggle-scope", scope, checked })}
            />
            {state.stage === "failed" && <CommandError message={state.message} />}
            <DialogFooter className="sm:items-center sm:justify-between">
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <StatusDot tone="online" />
                Reaches <Reaches listener={listener} />
              </span>
              <span className="flex flex-col-reverse gap-2 sm:flex-row">
                <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
                <Button
                  type="button"
                  disabled={state.stage === "creating"}
                  onClick={() => void create()}
                >
                  {state.stage === "creating" && <Spinner data-icon="inline-start" aria-hidden />}
                  Create code
                </Button>
              </span>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ScopeList({
  machineName,
  scopes,
  disabled,
  onToggle,
}: {
  machineName: string;
  scopes: ReadonlyArray<string>;
  disabled: boolean;
  onToggle(scope: ReturnType<typeof scopeOptions>[number]["scope"], checked: boolean): void;
}) {
  const id = useId();
  const options = scopeOptions(machineName);

  return (
    <fieldset className="divide-y overflow-hidden rounded-lg border">
      <legend className="sr-only">Access</legend>
      {options.map((option) => (
        <div key={option.scope}>
          {option.scope === "git" && (
            <div className="flex items-center gap-2 bg-muted/40 px-3 py-2 text-xs text-foreground">
              <IconWarning aria-hidden="true" className="size-3.5 text-diff-modified-foreground" />
              These act on {machineName} itself, not only on Chef
            </div>
          )}
          <label
            htmlFor={`${id}-${option.scope}`}
            className={`flex items-start gap-3 px-3 py-2.5 ${option.scope === "git" ? "border-t" : ""}`}
          >
            <Checkbox
              id={`${id}-${option.scope}`}
              className="mt-0.5"
              checked={scopes.includes(option.scope)}
              disabled={disabled || option.locked}
              aria-describedby={`${id}-${option.scope}-help`}
              onCheckedChange={(checked) => onToggle(option.scope, checked)}
            />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2 text-sm font-medium">
                {option.label}
                {option.locked && (
                  <span className="text-xs font-normal text-muted-foreground">Always</span>
                )}
                {option.sensitive && <Tag tone="warning">Sensitive</Tag>}
              </span>
              <span
                id={`${id}-${option.scope}-help`}
                className="mt-0.5 block text-xs text-muted-foreground"
              >
                {option.description}
              </span>
            </span>
          </label>
        </div>
      ))}
    </fieldset>
  );
}

function OfferView({
  started,
  expired,
  now,
  listener,
  onChangeAccess,
  onRegenerate,
  onClose,
}: {
  started: { offer: PairingOffer; shortCode: string; link: string };
  expired: boolean;
  now: number;
  listener: RemoteListener;
  onChangeAccess(): void;
  onRegenerate(): void;
  onClose(): void;
}) {
  const timer = countdown(started.offer, now);
  const route = reaches(listener);

  return (
    <>
      <DialogHeading
        icon={
          <span aria-hidden="true" className={headerTile}>
            <IconQrCode />
          </span>
        }
        title="Scan with your phone"
        description={
          <>
            In Chef on the phone: Environments, then{" "}
            <span className="font-medium text-foreground">+</span> and Scan.
          </>
        }
      />
      <div className="flex min-w-0 flex-col gap-5 sm:flex-row">
        <PairingQr link={started.link} expired={expired} />
        {expired ? (
          <div className="flex min-w-0 flex-1 flex-col gap-3" role="status">
            <div>
              <Label>Expired at {formatClock(started.offer.expiresAt)}</Label>
              <div className="mt-1 text-base font-medium">Nobody scanned this code</div>
              <p className="mt-1 text-sm text-muted-foreground">
                A new one keeps the same access: {started.offer.scopes.join(", ")}.
              </p>
            </div>
            <div className="flex gap-2">
              <Button type="button" autoFocus onClick={onRegenerate}>
                <IconRegenerate data-icon="inline-start" aria-hidden="true" />
                New code
              </Button>
              <Button type="button" variant="outline" onClick={onClose}>
                Close
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex min-w-0 flex-1 flex-col gap-4">
            <div>
              <Label>Expires in</Label>
              <div
                role="timer"
                aria-live="off"
                className="mt-0.5 text-3xl font-semibold tracking-tight tabular-nums"
                data-testid="pairing-countdown"
              >
                {timer.label}
              </div>
              <Progress
                className="mt-2"
                value={Math.round(timer.fraction * 100)}
                aria-label="Time left on this code"
              />
              <p className="mt-2 text-xs text-muted-foreground">
                Works once. Closing this window cancels it.
              </p>
            </div>
            <div className="flex items-center gap-2 text-sm" role="status">
              <Spinner aria-hidden />
              Waiting for a scan
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Access</Label>
              <div className="flex items-center gap-2">
                <ScopeChips scopes={started.offer.scopes} />
                <Button type="button" variant="ghost" size="xs" onClick={onChangeAccess}>
                  Change
                </Button>
              </div>
            </div>
            {route && (
              <div className="flex flex-col gap-1.5">
                <Label>Reaches</Label>
                <div className="text-sm">
                  <Reaches listener={listener} />
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      {!expired && (
        <>
          <InputCopy variant="button" label="Pairing link" value={started.link} />
          <div className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted-foreground">
            {route && (
              <span className="flex items-center gap-2">
                Typing it in? Address
                <span className="font-mono text-sm text-foreground">{route.address}</span>
              </span>
            )}
            <span className="flex items-center gap-2">
              Code
              <span
                className="font-mono text-base font-medium text-foreground"
                data-testid="pairing-code"
              >
                {started.shortCode}
              </span>
            </span>
          </div>
        </>
      )}
      {!expired && (
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
        </DialogFooter>
      )}
    </>
  );
}

function Connected({
  device,
  here,
  listener,
  adapter,
  onDone,
  onPairAnother,
}: {
  device: Device;
  here: string;
  listener: RemoteListener;
  adapter: RemoteAccessAdapter;
  onDone(): void;
  onPairAnother(): void;
}) {
  const [name, setName] = useState(device.name);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameId = useId();
  const route = reaches(listener);

  const finish = async (next: () => void) => {
    const value = name.trim();

    if (value === device.name) {
      next();

      return;
    }

    if (!value || value.length > 64) {
      setError("Enter a name between 1 and 64 characters.");

      return;
    }

    setPending(true);
    setError(null);

    try {
      await adapter.renameDevice(device.id, value);
      next();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The request failed. Try again.");
    } finally {
      setPending(false);
    }
  };

  return (
    <form
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();
        void finish(onDone);
      }}
    >
      <DialogHeading
        icon={
          <span
            aria-hidden="true"
            className="grid size-10 shrink-0 place-items-center rounded-lg bg-diff-added-foreground/10 text-diff-added-foreground [&_svg]:size-5"
          >
            <IconCheck />
          </span>
        }
        title={`${device.name} is paired`}
        description={`Connected${device.lastSeenIp ? ` from ${device.lastSeenIp}` : ""} at ${formatClock(device.lastSeenAt ?? device.createdAt)}. The code is used up.`}
      />
      <div className="flex flex-col gap-1.5">
        <label htmlFor={nameId} className="text-xs text-muted-foreground">
          Name on {here}
        </label>
        <Input
          id={nameId}
          autoFocus
          autoComplete="off"
          maxLength={64}
          value={name}
          disabled={pending}
          aria-invalid={error !== null}
          aria-describedby={`${nameId}-help`}
          onChange={(event) => setName(event.target.value)}
        />
        <p id={`${nameId}-help`} className="text-xs text-muted-foreground">
          Sent by the phone. Rename it to tell your devices apart.
        </p>
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
      </div>
      <dl className="flex flex-col gap-3 text-sm">
        <div className="flex items-center gap-4">
          <dt className="w-16 shrink-0 text-xs text-muted-foreground">Access</dt>
          <dd>
            <ScopeChips scopes={device.scopes} />
          </dd>
        </div>
        {modelLabel(device.platform) && (
          <div className="flex items-center gap-4">
            <dt className="w-16 shrink-0 text-xs text-muted-foreground">Device</dt>
            <dd>{modelLabel(device.platform)}</dd>
          </div>
        )}
        {route && (
          <div className="flex items-center gap-4">
            <dt className="w-16 shrink-0 text-xs text-muted-foreground">Route</dt>
            <dd>
              {device.lastSeenIp && (
                <>
                  <Mono>{device.lastSeenIp}</Mono>
                  <span className="text-muted-foreground"> → </span>
                </>
              )}
              <Reaches listener={listener} />
            </dd>
          </div>
        )}
      </dl>
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() => void finish(onPairAnother)}
        >
          Pair another
        </Button>
        <Button type="submit" disabled={pending}>
          {pending && <Spinner data-icon="inline-start" aria-hidden />}
          Done
        </Button>
      </DialogFooter>
    </form>
  );
}
