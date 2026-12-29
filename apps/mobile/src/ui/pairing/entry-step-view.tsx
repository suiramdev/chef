import { StyleSheet, View } from "react-native";

import { Button, Switch } from "../controls";
import { Field } from "../field";
import { Group, Row } from "../list";
import { Heading, StepScreen } from "./steps-view";

const unsafeMessage =
  "Plain http would send the code readable on this network. Use a Tailscale or NetBird address, or an https URL.";

const confirmMessage =
  "Chef can’t tell if this private address is on NetBird. Confirm it below, or use an https URL.";

export function EntryStepView({
  address,
  code,
  problem = null,
  unsafe = false,
  confirmable,
  confirmed = false,
  encryptedNetwork,
  busy,
  onBack,
  onAddress,
  onCode,
  onCodeBlur,
  onConfirm,
  onPaste,
  onSubmit,
}: {
  readonly address: string;
  readonly code: string;
  readonly problem?: "address" | "code" | null;
  readonly unsafe?: boolean;
  readonly confirmable?: string | null;
  readonly confirmed?: boolean;
  readonly encryptedNetwork?: string | null;
  readonly busy: boolean;
  readonly onBack: () => void;
  readonly onAddress: (address: string) => void;
  readonly onCode: (code: string) => void;
  readonly onCodeBlur: () => void;
  readonly onConfirm: (confirmed: boolean) => void;
  readonly onPaste: () => void;
  readonly onSubmit: () => void;
}) {
  return (
    <StepScreen
      onBack={onBack}
      footer={<Button label="Connect" busy={busy} disabled={unsafe} onPress={onSubmit} />}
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
          onChangeText={onAddress}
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
            encryptedNetwork
              ? `${encryptedNetwork} address, encrypted.`
              : "An IP address or a name on Tailscale or NetBird, or an https URL."
          }
        />
        <Field
          label="Pairing code"
          mono
          value={code}
          onChangeText={onCode}
          onBlur={onCodeBlur}
          placeholder="7KQM-4XPD"
          autoCapitalize={code.length > 12 ? "none" : "characters"}
          autoCorrect={false}
          spellCheck={false}
          returnKeyType="go"
          onSubmitEditing={onSubmit}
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
                <Switch label="This is my NetBird address" value={confirmed} onChange={onConfirm} />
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
        <Row icon="paste" title="Paste a pairing link" trail="forward" onPress={onPaste} />
      </Group>
    </StepScreen>
  );
}

const styles = StyleSheet.create({
  confirm: { paddingBottom: 20 },
  form: { paddingHorizontal: 16, paddingTop: 24, paddingBottom: 20, gap: 20 },
});
