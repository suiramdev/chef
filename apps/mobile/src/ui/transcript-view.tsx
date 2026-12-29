import { type ReactNode, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { fonts, radius, themed } from "../lib/theme";
import { Button, Spinner } from "./controls";
import { Banner } from "./feedback";
import { Icon, type IconName } from "./icon";
import { Txt } from "./text";

export function MarkerView({
  icon,
  children,
  onPress,
  tone = "mutedForeground",
}: {
  readonly icon: IconName;
  readonly children: ReactNode;
  readonly onPress?: () => void;
  readonly tone?: "mutedForeground" | "removed";
}) {
  const styles = useStyles();

  return (
    <Pressable
      accessibilityRole={onPress ? "button" : undefined}
      disabled={!onPress}
      onPress={onPress}
      style={styles.marker}
    >
      <Icon icon={icon} size={17} tone={tone} style={styles.markerIcon} />
      <Txt variant="small" tone={tone} style={styles.fill}>
        {children}
      </Txt>
      {onPress ? <Icon icon="forward" size={15} tone="mutedForeground" /> : null}
    </Pressable>
  );
}

const runLabels = {
  preparing: "In progress",
  running: "In progress",
  "awaiting-approval": "Waiting",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Stopped",
  interrupted: "Stopped",
} as const;

export type RunStatus = keyof typeof runLabels;

export function RunStateView({ status }: { readonly status: RunStatus }) {
  const styles = useStyles();

  return (
    <View style={styles.state}>
      {status === "running" || status === "preparing" ? <Spinner size={13} /> : null}
      <Txt variant="caption" tone={status === "failed" ? "removed" : "mutedForeground"}>
        {runLabels[status]}
      </Txt>
    </View>
  );
}

export function HandOffsView({ children }: { readonly children: ReactNode }) {
  const styles = useStyles();

  return <View style={styles.handOffs}>{children}</View>;
}

export function HandOffRowView({
  icon,
  title,
  status,
  disabled = false,
  onPress,
}: {
  readonly icon: IconName;
  readonly title: string;
  readonly status?: RunStatus;
  readonly disabled?: boolean;
  readonly onPress: () => void;
}) {
  const styles = useStyles();

  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={styles.handOff}
    >
      <Icon icon={icon} size={20} tone="mutedForeground" />
      <Txt variant="small" numberOfLines={1} style={[styles.fill, styles.medium]}>
        {title}
      </Txt>
      {status ? <RunStateView status={status} /> : null}
    </Pressable>
  );
}

const reportLabels = { done: "Done", failed: "Failed", waiting: "Waiting on you" } as const;

export function ReportRowView({
  name,
  kind,
  onPress,
}: {
  readonly name: string;
  readonly kind: keyof typeof reportLabels;
  readonly onPress: () => void;
}) {
  const styles = useStyles();

  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.handOff}>
      <Icon icon="report" size={18} tone="mutedForeground" />
      <Txt variant="small" numberOfLines={1} style={styles.fill}>
        {name}
      </Txt>
      <Txt variant="caption" tone={kind === "failed" ? "removed" : "mutedForeground"}>
        {reportLabels[kind]}
      </Txt>
    </Pressable>
  );
}

export function ExchangedMessageView({
  avatar,
  from,
  to,
  text,
}: {
  readonly avatar: ReactNode;
  readonly from: string;
  readonly to?: string | null;
  readonly text: string;
}) {
  const styles = useStyles();

  return (
    <View style={styles.exchanged}>
      <View style={styles.state}>
        {avatar}
        <Txt variant="caption" tone="mutedForeground">
          {from}
          {to ? ` to ${to}` : ""}
        </Txt>
      </View>
      <Txt variant="small" selectable>
        {text}
      </Txt>
    </View>
  );
}

export function ExchangeView({
  summary,
  children,
}: {
  readonly summary: string;
  readonly children: ReactNode;
}) {
  const styles = useStyles();
  const [open, setOpen] = useState(false);

  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((shown) => !shown)}
        style={styles.marker}
      >
        <Icon icon="agent-chat" size={17} tone="mutedForeground" style={styles.markerIcon} />
        <Txt variant="small" tone="mutedForeground" style={styles.fill}>
          {summary}
        </Txt>
        <Icon icon={open ? "disclosure" : "forward"} size={15} tone="mutedForeground" />
      </Pressable>
      {open ? <View style={styles.nested}>{children}</View> : null}
    </View>
  );
}

export function LearnedView({
  skill = false,
  label,
  summary,
  undone = false,
  onPress,
}: {
  readonly skill?: boolean;
  readonly label: string;
  readonly summary: string;
  readonly undone?: boolean;
  readonly onPress?: () => void;
}) {
  const styles = useStyles();

  return (
    <MarkerView icon={skill ? "skill" : "memory-add"} onPress={onPress}>
      <Txt variant="small" style={styles.medium}>
        {label}{" "}
      </Txt>
      {summary}
      {undone ? " (undone)" : ""}
    </MarkerView>
  );
}

export function TasksView({
  done,
  total,
  children,
}: {
  readonly done: number;
  readonly total: number;
  readonly children: ReactNode;
}) {
  const styles = useStyles();

  return (
    <View style={styles.tasks}>
      <Txt variant="label">
        Tasks{" "}
        <Txt variant="small" tone="mutedForeground">
          {done} of {total}
        </Txt>
      </Txt>
      {children}
    </View>
  );
}

