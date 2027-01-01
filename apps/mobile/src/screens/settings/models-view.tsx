import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { themed } from "../../lib/theme";
import { SwitchRow } from "../../settings/parts";
import { Button } from "../../ui/controls";
import { Banner, Loading, Pill, Problem } from "../../ui/feedback";
import { Field } from "../../ui/field";
import { Group, Note, Row, SectionHeader } from "../../ui/list";
import { ProviderLogo } from "../../ui/provider-logo";
import { Sheet } from "../../ui/sheet";
import { Txt } from "../../ui/text";

const accountStates = {
  ready: null,
  "used-up": "Used up",
  "signed-out": "Signed out",
  paused: "Paused",
} as const;

export type AccountState = keyof typeof accountStates;

export function ModelsView({
  models,
  accounts,
  policies,
  editable,
  problem,
  loading = false,
  refreshing = false,
  busy = false,
  firstModel = false,
  noAgent = false,
  onAddModel,
  onAddAccount,
  onRefreshUsage,
  onRetry,
  titleModel,
  explorationModel,
  effortLimit,
  picker,
  onTitleModel,
  onExplorationModel,
  onEffortLimit,
  onPicker,
  sheets,
}: {
  readonly models?: ReactNode;
  readonly accounts?: ReactNode;
  readonly policies: ReactNode;
  readonly editable: boolean;
  readonly problem?: string | null;
  readonly loading?: boolean;
  readonly refreshing?: boolean;
  readonly busy?: boolean;
  readonly firstModel?: boolean;
  readonly noAgent?: boolean;
  readonly onAddModel?: () => void;
  readonly onAddAccount: () => void;
  readonly onRefreshUsage: () => void;
  readonly onRetry: () => void;
  readonly titleModel: string;
  readonly explorationModel: string;
  readonly effortLimit?: string;
  readonly picker: string;
  readonly onTitleModel: () => void;
  readonly onExplorationModel: () => void;
  readonly onEffortLimit: () => void;
  readonly onPicker: () => void;
  readonly sheets?: ReactNode;
}) {
  return (
    <>
      <SectionHeader title="Model order" />
      <Group>
        {models}
        {onAddModel ? (
          <Row
            icon="add"
            title={firstModel ? "Choose a first model" : "Add fallback model"}
            onPress={onAddModel}
          />
        ) : null}
      </Group>
      <Note>New conversations start with the first model. The others are fallbacks.</Note>
      <SectionHeader
        title="Accounts"
        action={
          editable ? (
            <Button
              label="Refresh usage"
              size="sm"
              tone="ghost"
              busy={refreshing}
              disabled={busy}
              onPress={onRefreshUsage}
            />
          ) : undefined
        }
      />
      {problem ? (
        <Problem message={problem} onRetry={onRetry} />
      ) : loading ? (
        <Loading label="Loading accounts" />
      ) : noAgent ? (
        <Note>
          Chef found no coding agent on this server. Install Claude Code, Codex, OpenCode or
          Antigravity there, then sign in here.
        </Note>
      ) : (
        <Group>
          {accounts}
          {editable ? <Row icon="add" title="Add an account" onPress={onAddAccount} /> : null}
        </Group>
      )}
      <SectionHeader title="When a quota runs out" />
      <Group>{policies}</Group>
      <SectionHeader title="More" />
      <Group>
        <Row
          title="Title model"
          detail="Names new conversations in the background"
          value={titleModel}
          trail={editable ? "choose" : undefined}
          onPress={editable ? onTitleModel : undefined}
        />
        <Row
          title="Exploration model"
          detail="Runs the sub-agents that only read"
          value={explorationModel}
          trail={editable ? "choose" : undefined}
          onPress={editable ? onExplorationModel : undefined}
        />
        {effortLimit === undefined ? null : (
          <Row
            title="Auto effort limit"
            detail="The highest effort Auto can pick"
            value={effortLimit}
            trail={editable ? "choose" : undefined}
            onPress={editable ? onEffortLimit : undefined}
          />
        )}
        <Row title="Models in the picker" value={picker} trail="forward" onPress={onPicker} />
      </Group>
      {sheets}
    </>
  );
}

