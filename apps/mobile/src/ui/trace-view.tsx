import { type ReactNode, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { fonts, themed } from "../lib/theme";
import { Spinner } from "./controls";
import { Icon, type IconName } from "./icon";
import { Txt } from "./text";

export function TraceBlockView({ label, text }: { readonly label: string; readonly text: string }) {
  const styles = useStyles();

  return (
    <View style={styles.block}>
      <Txt variant="caption" tone="mutedForeground">
        {label}
      </Txt>
      <Txt variant="mono" selectable numberOfLines={40}>
        {text}
      </Txt>
    </View>
  );
}

export function TraceNoteView({
  selectable,
  children,
}: {
  readonly selectable?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <Txt variant="small" tone="mutedForeground" selectable={selectable}>
      {children}
    </Txt>
  );
}

export function TraceStepView({
  title,
  summary,
  icon,
  state = "done",
  children,
}: {
  readonly title: string;
  readonly summary?: string | null;
  readonly icon: IconName;
  readonly state?: "active" | "done" | "failed";
  readonly children: ReactNode;
}) {
  const styles = useStyles();
  const [open, setOpen] = useState(false);

  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        hitSlop={4}
        onPress={() => setOpen((shown) => !shown)}
        style={styles.step}
      >
        <View style={styles.stepIcon}>
          {state === "active" ? (
            <Spinner size={15} />
          ) : (
            <Icon
              icon={state === "failed" ? "warning" : icon}
              size={17}
              tone={state === "failed" ? "removed" : "mutedForeground"}
            />
          )}
        </View>
        <View style={styles.fill}>
          <Txt variant="small" style={styles.stepTitle}>
            {title}
          </Txt>
          {summary && !open ? (
            <Txt variant="caption" tone="mutedForeground" numberOfLines={2}>
              {summary}
            </Txt>
          ) : null}
        </View>
      </Pressable>
      {open ? <View style={styles.details}>{children}</View> : null}
    </View>
  );
}

export function WorkTraceView({
  outcome,
  label,
  thinking,
  open,
  onToggle,
  children,
}: {
  readonly outcome: "working" | "waiting" | "failed" | "ended";
  readonly label: string;
  readonly thinking?: string | null;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly children?: ReactNode;
}) {
  const styles = useStyles();

  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityHint="Shows each step"
        onPress={onToggle}
        style={styles.summary}
      >
        {outcome === "working" ? (
          <Spinner size={15} />
        ) : outcome === "waiting" ? (
          <Icon icon="hourglass" size={16} tone="modified" />
        ) : outcome === "failed" ? (
          <Icon icon="warning" size={16} tone="removed" />
        ) : null}
        <Txt
          variant="small"
          tone={
            outcome === "waiting"
              ? "modified"
              : outcome === "failed"
                ? "removed"
                : "mutedForeground"
          }
          numberOfLines={1}
          style={styles.shrink}
        >
          {label}
        </Txt>
        <Icon icon={open ? "disclosure" : "forward"} size={15} tone="mutedForeground" />
      </Pressable>
      {!open && thinking ? (
        <Txt variant="caption" tone="mutedForeground" numberOfLines={2} style={styles.thinking}>
          {thinking}
        </Txt>
      ) : null}
      {open ? <View style={styles.steps}>{children}</View> : null}
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    fill: { flex: 1, minWidth: 0 },
    shrink: { flexShrink: 1 },
    summary: { minHeight: 36, flexDirection: "row", alignItems: "center", gap: 7 },
    thinking: { fontStyle: "italic", paddingBottom: 4 },
    steps: {
      marginLeft: 7,
      marginTop: 2,
      marginBottom: 10,
      paddingLeft: 14,
      borderLeftWidth: 1,
      borderLeftColor: colors.border,
      gap: 10,
    },
    step: { flexDirection: "row", gap: 9 },
    stepIcon: { width: 18, height: 20, alignItems: "center", justifyContent: "center" },
    stepTitle: { fontFamily: fonts.medium },
    details: { paddingLeft: 27, paddingTop: 6, gap: 6 },
    block: {
      padding: 10,
      gap: 2,
      borderRadius: 10,
      backgroundColor: colors.active,
    },
  }),
);
