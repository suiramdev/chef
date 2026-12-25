import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { type Colors, radius, themed } from "../lib/theme";
import { Button, Spinner } from "./controls";
import { Icon, type IconName } from "./icon";
import { Txt } from "./text";

export type Tone = "neutral" | "good" | "warn" | "bad";

const inks: Record<Tone, keyof Colors> = {
  neutral: "foreground",
  good: "added",
  warn: "modified",
  bad: "removed",
};

export function Mark({
  icon,
  tone = "neutral",
}: {
  readonly icon: IconName;
  readonly tone?: Tone;
}) {
  const styles = useStyles();

  return (
    <View style={[styles.mark, styles[tone]]}>
      <Icon icon={icon} size={28} tone={inks[tone]} />
    </View>
  );
}

export function Banner({
  title,
  detail,
  icon,
  media,
  tone = "neutral",
  action,
}: {
  readonly title: string;
  readonly detail?: string | null;
  readonly icon?: IconName;
  readonly media?: ReactNode;
  readonly tone?: Tone;
  readonly action?: ReactNode;
}) {
  const styles = useStyles();

  return (
    <View
      accessibilityRole={tone === "bad" ? "alert" : undefined}
      style={[styles.banner, tone !== "neutral" && styles[tone]]}
    >
      {media ?? (icon ? <Icon icon={icon} size={20} tone={inks[tone]} style={styles.top} /> : null)}
      <View style={styles.text}>
        <Txt variant="label">{title}</Txt>
        {detail ? (
          <Txt variant="caption" tone={tone === "neutral" ? "mutedForeground" : "foreground"}>
            {detail}
          </Txt>
        ) : null}
      </View>
      {action}
    </View>
  );
}

export function Empty({
  icon,
  title,
  detail,
  action,
}: {
  readonly icon: IconName;
  readonly title: string;
  readonly detail?: string;
  readonly action?: ReactNode;
}) {
  const styles = useStyles();

  return (
    <View style={styles.empty}>
      <Mark icon={icon} />
      <Txt variant="heading" style={[styles.center, styles.emptyTitle]}>
        {title}
      </Txt>
      {detail ? (
        <Txt variant="small" tone="mutedForeground" style={styles.center}>
          {detail}
        </Txt>
      ) : null}
      {action ? <View style={styles.emptyAction}>{action}</View> : null}
    </View>
  );
}

export function Loading({ label }: { readonly label: string }) {
  const styles = useStyles();

  return (
    <View style={styles.loading} accessibilityRole="progressbar" accessibilityLabel={label}>
      <Spinner size={18} />
      <Txt variant="small" tone="mutedForeground">
        {label}
      </Txt>
    </View>
  );
}

export function Problem({
  message,
  onRetry,
}: {
  readonly message: string;
  readonly onRetry: () => void;
}) {
  const styles = useStyles();

  return (
    <View style={styles.problem}>
      <Banner
        tone="bad"
        icon="warning"
        title="That didn’t work"
        detail={message}
        action={<Button label="Try again" size="sm" tone="secondary" onPress={onRetry} />}
      />
    </View>
  );
}

export function Pill({
  label,
  tone = "neutral",
  icon,
}: {
  readonly label: string;
  readonly tone?: Tone;
  readonly icon?: IconName;
}) {
  const styles = useStyles();

  return (
    <View style={[styles.pill, styles[tone]]}>
      {icon ? <Icon icon={icon} size={14} tone={inks[tone]} /> : null}
      <Txt variant="caption" tone={inks[tone]} numberOfLines={1}>
        {label}
      </Txt>
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    mark: {
      width: 56,
      height: 56,
      borderRadius: 18,
      alignItems: "center",
      justifyContent: "center",
    },
    neutral: { backgroundColor: colors.active },
    good: { backgroundColor: `${colors.success}2b` },
    warn: { backgroundColor: `${colors.warning}2b` },
    bad: { backgroundColor: `${colors.destructive}22` },
    banner: {
      minHeight: 56,
      paddingVertical: 12,
      paddingLeft: 14,
      paddingRight: 12,
      borderRadius: radius.card,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      backgroundColor: colors.active,
    },
    top: { alignSelf: "flex-start", paddingTop: 1 },
    text: { flex: 1, minWidth: 0, gap: 2 },
    empty: { alignItems: "center", paddingHorizontal: 32, paddingVertical: 72, gap: 6 },
    emptyTitle: { marginTop: 12 },
    emptyAction: { marginTop: 16 },
    center: { textAlign: "center" },
    loading: {
      paddingVertical: 40,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 10,
    },
    problem: { padding: 16 },
    pill: {
      height: 24,
      paddingHorizontal: 8,
      borderRadius: 12,
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      flexShrink: 1,
    },
  }),
);