export function TaskView({
  title,
  status,
}: {
  readonly title: string;
  readonly status: "pending" | "in-progress" | "done";
}) {
  const styles = useStyles();

  return (
    <View style={styles.task}>
      <View style={styles.taskIcon}>
        {status === "in-progress" ? (
          <Spinner size={15} tone="foreground" />
        ) : (
          <Icon
            icon={status === "done" ? "check" : "progress"}
            size={17}
            tone={status === "done" ? "added" : "mutedForeground"}
          />
        )}
      </View>
      <Txt
        variant="small"
        tone={status === "in-progress" ? "foreground" : "mutedForeground"}
        style={[styles.fill, status === "in-progress" && styles.medium]}
      >
        {title}
      </Txt>
    </View>
  );
}

export function MessageView({
  mine = false,
  label,
  person,
  agent,
  avatar,
  attachments,
  embeds,
  found = false,
  steered = false,
  onHold,
  children,
}: {
  readonly mine?: boolean;
  readonly label: string;
  readonly person?: string | null;
  readonly agent?: string | null;
  readonly avatar?: ReactNode;
  readonly attachments?: ReactNode;
  readonly embeds?: ReactNode;
  readonly found?: boolean;
  readonly steered?: boolean;
  readonly onHold: () => void;
  readonly children: ReactNode;
}) {
  const styles = useStyles();

  return (
    <Pressable
      accessibilityHint="Hold for message actions"
      accessibilityLabel={label}
      delayLongPress={350}
      onLongPress={onHold}
      style={mine ? styles.mine : undefined}
    >
      {person ? (
        <Txt variant="caption" tone="mutedForeground">
          {person}
        </Txt>
      ) : null}
      {agent ? (
        <View style={styles.author}>
          {avatar}
          <Txt variant="label">{agent}</Txt>
        </View>
      ) : null}
      {attachments}
      <View
        style={[
          styles.bubble,
          mine ? styles.myBubble : styles.agentBubble,
          found ? styles.found : undefined,
        ]}
      >
        {children}
      </View>
      {embeds}
      {steered ? (
        <Txt variant="caption" tone="mutedForeground" style={styles.steered}>
          Steered into the reply
        </Txt>
      ) : null}
    </Pressable>
  );
}

export function NoTextView({ live = false }: { readonly live?: boolean }) {
  return (
    <Txt variant="small" tone="mutedForeground">
      {live ? "Waiting for the agent…" : "No response text was returned."}
    </Txt>
  );
}

export function TranscriptStatusView({
  status,
  statusMessage,
  error,
  onRetry,
}: {
  readonly status?: string | null;
  readonly statusMessage?: string | null;
  readonly error?: string | null;
  readonly onRetry: () => void;
}) {
  const styles = useStyles();
  const failed = status === "failed" || status === "interrupted";

  return (
    <View style={styles.trailing}>
      {status === "preparing" ? (
        <View style={styles.state}>
          <Spinner size={14} />
          <Txt variant="small" tone="mutedForeground">
            {statusMessage ?? "Preparing the workspace…"}
          </Txt>
        </View>
      ) : null}
      {failed ? (
        <Banner
          tone="bad"
          icon="warning"
          title={status === "failed" ? "Response failed" : "Response interrupted"}
          detail={statusMessage ?? "Send a message to continue."}
        />
      ) : null}
      {error ? (
        <Banner
          tone="bad"
          icon="warning"
          title="Couldn’t load the conversation"
          detail={error}
          action={<Button label="Retry" size="sm" tone="secondary" onPress={onRetry} />}
        />
      ) : null}
    </View>
  );
}

export function TranscriptBlockView({ children }: { readonly children: ReactNode }) {
  const styles = useStyles();

  return <View style={styles.block}>{children}</View>;
}

export function EmptyTranscriptView({ children }: { readonly children: ReactNode }) {
  const styles = useStyles();

  return <View style={styles.fill}>{children}</View>;
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    fill: { flex: 1, minWidth: 0 },
    medium: { fontFamily: fonts.medium },
    block: { paddingHorizontal: 16, paddingVertical: 7 },
    trailing: { paddingHorizontal: 16, gap: 10 },
    mine: { alignItems: "flex-end", gap: 6 },
    bubble: { paddingVertical: 9, paddingHorizontal: 14, borderRadius: radius.card },
    myBubble: { maxWidth: "92%", backgroundColor: colors.active },
    agentBubble: {
      alignSelf: "flex-start",
      maxWidth: "100%",
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
    },
    found: { backgroundColor: `${colors.warning}40` },
    author: { flexDirection: "row", alignItems: "center", gap: 7, paddingBottom: 6 },
    steered: { paddingRight: 6 },
    marker: { minHeight: 30, flexDirection: "row", alignItems: "center", gap: 9 },
    markerIcon: { alignSelf: "flex-start", paddingTop: 6 },
    state: { flexDirection: "row", alignItems: "center", gap: 7 },
    handOffs: { gap: 2 },
    handOff: { minHeight: 42, flexDirection: "row", alignItems: "center", gap: 10 },
    nested: {
      marginLeft: 7,
      paddingLeft: 16,
      borderLeftWidth: 1,
      borderLeftColor: colors.border,
      gap: 10,
    },
    exchanged: { gap: 3 },
    tasks: {
      padding: 14,
      gap: 8,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
    },
    task: { flexDirection: "row", gap: 9 },
    taskIcon: { width: 18, height: 20, alignItems: "center", justifyContent: "center" },
  }),
);
