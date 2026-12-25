import type { ForgeItem, ForgeLabel, PullRequestCheck } from "@chef/domain";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { type Colors, themed } from "../lib/theme";
import { Spinner } from "../ui/controls";
import { Icon, type IconName } from "../ui/icon";
import { Txt } from "../ui/text";

type Look = { readonly icon: IconName; readonly tone: keyof Colors; readonly label: string };

export function itemLook({
  kind,
  state,
  draft,
}: Pick<ForgeItem, "kind" | "state" | "draft">): Look {
  if (kind === "issue")
    return state === "open"
      ? { icon: "issue", tone: "added", label: "Open" }
      : { icon: "done", tone: "mutedForeground", label: "Closed" };

  if (state === "merged") return { icon: "git-merge", tone: "accent", label: "Merged" };
  if (state === "closed") return { icon: "pull-request", tone: "removed", label: "Closed" };

  return draft
    ? { icon: "pull-request", tone: "mutedForeground", label: "Draft" }
    : { icon: "pull-request", tone: "added", label: "Open" };
}

export function StateBadge({ look }: { readonly look: Look }) {
  const styles = useStyles();

  return (
    <View style={styles.state}>
      <Icon icon={look.icon} size={16} tone={look.tone} />
      <Txt variant="label" tone={look.tone}>
        {look.label}
      </Txt>
    </View>
  );
}

const checkLooks = {
  success: { icon: "done", tone: "added", label: "Passed" },
  failure: { icon: "failed", tone: "removed", label: "Failed" },
  skipped: { icon: "stop-circle", tone: "mutedForeground", label: "Skipped" },
} as const satisfies Record<
  Exclude<PullRequestCheck["state"], "pending">,
  { icon: IconName; tone: keyof Colors; label: string }
>;

export function CheckMark({
  state,
  size = 18,
}: {
  readonly state: PullRequestCheck["state"];
  readonly size?: number;
}) {
  if (state === "pending") return <Spinner size={size - 2} tone="modified" />;
  const { icon, tone } = checkLooks[state];

  return <Icon icon={icon} size={size} tone={tone} />;
}

export function LabelBadge({ label }: { readonly label: ForgeLabel }) {
  const styles = useStyles();
  const color = /^#?[0-9a-f]{6}$/i.test(label.color)
    ? `#${label.color.replace("#", "")}`
    : undefined;

  return (
    <View style={styles.label}>
      <View style={[styles.dot, color ? { backgroundColor: color } : null]} />
      <Txt variant="caption" numberOfLines={1}>
        {label.name}
      </Txt>
    </View>
  );
}

export function Labels({ children }: { readonly children: ReactNode }) {
  const styles = useStyles();

  return <View style={styles.labels}>{children}</View>;
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    state: { flexDirection: "row", alignItems: "center", gap: 5 },
    labels: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    label: {
      maxWidth: "100%",
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 9,
      paddingVertical: 2,
      borderRadius: 12,
      backgroundColor: colors.active,
    },
    dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.mutedForeground },
  }),
);
