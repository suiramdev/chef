import type { CommandScope } from "@chef/protocol";
import { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";

import { colors, fonts } from "../../lib/theme";
import type { PairingPreview } from "../../model/pairing";
import {
  computerName,
  displayAddress,
  isSensitive,
  networkLabel,
  platformLabel,
} from "../../model/pairing-input";
import { Icon, type IconName } from "../icons";
import {
  ActionButton,
  DetailRow,
  Group,
  GroupHeader,
  Heading,
  pairingStyles,
  StepScreen,
} from "./parts";

const grantable: ReadonlyArray<CommandScope> = ["operate", "git", "terminal", "admin"];

function sensitiveRow(scope: CommandScope, machine: string) {
  if (scope === "terminal")
    return {
      icon: "terminal" as const,
      title: "Terminal",
      detail: `Open a shell on ${machine}, run any command`,
    };

  if (scope === "git")
    return {
      icon: "triangle-alert" as const,
      title: "Git",
      detail: `Commit, push and switch branches on ${machine}`,
    };

  return {
    icon: "triangle-alert" as const,
    title: "Admin",
    detail: "Change settings, pair and revoke other devices",
  };
}

function ScopeRow({
  icon,
  tone,
  title,
  detail,
  sensitive = false,
}: {
  readonly icon: IconName;
  readonly tone: "granted" | "sensitive" | "denied";
  readonly title: string;
  readonly detail: string;
  readonly sensitive?: boolean;
}) {
  const iconColor =
    tone === "granted" ? colors.success : tone === "sensitive" ? colors.warning : colors.faint;

  return (
    <View style={styles.scope}>
      <Icon name={icon} size={18} color={iconColor} strokeWidth={tone === "granted" ? 2.25 : 2} />
      <View style={styles.scopeText}>
        <View style={styles.scopeTitleRow}>
          <Text style={[pairingStyles.primaryText, tone === "denied" && styles.faint]}>
            {title}
          </Text>
          {sensitive ? (
            <View style={styles.sensitive}>
              <Text style={styles.sensitiveLabel}>Sensitive</Text>
            </View>
          ) : null}
        </View>
        <Text style={[pairingStyles.small, tone === "denied" && styles.faint]} numberOfLines={2}>
          {detail}
        </Text>
      </View>
    </View>
  );
}

function DeviceNameRow({
  value,
  onChange,
}: {
  readonly value: string;
  readonly onChange: (name: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);

  const finish = () => {
    const name = draft.trim();
    onChange(name === "" ? value : name);
    setDraft(name === "" ? value : name);
    setEditing(false);
  };

  if (!editing)
    return (
      <DetailRow
        label="Shown there as"
        accessibilityLabel={`Shown there as ${value}. Rename`}
        onPress={() => setEditing(true)}
      >
        <Text style={pairingStyles.valueText} numberOfLines={1}>
          {value}
        </Text>
      </DetailRow>
    );

  return (
    <DetailRow label="Shown there as">
      <TextInput
        accessibilityLabel="Name shown on the computer"
        value={draft}
        onChangeText={setDraft}
        onBlur={finish}
        onSubmitEditing={finish}
        autoFocus
        selectTextOnFocus
        maxLength={64}
        returnKeyType="done"
        style={styles.nameInput}
      />
    </DetailRow>
  );
}

export function ConfirmStep({
  preview,
  deviceName,
  onDeviceName,
  busy,
  onBack,
  onPair,
  onCancel,
}: {
  readonly preview: PairingPreview;
  readonly deviceName: string;
  readonly onDeviceName: (name: string) => void;
  readonly busy: boolean;
  readonly onBack: () => void;
  readonly onPair: () => void;
  readonly onCancel: () => void;
}) {
  const { machine, scopes } = preview;
  const operate = scopes.includes("operate");
  const sensitive = scopes.filter(isSensitive);
  const missing = grantable.filter((scope) => !scopes.includes(scope));
  const computer = computerName(machine);
  const where = computer === "the Mac" ? "that Mac" : machine.name;

  return (
    <StepScreen
      back={{ label: "Scan", onPress: onBack }}
      footer={
        <>
          <ActionButton label="Pair this phone" busy={busy} onPress={onPair} />
          <ActionButton label="Cancel" variant="ghost" onPress={onCancel} />
        </>
      }
    >
      <Heading
        title={`Pair with ${machine.name}?`}
        lead={
          preview.registersDevice
            ? `The daemon answered with these details. Pair only if you just made this code on ${where}.`
            : "The daemon answered with these details. Pair only if you set up this daemon yourself."
        }
      />
      <View style={styles.details}>
        <Group>
          <DetailRow label="Machine">
            <Text style={pairingStyles.valueText} numberOfLines={1}>
              {machine.name} · {platformLabel(machine.platform)}
            </Text>
          </DetailRow>
          <DetailRow label="Address">
            <Text style={[pairingStyles.valueText, styles.mono]} numberOfLines={1}>
              {displayAddress(preview.url)}
            </Text>
          </DetailRow>
          <DetailRow label="Network">
            <Text style={pairingStyles.valueText}>{networkLabel(preview.network)}</Text>
          </DetailRow>
          {preview.registersDevice ? (
            <DeviceNameRow value={deviceName} onChange={onDeviceName} />
          ) : null}
        </Group>
      </View>
      <GroupHeader>This phone will be able to</GroupHeader>
      <Group indent>
        {sensitive.length > 0 ? (
          <ScopeRow
            icon="check"
            tone="granted"
            title={operate ? "Read and operate" : "Read"}
            detail={
              operate
                ? "Missions, diffs, prompts, approvals, runs"
                : "Missions, transcripts, diffs, pull requests"
            }
          />
        ) : (
          <ScopeRow
            icon="check"
            tone="granted"
            title="Read"
            detail="Missions, transcripts, diffs, pull requests"
          />
        )}
        {sensitive.length === 0 && operate ? (
          <ScopeRow
            icon="check"
            tone="granted"
            title="Operate"
            detail="Prompts, approvals, start and stop runs"
          />
        ) : null}
        {sensitive.map((scope) => (
          <ScopeRow key={scope} tone="sensitive" sensitive {...sensitiveRow(scope, machine.name)} />
        ))}
        {missing.length > 0 ? (
          <ScopeRow icon="x" tone="denied" title="Not granted" detail={missing.join(", ")} />
        ) : null}
      </Group>
      {sensitive.length > 0 ? (
        <View style={styles.warning} accessibilityRole="alert">
          <View style={styles.warningIcon}>
            <Icon name="triangle-alert" size={16} color={colors.warningInk} />
          </View>
          <Text style={styles.warningText}>
            Keep this phone locked. Anyone holding it can{" "}
            {sensitive.includes("terminal") ? "run commands on" : "change"} {computer}.
          </Text>
        </View>
      ) : null}
    </StepScreen>
  );
}

const styles = StyleSheet.create({
  details: { marginTop: 10 },
  mono: { fontFamily: fonts.mono, fontSize: 13 },
  faint: { color: colors.faint },
  scope: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingVertical: 9,
    paddingLeft: 16,
    paddingRight: 14,
  },
  scopeText: { flex: 1 },
  scopeTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  sensitive: {
    height: 20,
    paddingHorizontal: 7,
    borderRadius: 6,
    backgroundColor: colors.warningTint,
    justifyContent: "center",
  },
  sensitiveLabel: { color: colors.warningInk, fontSize: 12, fontWeight: "500" },
  warning: { flexDirection: "row", gap: 8, marginTop: 12, marginHorizontal: 32 },
  warningIcon: { marginTop: 1 },
  warningText: { flex: 1, color: colors.warningInk, fontSize: 13, lineHeight: 18 },
  nameInput: {
    flex: 1,
    minHeight: 34,
    color: colors.foreground,
    fontSize: 15,
    textAlign: "right",
    paddingVertical: 4,
  },
});
