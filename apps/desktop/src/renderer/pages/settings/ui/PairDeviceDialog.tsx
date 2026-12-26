import type { CommandScope } from "@chef/protocol";
import { Dialog, DialogContent } from "@chef/ui/components/dialog";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { toast } from "sonner";

import { userMessage } from "../../../shared/api";
import type { RemoteAccessAdapter } from "../api/remote-access";
import {
  type Device,
  initialPairing,
  type PairingChange,
  pairingReducer,
  type RemoteListener,
  sameAccess,
} from "../model/devices";
import { PairedDevice } from "./PairedDevice";
import { CustomAccess } from "./PairingAccess";
import { PairingCode } from "./PairingCode";
import { PairingNetwork } from "./PairingNetwork";

type PairDeviceProps = {
  replacing: Device | null;
  here: string;
  listener: RemoteListener;
  adapter: RemoteAccessAdapter;
  applyListener(listener: RemoteListener): void;
  applyDevices(devices: ReadonlyArray<Device>): void;
  trackPairing(listener: ((change: PairingChange) => void) | null): void;
};

export function PairDeviceDialog({
  open,
  onOpenChange,
  ...props
}: PairDeviceProps & { open: boolean; onOpenChange(open: boolean): void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-full overflow-y-auto sm:max-w-lg" showCloseButton={false}>
        <PairDevice {...props} open={open} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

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

function PairDevice({
  open,
  replacing: requested,
  here,
  listener,
  adapter,
  applyListener,
  applyDevices,
  trackPairing,
  onDone,
}: PairDeviceProps & { open: boolean; onDone(): void }) {
  const [state, dispatch] = useReducer(pairingReducer, requested, initialPairing);
  const [replacing, setReplacing] = useState(requested);
  const [choosingNetwork, setChoosingNetwork] = useState(listener.state !== "listening");
  const [customizing, setCustomizing] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const request = useRef(0);
  const pendingId = useRef<string | null>(null);
  const { access, step } = state;
  const now = useNow(step.stage === "offer");
  const title = replacing ? `Change access for ${replacing.name}` : "Pair a device";

  useEffect(() => {
    if (step.stage === "offer") dispatch({ type: "tick", now });
  }, [now, step.stage]);

  const cancel = useCallback(() => {
    request.current += 1;
    const id = pendingId.current;

    pendingId.current = null;

    if (id) void adapter.cancelPairing(id).catch(() => undefined);
  }, [adapter]);

  const create = useCallback(
    async (scopes: ReadonlyArray<CommandScope>) => {
      cancel();
      const current = request.current;

      dispatch({ type: "create", scopes });

      try {
        const started = await adapter.startPairing(scopes);

        if (request.current !== current) {
          void adapter.cancelPairing(started.offer.id).catch(() => undefined);

          return;
        }

        pendingId.current = started.offer.id;
        dispatch({ type: "started", started });
      } catch (cause) {
        if (request.current === current) dispatch({ type: "failed", message: userMessage(cause) });
      }
    },
    [adapter, cancel],
  );

  const replace = useCallback(
    async (device: Device, previous: Device) => {
      try {
        await adapter.revokeDevice(previous.id);
        applyDevices(await adapter.renameDevice(device.id, previous.name));
      } catch (cause) {
        toast.error(userMessage(cause));
      }
    },
    [adapter, applyDevices],
  );

  useEffect(() => {
    trackPairing((change) => {
      if (change.offer.id !== pendingId.current || change.status === "created") return;
      pendingId.current = null;

      if (change.status === "consumed") {
        setCustomizing(false);

        if (replacing) void replace(change.device, replacing);
      }

      dispatch({ type: "change", change });
    });

    return () => trackPairing(null);
  }, [trackPairing, replacing, replace]);

  const startsWithCode = useRef(!choosingNetwork);
  const initialAccess = useRef(access);

  useEffect(() => {
    if (!open) return;
    if (startsWithCode.current) void create(initialAccess.current);

    return cancel;
  }, [open, create, cancel]);

  if (choosingNetwork)
    return (
      <PairingNetwork
        listener={listener}
        here={here}
        adapter={adapter}
        applyListener={applyListener}
        onReady={() => {
          setChoosingNetwork(false);
          void create(access);
        }}
      />
    );

  if (step.stage === "connected")
    return (
      <PairedDevice
        key={step.device.id}
        device={replacing ? { ...step.device, name: replacing.name } : step.device}
        here={here}
        rename={async (name) => applyDevices(await adapter.renameDevice(step.device.id, name))}
        onDone={onDone}
        onPairAnother={() => {
          setReplacing(null);
          setOptionsOpen(false);
          void create(initialPairing().access);
        }}
      />
    );

  if (customizing)
    return (
      <CustomAccess
        initial={access}
        here={here}
        onBack={() => setCustomizing(false)}
        onUse={(scopes) => {
          setCustomizing(false);

          if (!sameAccess(scopes, access) || step.stage !== "offer") void create(scopes);
        }}
      />
    );

  return (
    <PairingCode
      title={title}
      changing={replacing !== null}
      state={state}
      now={now}
      listener={listener}
      here={here}
      optionsOpen={optionsOpen}
      onOptionsOpenChange={setOptionsOpen}
      onAccess={(scopes) => void create(scopes)}
      onCustomize={() => setCustomizing(true)}
      onNewCode={() => void create(access)}
    />
  );
}
