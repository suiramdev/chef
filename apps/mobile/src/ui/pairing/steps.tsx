import { listedMissions } from "@chef/client-runtime/listed-missions";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { askNotificationAccess } from "../../model/notifications";
import {
  reachTimeoutSeconds,
  type PairedEnvironment,
  type PairingPreview,
} from "../../model/pairing";
import { overlayDomains } from "../../model/pairing";
import type { PairingFailure } from "../../model/pairing-failure";
import {
  displayAddress,
  hostAndPort,
  networkLabel,
  networkOf,
  overlayName,
  platformLabel,
} from "../../model/pairing-input";
import { setPreferences, usePreferences } from "../../model/preferences";
import { useEnvironment } from "../../model/use-environments";
import { Button, Switch } from "../controls";
import { Mark, type Tone } from "../feedback";
import { Field } from "../field";
import { Icon, type IconName } from "../icon";
import { Group, Note, Row, SectionHeader } from "../list";
import { NavBar, Screen } from "../screen";
import { Txt } from "../text";

export function Heading({
  title,
  lead,
  icon,
  tone,
}: {
  readonly title: string;
  readonly lead?: string;
  readonly icon?: IconName;
  readonly tone?: Tone;
}) {
  return (
    <View style={styles.heading}>
      {icon ? (
        <View style={styles.mark}>
          <Mark icon={icon} tone={tone} />
        </View>
      ) : null}
      <Txt variant="display" accessibilityRole="header">
        {title}
      </Txt>
      {lead ? (
        <Txt tone="mutedForeground" style={styles.lead}>
          {lead}
        </Txt>
      ) : null}
    </View>
  );
}

export function StepScreen({
  onBack,
  children,
  footer,
}: {
  readonly onBack?: () => void;
  readonly children: ReactNode;
  readonly footer?: ReactNode;
}) {
  return (
    <Screen header={<NavBar back={onBack !== undefined} onBack={onBack} />} footer={footer}>
      {children}
    </Screen>
  );
}

const access = [
  {
    scope: "operate",
    title: "Read and operate",
    detail: "Missions, diffs, prompts, approvals and files",
  },
  { scope: "git", title: "Git", detail: "Commit, push, open and merge pull requests" },
  { scope: "terminal", title: "Terminal", detail: "Open a shell and run any command" },
  { scope: "admin", title: "Admin", detail: "Settings, projects, accounts and devices" },
] as const;

export function AccessRows({ scopes }: { readonly scopes: PairingPreview["scopes"] }) {
  const reads = !scopes.includes("operate");

  return (
    <Group>
      {access.map(({ scope, title, detail }) => {
        const readOnly = scope === "operate" && reads;
        const granted = readOnly || scopes.includes(scope);

        return (
          <Row
            key={scope}
            tone={granted ? "default" : "dim"}
            title={readOnly ? "Read" : title}
            detail={
              granted
                ? readOnly
                  ? "Missions, diffs and pull requests, without changing anything"
                  : detail
                : "Not granted"
            }
            media={
              <Icon
                icon={granted ? "check" : "close"}
                size={20}
                tone={granted ? "added" : "mutedForeground"}
              />
            }
          />
        );
      })}
    </Group>
  );
}

export function ConfirmStep({
  preview,
  deviceName,
  onDeviceName,
  busy,
  onBack,
  onPair,
}: {
  readonly preview: PairingPreview;
  readonly deviceName: string;
  readonly onDeviceName: (name: string) => void;
  readonly busy: boolean;
  readonly onBack: () => void;
  readonly onPair: () => void;
}) {
  const { machine } = preview;

  return (
    <StepScreen
      onBack={onBack}
      footer={<Button label="Pair this phone" busy={busy} onPress={onPair} />}
    >
      <Heading
        title={`Pair with ${machine.name}?`}
        lead="It answered with these details. Pair only if this is your computer or server."
      />
      <View style={styles.space} />
      <Group>
        <Row title="Computer" value={`${machine.name}, ${platformLabel(machine.platform)}`} />
        <Row title="Address" value={displayAddress(preview.url)} />
        <Row title="Network" value={networkLabel(preview.network)} />
      </Group>
      {preview.registersDevice ? (
        <View style={styles.form}>
          <Field
            label="Name of this phone"
            value={deviceName}
            onChangeText={onDeviceName}
            maxLength={64}
            returnKeyType="done"
            help={`How ${machine.name} lists it under Settings, Connections.`}
          />
        </View>
      ) : null}
      <SectionHeader title="This phone will be able to" />
      <AccessRows scopes={preview.scopes} />
      <Note>
        {preview.registersDevice
          ? "You choose this on the computer when you make the code."
          : "This is a daemon token. It isn’t listed under Settings, Devices."}
      </Note>
    </StepScreen>
  );
}