const policyTexts = {
  switchAccounts: {
    title: "Switch to the next account",
    detail: "Same model, next account for the same agent.",
  },
  switchModels: {
    title: "Then switch to the next model",
    detail: "Off pauses the conversation until a quota resets.",
  },
  billedLast: {
    title: "Keep accounts billed per use for last",
    detail: "Uses up your plans first, then asks before it spends on an API key.",
  },
} as const;

export function PolicyRowView({
  policy,
  value,
  editable,
  onChange,
}: {
  readonly policy: keyof typeof policyTexts;
  readonly value: boolean;
  readonly editable: boolean;
  readonly onChange: (value: boolean) => Promise<boolean>;
}) {
  const { title, detail } = policyTexts[policy];

  return (
    <SwitchRow
      title={title}
      detail={detail}
      value={value}
      disabled={!editable}
      onChange={onChange}
    />
  );
}

export function OrderedModelView({
  provider,
  name,
  detail,
  effort,
  inUse,
  usable,
  onPress,
}: {
  readonly provider: string;
  readonly name: string;
  readonly detail?: string;
  readonly effort?: string | null;
  readonly inUse: boolean;
  readonly usable: boolean;
  readonly onPress?: () => void;
}) {
  return (
    <Row
      media={<ProviderLogo provider={provider} />}
      title={name}
      badge={inUse ? <Pill label="In use" tone="good" /> : undefined}
      detail={detail}
      value={effort}
      tone={usable ? "default" : "dim"}
      trail={onPress ? "forward" : undefined}
      onPress={onPress}
    />
  );
}

export function AccountRowView({
  provider,
  name,
  detail,
  state = "ready",
  used,
  onPress,
}: {
  readonly provider: string;
  readonly name: string;
  readonly detail: string;
  readonly state?: AccountState;
  readonly used?: number;
  readonly onPress?: () => void;
}) {
  const label = accountStates[state];

  return (
    <Row
      media={<ProviderLogo provider={provider} />}
      title={name}
      badge={label ? <Pill label={label} tone="warn" /> : undefined}
      detail={detail}
      value={used === undefined ? undefined : `${Math.round(used)}%`}
      trail={onPress ? "forward" : undefined}
      onPress={onPress}
    />
  );
}

export function MoveRowsView({
  index,
  count,
  onMove,
}: {
  readonly index: number;
  readonly count: number;
  readonly onMove: (to: number) => void;
}) {
  return (
    <>
      {index > 0 ? <Row title="Use first" icon="star" onPress={() => onMove(0)} /> : null}
      {index > 1 ? <Row title="Move up" icon="arrow-up" onPress={() => onMove(index - 1)} /> : null}
      {index < count - 1 ? (
        <Row title="Move down" icon="arrow-down" onPress={() => onMove(index + 1)} />
      ) : null}
    </>
  );
}

export function UsageView({ children }: { readonly children: ReactNode }) {
  const styles = useStyles();

  return <View style={styles.usage}>{children}</View>;
}

const limitLabels = {
  allowed: "Within limit",
  warning: "Close to limit",
  reached: "Limit reached",
} as const;

export function UsageWindowView({
  label,
  used,
  status,
  resets,
}: {
  readonly label: string;
  readonly used: number | null;
  readonly status: keyof typeof limitLabels;
  readonly resets?: string | null;
}) {
  const styles = useStyles();

  return (
    <View style={styles.window}>
      <View style={styles.line}>
        <Txt variant="small">{label}</Txt>
        <Txt variant="small" tone="mutedForeground">
          {`${used === null ? limitLabels[status] : `${Math.round(used)}% used`}${resets ? `, resets ${resets}` : ""}`}
        </Txt>
      </View>
      {used === null ? null : (
        <View style={styles.track}>
          <View
            style={[
              styles.fill,
              used >= 90 && styles.full,
              { width: `${Math.min(100, Math.max(0, used))}%` },
            ]}
          />
        </View>
      )}
    </View>
  );
}

