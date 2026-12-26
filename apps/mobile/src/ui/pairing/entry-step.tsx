import {
  confirmableNetbirdHost,
  routeSendsTokenInClear,
  trustedOverlays,
} from "@chef/client-runtime/links";
import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { overlayDomains } from "../../model/pairing";
import {
  networkLabel,
  networkOf,
  type PairingTarget,
  readAddress,
  readCredential,
  readPairingLink,
} from "../../model/pairing-input";
import { Button, Switch } from "../controls";
import { Field } from "../field";
import { Group, Row } from "../list";
import { toastError } from "../toast";
import { Heading, StepScreen } from "./steps";

const unsafeMessage =
  "Plain http would send the code readable on this network. Use a Tailscale or NetBird address, or an https URL.";

const confirmMessage =
  "Chef can’t tell if this private address is on NetBird. Confirm it below, or use an https URL.";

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
    <StepScreen
      onBack={onBack}
      footer={<Button label="Connect" busy={busy} disabled={unsafe} onPress={submit} />}
    >
      <Heading
        title="Enter the address"
        lead="Copy the two lines under the QR code on your computer."
      />
      <View style={styles.form}>
        <Field
          label="Address"
          mono
          value={address}
          onChangeText={(value) => {
            const target = readPairingLink(value);

            if (target) onSubmit(target);
            else setAddress(value);

            setNetbirdHost(undefined);
            setProblem(null);
          }}
          placeholder="100.92.41.17:8787"
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          keyboardType="url"
          textContentType="URL"
          returnKeyType="next"
          warning={unsafe ? (confirmable ? confirmMessage : unsafeMessage) : null}
          error={
            problem === "address" ? "Enter the address shown there, like 100.92.41.17:8787." : null
          }
          help={
            network && encrypted.has(network)
              ? `${networkLabel(network)} address, encrypted.`
              : "An IP address or a name on Tailscale or NetBird, or an https URL."
          }
        />
        <Field
          label="Pairing code"
          mono
          value={code}
          onChangeText={(value) => {
            setCode(value);
            setProblem(null);
          }}
          onBlur={() => {
            const credential = readCredential(code);

            if (credential?.kind === "code") setCode(credential.code);
          }}
          placeholder="7KQM-4XPD"
          autoCapitalize={code.length > 12 ? "none" : "characters"}
          autoCorrect={false}
          spellCheck={false}
          returnKeyType="go"
          onSubmitEditing={submit}
          error={problem === "code" ? "Enter the 8 characters, like 7KQM-4XPD." : null}
          help="8 characters. Works once, for 5 minutes. A daemon token works too."
        />
      </View>
      {confirmable ? (
        <View style={styles.confirm}>
          <Group>
            <Row
              icon="shield"
              title="This is my NetBird address"
              detail={`Chef will use http with ${confirmable}. Keep NetBird on when you use this server: on another network, your access key could be read.`}
              detailLines={4}
              control={
                <Switch
                  label="This is my NetBird address"
                  value={netbirdHost === confirmable}
                  onChange={(confirmed) => setNetbirdHost(confirmed ? confirmable : undefined)}
                />
              }
            />
          </Group>
        </View>
      ) : null}
      <Group>
        <Row
          icon="laptop"
          title="Where to find these"
          detail="In Chef on the computer: Settings, Connections, Pair a device. On a server: chef-daemon pair."
        />
        <Row
          icon="paste"
          title="Paste a pairing link"
          trail="forward"
          onPress={() => void paste()}
        />
      </Group>
    </StepScreen>
  );
}

const styles = StyleSheet.create({
  confirm: { paddingBottom: 20 },
  form: { paddingHorizontal: 16, paddingTop: 24, paddingBottom: 20, gap: 20 },
});