export function SuccessStep({
  paired,
  onOpenMissions,
  onAddAnother,
}: {
  readonly paired: PairedEnvironment;
  readonly onOpenMissions: () => void;
  readonly onAddAnother: () => void;
}) {
  const environment = useEnvironment(paired.key);
  const { notifyApprovals } = usePreferences();
  const missions = environment?.snapshot ? listedMissions(environment.snapshot).length : null;

  return (
    <StepScreen
      footer={
        <>
          <Button
            label="Open missions"
            onPress={() => {
              onOpenMissions();

              if (notifyApprovals) void askNotificationAccess().catch(() => undefined);
            }}
          />
          <Button label="Add another server" tone="ghost" onPress={onAddAnother} />
        </>
      }
    >
      <Heading
        icon="check"
        tone="good"
        title={`${paired.machine.name} is paired`}
        lead="Its missions are in the Missions tab. The key that opens it stays in this phone’s secure storage."
      />
      <View style={styles.space} />
      <Group>
        <Row
          icon="laptop"
          title={paired.machine.name}
          detail={
            missions === null
              ? "Loading its missions…"
              : `${missions} ${missions === 1 ? "mission" : "missions"}`
          }
          value={environment?.state === "connected" ? "Connected" : "Connecting"}
        />
      </Group>
      <View style={styles.gap} />
      <Group>
        <Row
          icon="notify"
          title="Tell me when an agent needs me"
          detail="While the app is running"
          control={
            <Switch
              label="Tell me when an agent needs me"
              value={notifyApprovals}
              onChange={(notify) => setPreferences({ notifyApprovals: notify })}
            />
          }
        />
      </Group>
    </StepScreen>
  );
}

export function FailureStep({
  failure,
  busy,
  onBack,
  onRetry,
  onEdit,
  onScanAgain,
}: {
  readonly failure: Exclude<PairingFailure, { kind: "unsafe-address" }>;
  readonly busy: boolean;
  readonly onBack: () => void;
  readonly onRetry: () => void;
  readonly onEdit: () => void;
  readonly onScanAgain: () => void;
}) {
  if (failure.kind === "unreachable") {
    const { host, port } = hostAndPort(failure.target.url);
    const network = networkOf(failure.target.url, overlayDomains);
    const overlay = network.startsWith("overlay") ? overlayName(network) : null;

    return (
      <StepScreen
        onBack={onBack}
        footer={
          <>
            <Button label="Try again" icon="retry" busy={busy} onPress={onRetry} />
            <Button label="Edit address" tone="secondary" onPress={onEdit} />
          </>
        }
      >
        <Heading
          icon="wifi-off"
          tone="bad"
          title={`Can’t reach ${host}`}
          lead={`Nothing answered on port ${port}${failure.timedOut ? ` after ${reachTimeoutSeconds} seconds` : ""}. Your code still works until it expires.`}
        />
        <SectionHeader title="Check these" />
        <Group>
          <Row
            icon={overlay ? "shield" : "wifi"}
            title={overlay ? `${overlay} on this phone` : "The network"}
            detail={
              overlay
                ? `Open ${overlay} and check that this phone and the computer are on the same network.`
                : "This phone must be able to open that address."
            }
          />
          <Row
            icon="laptop"
            title="Chef lets devices connect"
            detail="On the computer: Settings, Connections, Let paired devices connect."
          />
        </Group>
      </StepScreen>
    );
  }

  if (failure.kind === "code-unusable")
    return (
      <StepScreen
        onBack={onBack}
        footer={
          <>
            <Button label="Scan again" icon="qr-code" onPress={onScanAgain} />
            <Button label="Enter address" tone="secondary" onPress={onEdit} />
          </>
        }
      >
        <Heading
          icon="elapsed"
          tone="warn"
          title="This code no longer works"
          lead={`${failure.machineName ?? "The computer"} answered, but the code expired or was used already. Codes last 5 minutes and work once.`}
        />
        <View style={styles.space} />
        <Group>
          <Row
            icon="laptop"
            title="Make a new one"
            detail="On the computer: Settings, Connections, Pair a device. On a server: chef-daemon pair."
          />
        </Group>
      </StepScreen>
    );

  if (failure.kind === "refused")
    return (
      <StepScreen
        onBack={onBack}
        footer={
          <>
            <Button label="Edit code" onPress={onEdit} />
            <Button label="Scan again" tone="secondary" icon="qr-code" onPress={onScanAgain} />
          </>
        }
      >
        <Heading
          icon="lock"
          tone="bad"
          title="Token refused"
          lead={`${hostAndPort(failure.target.url).host} answered but didn’t accept this token. Check it on the server, or make a pairing code.`}
        />
      </StepScreen>
    );

  return (
    <StepScreen
      onBack={onBack}
      footer={
        <>
          <Button label="Try again" icon="retry" busy={busy} onPress={onRetry} />
          <Button label="Scan again" tone="secondary" icon="qr-code" onPress={onScanAgain} />
        </>
      }
    >
      <Heading
        icon={failure.kind === "incompatible" ? "upgrade" : "warning"}
        tone={failure.kind === "incompatible" ? "warn" : "bad"}
        title={failure.kind === "incompatible" ? "Update Chef" : "Pairing failed"}
        lead={failure.detail}
      />
    </StepScreen>
  );
}

const styles = StyleSheet.create({
  heading: { paddingHorizontal: 16, paddingTop: 12 },
  mark: { marginBottom: 18 },
  lead: { marginTop: 8 },
  space: { height: 22 },
  gap: { height: 12 },
  form: { paddingHorizontal: 16, paddingTop: 20 },
});
