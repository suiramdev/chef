import {
  confirmableNetbirdHost,
  routeSendsTokenInClear,
  trustedOverlays,
} from "@chef/client-runtime/links";
import * as Clipboard from "expo-clipboard";
import { useState } from "react";

import { overlayDomains } from "../../model/pairing";
import {
  networkLabel,
  networkOf,
  type PairingTarget,
  readAddress,
  readCredential,
  readPairingLink,
} from "../../model/pairing-input";
import { toastError } from "../toast";
import { EntryStepView } from "./entry-step-view";

const encrypted = new Set(["overlay", "overlay-netbird", "overlay-tailscale"]);

export function EntryStep({
  initialAddress,
  initialCode,
  busy,
  onBack,
  onSubmit,
}: {
  readonly initialAddress: string;
  readonly initialCode: string;
  readonly busy: boolean;
  readonly onBack: () => void;
  readonly onSubmit: (target: PairingTarget) => void;
}) {
  const [address, setAddress] = useState(initialAddress);
  const [code, setCode] = useState(initialCode);
  const [problem, setProblem] = useState<"address" | "code" | null>(null);
  const [netbirdHost, setNetbirdHost] = useState<string | undefined>();
  const url = readAddress(address);
  const confirmable = url === null ? null : confirmableNetbirdHost(url);
  const unsafe =
    url !== null &&
    routeSendsTokenInClear({ url }, trustedOverlays({ url, netbirdHost }, overlayDomains));

  const network = url === null ? null : networkOf(url, overlayDomains);

  const submit = () => {
    const credential = readCredential(code);

    if (!url) setProblem("address");
    else if (!credential) setProblem("code");
    else if (!unsafe) onSubmit({ url, credential, netbirdHost });
  };

  const paste = async () => {
    const target = readPairingLink(await Clipboard.getStringAsync());

    if (target) onSubmit(target);
    else toastError("There’s no Chef pairing link on the clipboard.");
  };

  return (
    <EntryStepView
      address={address}
      code={code}
      problem={problem}
      unsafe={unsafe}
      confirmable={confirmable}
      confirmed={netbirdHost === confirmable}
      encryptedNetwork={network && encrypted.has(network) ? networkLabel(network) : null}
      busy={busy}
      onBack={onBack}
      onAddress={(value) => {
        const target = readPairingLink(value);

        if (target) onSubmit(target);
        else setAddress(value);

        setNetbirdHost(undefined);
        setProblem(null);
      }}
      onCode={(value) => {
        setCode(value);
        setProblem(null);
      }}
      onCodeBlur={() => {
        const credential = readCredential(code);

        if (credential?.kind === "code") setCode(credential.code);
      }}
      onConfirm={(confirmed) => setNetbirdHost(confirmed ? (confirmable ?? undefined) : undefined)}
      onPaste={() => void paste()}
      onSubmit={submit}
    />
  );
}