export function OrderedModelSheet({
  open,
  name,
  index,
  count,
  efforts,
  onMove,
  onRemove,
  onClose,
}: {
  readonly open: boolean;
  readonly name: string;
  readonly index: number;
  readonly count: number;
  readonly efforts?: ReactNode;
  readonly onMove: (to: number) => void;
  readonly onRemove: () => void;
  readonly onClose: () => void;
}) {
  return (
    <Sheet open={open} title={name} onClose={onClose}>
      <Group>
        <MoveRowsView index={index} count={count} onMove={onMove} />
        <Row title="Remove" icon="delete" tone="destructive" onPress={onRemove} />
      </Group>
      {efforts ? (
        <>
          <SectionHeader title="Effort" />
          <Group>{efforts}</Group>
        </>
      ) : null}
    </Sheet>
  );
}

export function AccountSheet({
  open,
  account,
  name,
  state = "ready",
  method = "oauth",
  editable,
  index,
  count,
  renaming = false,
  usage,
  onName,
  onSaveName,
  onMove,
  onSignIn,
  onPause,
  onRemove,
  onClose,
}: {
  readonly open: boolean;
  readonly account?: string;
  readonly name: string;
  readonly state?: AccountState;
  readonly method?: "oauth" | "api_key";
  readonly editable: boolean;
  readonly index: number;
  readonly count: number;
  readonly renaming?: boolean;
  readonly usage?: ReactNode;
  readonly onName: (name: string) => void;
  readonly onSaveName: () => void;
  readonly onMove: (to: number) => void;
  readonly onSignIn: () => void;
  readonly onPause: () => void;
  readonly onRemove: () => void;
  readonly onClose: () => void;
}) {
  return (
    <Sheet open={open} title={account} onClose={onClose}>
      {open ? (
        <>
          {state === "signed-out" ? (
            <View style={sheet.pad}>
              <Banner
                tone="warn"
                icon="lock"
                title="Signed out"
                detail="Chef skips it until you sign in again."
              />
            </View>
          ) : null}
          {usage}
          {editable ? (
            <>
              <View style={sheet.pad}>
                <Field label="Name" value={name} onChangeText={onName} maxLength={64} />
                {name.trim() && name.trim() !== account ? (
                  <Button label="Save name" size="sm" busy={renaming} onPress={onSaveName} />
                ) : null}
              </View>
              <Group>
                <MoveRowsView index={index} count={count} onMove={onMove} />
                <Row
                  title={method === "api_key" ? "Enter a new key" : "Sign in again"}
                  icon="lock"
                  onPress={onSignIn}
                />
                <Row
                  title={state === "paused" ? "Resume" : "Pause"}
                  icon={state === "paused" ? "progress" : "stop-circle"}
                  onPress={onPause}
                />
                <Row
                  title="Remove account"
                  detail="Chef forgets it. The account itself isn’t affected."
                  icon="delete"
                  tone="destructive"
                  onPress={onRemove}
                />
              </Group>
            </>
          ) : null}
        </>
      ) : null}
    </Sheet>
  );
}

const sheet = StyleSheet.create({ pad: { paddingHorizontal: 16, paddingBottom: 14, gap: 10 } });

const useStyles = themed((colors) =>
  StyleSheet.create({
    usage: { paddingHorizontal: 20, paddingBottom: 16, gap: 12 },
    window: { gap: 5 },
    line: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
    track: { height: 6, borderRadius: 3, backgroundColor: colors.active, overflow: "hidden" },
    fill: { height: 6, borderRadius: 3, backgroundColor: colors.accent },
    full: { backgroundColor: colors.warning },
  }),
);
