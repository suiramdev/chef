import type { TransportState } from "@chef/client-runtime/connection";
import { missionActivityStatuses } from "@chef/domain";
import { Platform, StyleSheet, Text, View } from "react-native";

import { colors, fonts } from "../../lib/theme";
import type { EnvironmentView } from "../../model/environments";
import { overlayDomains, type PairedEnvironment, reachTimeoutSeconds } from "../../model/pairing";
import type { PairingFailure } from "../../model/pairing-failure";
import {
  displayAddress,
  hostAndPort,
  networkLabel,
  networkOf,
  overlayName,
  platformLabel,
} from "../../model/pairing-input";
import { useEnvironment } from "../../model/use-environments";
import { Icon, type IconName } from "../icons";
import {
  ActionButton,
  DetailRow,
  Group,
  Heading,
  Mark,
  pairingStyles,
  Pill,
  StepScreen,
} from "./parts";

const keyStore = Platform.select({
  ios: "this phone's Keychain",
  android: "this phone's Keystore",
  default: "this browser's storage",
});

function activitySummary(environment: EnvironmentView | null): string | null {
  const snapshot = environment?.snapshot;

  if (!snapshot) return null;

  const missions = snapshot.missions.filter((mission) => mission.archivedAt === null).length;
  const running = [...missionActivityStatuses(snapshot.activity).values()].filter(
    (status) => status === "running",
  ).length;

  const counted = `${missions} ${missions === 1 ? "mission" : "missions"}`;

  return running > 0 ? `${counted}, ${running} running` : counted;
}

const statePills: Record<TransportState, { label: string; tone: "ok" | "bad" | "neutral" }> = {
  idle: { label: "Idle", tone: "neutral" },
  connecting: { label: "Connecting", tone: "neutral" },
  connected: { label: "Online", tone: "ok" },
  offline: { label: "Offline", tone: "neutral" },
  incompatible: { label: "Update needed", tone: "bad" },
  unauthorized: { label: "Token refused", tone: "bad" },
  revoked: { label: "Access revoked", tone: "bad" },
};

export function SuccessStep({
  paired,
  onOpenMissions,
  onDone,
}: {
  readonly paired: PairedEnvironment;
  readonly onOpenMissions: () => void;
  readonly onDone: () => void;
}) {
  const environment = useEnvironment(paired.key);
  const pill = statePills[environment?.state ?? "connected"];
  const summary = [platformLabel(paired.machine.platform), activitySummary(environment)]
    .filter(Boolean)
    .join(" · ");

  return (
    <StepScreen
      footer={
        <>
          <ActionButton label="Open Missions" onPress={onOpenMissions} />
          <ActionButton label="Done" variant="ghost" onPress={onDone} />
        </>
      }
    >
      <View style={styles.successTop}>
        <Heading
          mark={<Mark icon="check" tone="ok" />}
          title={`${paired.machine.name} is paired`}
          lead={`Its missions now show up in Missions. The token is in ${keyStore}${paired.usedCode ? "; the code is used up" : ""}.`}
        />
      </View>
      <View style={styles.groupSpace}>
        <Group>
          <View style={styles.summary}>
            <View style={styles.flex}>
              <Text style={styles.summaryName} numberOfLines={1}>
                {paired.machine.name}
              </Text>
              <Text style={pairingStyles.small} numberOfLines={1}>
                {summary}
              </Text>
            </View>
            <Pill label={pill.label} tone={pill.tone} dot={pill.tone === "ok"} />
          </View>
          <DetailRow label="Route">
            <Text style={[pairingStyles.valueText, styles.mono]} numberOfLines={1}>
              {displayAddress(paired.url)} · {networkLabel(paired.network)}
            </Text>
          </DetailRow>
          <DetailRow label="Scopes">
            <Text style={[pairingStyles.valueText, styles.muted]}>{paired.scopes.join(", ")}</Text>
          </DetailRow>
        </Group>
      </View>
    </StepScreen>
  );
}

