import * as Linking from "expo-linking";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, Platform } from "react-native";

import {
  defaultDeviceName,
  type PairedEnvironment,
  pairingApi,
  type PairingSession,
} from "../model/pairing";
import { type PairingFailure, pairingFailure } from "../model/pairing-failure";
import {
  credentialText,
  hostAndPort,
  type PairingTarget,
  readPairingLink,
} from "../model/pairing-input";
import { PairingSessions } from "../model/pairing-session";
import { Loading } from "../ui/feedback";
import { EntryStep } from "../ui/pairing/entry-step";
import { ScanStep } from "../ui/pairing/scan-step";
import { ConfirmStep, FailureStep, Heading, StepScreen, SuccessStep } from "../ui/pairing/steps";

type Step =
  | { readonly name: "scan" }
  | { readonly name: "manual"; readonly address: string; readonly code: string }
  | { readonly name: "checking"; readonly target: PairingTarget }
  | { readonly name: "confirm"; readonly session: PairingSession }
  | { readonly name: "success"; readonly paired: PairedEnvironment }
  | {
      readonly name: "failure";
      readonly target: PairingTarget;
      readonly failure: Exclude<PairingFailure, { kind: "unsafe-address" }>;
    };

const scan: Step = { name: "scan" };

function close() {
  if (router.canGoBack()) router.back();
  else router.replace("/");
}

export default function PairScreen() {
  const incoming = Linking.useLinkingURL();
  const { by } = useLocalSearchParams<{ by?: string }>();
  const [step, setStep] = useState<Step>(() =>
    by === "address" ? { name: "manual", address: "", code: "" } : scan,
  );

  const [busy, setBusy] = useState(false);
  const [deviceName, setDeviceName] = useState(defaultDeviceName);
  const [sessions] = useState(() => new PairingSessions());
  const openedLink = useRef<string | null>(null);

  const go = useCallback(
    (next: Step) => {
      if (next.name !== "confirm") sessions.discard();
      setBusy(false);
      setStep(next);
    },
    [sessions],
  );

  useEffect(
    () => () => {
      sessions.discard();
      openedLink.current = null;
    },
    [sessions],
  );

  const edit = useCallback(
    (target: PairingTarget) =>
      go({ name: "manual", address: target.url, code: credentialText(target.credential) }),
    [go],
  );

  const fail = useCallback(
    (target: PairingTarget, cause: unknown) => {
      const failure = pairingFailure(cause);

      if (failure.kind === "unsafe-address") edit(target);
      else go({ name: "failure", target, failure });
    },
    [edit, go],
  );

  const preview = useCallback(
    async (target: PairingTarget, waitOnScreen: boolean) => {
      if (waitOnScreen) go({ name: "checking", target });
      setBusy(true);

      try {
        const session = await sessions.open(() => pairingApi.open(target));

        if (!session) return;
        if (session.preview.deviceName) setDeviceName(session.preview.deviceName);
        go({ name: "confirm", session });
      } catch (cause) {
        fail(target, cause);
      }
    },
    [fail, go, sessions],
  );

  const pair = async (session: PairingSession) => {
    setBusy(true);

    try {
      const paired = await sessions.pair(session, deviceName.trim() || defaultDeviceName());

      if (paired) go({ name: "success", paired });
    } catch (cause) {
      fail(session.preview.target, cause);
    }
  };

  useEffect(() => {
    if (!incoming || openedLink.current === incoming) return;
    const target = readPairingLink(incoming);

    if (!target) return;
    openedLink.current = incoming;
    void preview(target, true);
  }, [incoming, preview]);

  useEffect(() => {
    if (Platform.OS !== "android") return;

    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (step.name === "scan" || step.name === "success") return false;
      go(scan);

      return true;
    });

    return () => subscription.remove();
  }, [go, step.name]);

  const toScan = () => go(scan);
  const toManual = () => go({ name: "manual", address: "", code: "" });

  if (step.name === "scan")
    return (
      <ScanStep
        onTarget={(target) => void preview(target, true)}
        onManual={toManual}
        onClose={close}
      />
    );

  if (step.name === "manual")
    return (
      <EntryStep
        key={`${step.address} ${step.code}`}
        initialAddress={step.address}
        initialCode={step.code}
        busy={busy}
        onBack={by === "address" ? close : toScan}
        onSubmit={(target) => void preview(target, false)}
      />
    );

  if (step.name === "checking")
    return (
      <StepScreen onBack={toScan}>
        <Heading
          title={`Asking ${hostAndPort(step.target.url).host}`}
          lead="Checking the code before anything is stored."
        />
        <Loading label="Waiting for an answer" />
      </StepScreen>
    );

  if (step.name === "confirm")
    return (
      <ConfirmStep
        preview={step.session.preview}
        deviceName={deviceName}
        onDeviceName={setDeviceName}
        busy={busy}
        onBack={toScan}
        onPair={() => void pair(step.session)}
      />
    );

  if (step.name === "success")
    return (
      <SuccessStep
        paired={step.paired}
        onOpenMissions={() => router.dismissTo("/")}
        onAddAnother={toScan}
      />
    );

  return (
    <FailureStep
      failure={step.failure}
      busy={busy}
      onBack={toScan}
      onRetry={() => void preview(step.target, false)}
      onEdit={() => edit(step.target)}
      onScanAgain={toScan}
    />
  );
}