function Check({
  icon,
  title,
  detail,
}: {
  readonly icon: IconName;
  readonly title: string;
  readonly detail: string;
}) {
  return (
    <View style={styles.check}>
      <View style={styles.checkIcon}>
        <Icon name={icon} size={20} color={colors.mutedForeground} />
      </View>
      <View style={styles.flex}>
        <Text style={styles.checkTitle}>{title}</Text>
        <Text style={[pairingStyles.small, styles.checkDetail]}>{detail}</Text>
      </View>
    </View>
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
  const back = { label: "Scan", onPress: onBack };
  const scanAgain = (variant: "primary" | "ghost") => (
    <ActionButton label="Scan again" icon="scan-qr-code" variant={variant} onPress={onScanAgain} />
  );

  if (failure.kind === "unreachable") {
    const { host, port } = hostAndPort(failure.target.url);
    const network = networkOf(failure.target.url, overlayDomains);
    const usesCode = failure.target.credential.kind !== "token";
    const lead = [
      failure.timedOut
        ? `No answer on port ${port} after ${reachTimeoutSeconds} seconds.`
        : `Nothing answered on port ${port}.`,
      usesCode ? "The code is still good until it expires on the Mac." : null,
    ]
      .filter(Boolean)
      .join(" ");

    return (
      <StepScreen
        back={back}
        footer={
          <>
            <ActionButton label="Try again" icon="refresh-cw" busy={busy} onPress={onRetry} />
            <ActionButton label="Edit address" variant="ghost" onPress={onEdit} />
          </>
        }
      >
        <Heading
          mark={<Mark icon="wifi-off" tone="bad" />}
          title={`Can't reach ${host}`}
          lead={lead}
        />
        <View style={styles.groupSpace}>
          <Group indent>
            {network.startsWith("overlay") ? (
              <Check
                icon="shield-check"
                title={`${overlayName(network)} on this phone`}
                detail={`Open the ${overlayName(network)} app and check it's connected to the same network as the Mac.`}
              />
            ) : null}
            <Check
              icon="server"
              title="Chef listening on the Mac"
              detail="Settings, Devices: Listen on the network is on, on this address."
            />
          </Group>
        </View>
      </StepScreen>
    );
  }

  if (failure.kind === "code-unusable")
    return (
      <StepScreen back={back} footer={scanAgain("primary")}>
        <Heading
          mark={<Mark icon="hourglass" tone="warn" />}
          title="This code no longer works"
          lead={`${failure.machineName ?? "The computer"} answered, but the code expired or was already used. Codes last 5 minutes and work once.`}
        />
        <View style={styles.groupSpace}>
          <Group>
            <View style={styles.newCode}>
              <Text style={pairingStyles.primaryText}>Make a new one on the Mac</Text>
              <Text style={pairingStyles.small}>Settings, Devices, Pair a device</Text>
            </View>
          </Group>
        </View>
      </StepScreen>
    );

  if (failure.kind === "refused") {
    const { host } = hostAndPort(failure.target.url);

    return (
      <StepScreen
        back={back}
        footer={
          <>
            <ActionButton label="Edit token" onPress={onEdit} />
            {scanAgain("ghost")}
          </>
        }
      >
        <Heading
          mark={<Mark icon="lock" tone="bad" />}
          title="Token refused"
          lead={`${host} answered but didn't accept this token. Check CHEF_DAEMON_TOKEN on the daemon, or make a new code on the Mac.`}
        />
      </StepScreen>
    );
  }

  return (
    <StepScreen
      back={back}
      footer={
        <>
          <ActionButton label="Try again" icon="refresh-cw" busy={busy} onPress={onRetry} />
          {scanAgain("ghost")}
        </>
      }
    >
      <Heading
        mark={<Mark icon="circle-alert" tone="bad" />}
        title={failure.kind === "incompatible" ? "Update Chef" : "Pairing failed"}
        lead={failure.detail}
      />
    </StepScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  mono: { fontFamily: fonts.mono, fontSize: 13 },
  muted: { color: colors.mutedForeground },
  successTop: { paddingTop: 56 },
  groupSpace: { marginTop: 14 },
  summary: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingTop: 12,
    paddingBottom: 10,
    paddingLeft: 16,
    paddingRight: 14,
  },
  summaryName: { color: colors.foreground, fontSize: 16, lineHeight: 21, fontWeight: "500" },
  check: { flexDirection: "row", gap: 12, paddingVertical: 12, paddingHorizontal: 16 },
  checkIcon: { marginTop: 2 },
  checkTitle: { color: colors.foreground, fontSize: 15, lineHeight: 20, fontWeight: "500" },
  checkDetail: { marginTop: 2 },
  newCode: { paddingVertical: 9, paddingHorizontal: 16 },
});
