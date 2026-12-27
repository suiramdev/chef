import { Children, Fragment, type ReactNode } from "react";
import { Pressable, type StyleProp, StyleSheet, View, type ViewStyle } from "react-native";

import { radius, themed } from "../lib/theme";
import { Icon, type IconName } from "./icon";
import { Txt } from "./text";

export type RowTrail = "forward" | "choose" | "check" | "open";

const trails = {
  forward: "forward",
  choose: "arrow-up-down",
  check: "check",
  open: "arrow-up-right",
} as const satisfies Record<RowTrail, IconName>;

export function Row({
  title,
  detail,
  value,
  icon,
  media,
  badge,
  control,
  trail,
  tone = "default",
  onPress,
  onLongPress,
  accessibilityLabel,
  detailLines,
}: {
  readonly title: string;
  readonly detail?: string | null;
  readonly value?: string | null;
  readonly icon?: IconName;
  readonly media?: ReactNode;
  readonly badge?: ReactNode;
  readonly control?: ReactNode;
  readonly trail?: RowTrail;
  readonly tone?: "default" | "destructive" | "dim";
  readonly onPress?: () => void;
  readonly onLongPress?: () => void;
  readonly accessibilityLabel?: string;
  readonly detailLines?: number;
}) {
  const styles = useStyles();
  const ink = tone === "destructive" ? "removed" : "foreground";
  const content = (
    <>
      {media ??
        (icon ? <Icon icon={icon} tone={tone === "default" ? "mutedForeground" : ink} /> : null)}
      <View style={styles.text}>
        <View style={styles.heading}>
          <Txt variant="item" tone={ink} style={styles.shrink}>
            {title}
          </Txt>
          {badge}
        </View>
        {detail ? (
          <Txt variant="caption" tone="mutedForeground" numberOfLines={detailLines}>
            {detail}
          </Txt>
        ) : null}
      </View>
      {value ? (
        <Txt variant="small" tone="mutedForeground" numberOfLines={1} style={styles.value}>
          {value}
        </Txt>
      ) : null}
      {control}
      {trail ? (
        <Icon
          icon={trails[trail]}
          size={trail === "check" ? 20 : 17}
          tone={trail === "check" ? "foreground" : "mutedForeground"}
        />
      ) : null}
    </>
  );

  if (!onPress && !onLongPress)
    return <View style={[styles.row, tone === "dim" && styles.dim]}>{content}</View>;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: trail === "check" || undefined }}
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [styles.row, tone === "dim" && styles.dim, pressed && styles.pressed]}
    >
      {content}
    </Pressable>
  );
}

function divided(children: ReactNode, divider: ReactNode) {
  return Children.toArray(children)
    .filter(Boolean)
    .map((child, index) => (
      <Fragment key={index}>
        {index > 0 ? divider : null}
        {child}
      </Fragment>
    ));
}

export function Group({
  children,
  style,
}: {
  readonly children: ReactNode;
  readonly style?: StyleProp<ViewStyle>;
}) {
  const styles = useStyles();

  return (
    <View style={[styles.group, style]}>{divided(children, <View style={styles.divider} />)}</View>
  );
}

export function PlainRows({ children }: { readonly children: ReactNode }) {
  const styles = useStyles();

  return <View>{divided(children, <View style={styles.divider} />)}</View>;
}

export function SectionHeader({
  title,
  count,
  action,
  media,
}: {
  readonly title: string;
  readonly media?: ReactNode;
  readonly count?: number;
  readonly action?: ReactNode;
}) {
  const styles = useStyles();

  return (
    <View style={styles.section}>
      {media}
      <Txt variant="label" accessibilityRole="header" numberOfLines={1} style={styles.shrink}>
        {title}
      </Txt>
      {count === undefined ? null : (
        <Txt variant="small" tone="mutedForeground">
          {count}
        </Txt>
      )}
      <View style={styles.sectionAction}>{action}</View>
    </View>
  );
}

export function Note({ children }: { readonly children: ReactNode }) {
  const styles = useStyles();

  return (
    <Txt variant="caption" tone="mutedForeground" style={styles.note}>
      {children}
    </Txt>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    row: {
      minHeight: 52,
      paddingVertical: 10,
      paddingHorizontal: 16,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
    },
    dim: { opacity: 0.5 },
    pressed: { backgroundColor: colors.hover },
    text: { flex: 1, minWidth: 0, gap: 2 },
    heading: { flexDirection: "row", alignItems: "center", gap: 8 },
    shrink: { flexShrink: 1 },
    value: { flexShrink: 1, maxWidth: "55%", textAlign: "right" },
    group: {
      marginHorizontal: 16,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
      overflow: "hidden",
    },
    divider: { height: 1, marginLeft: 16, backgroundColor: colors.border },
    section: {
      minHeight: 44,
      paddingLeft: 16,
      paddingRight: 8,
      paddingTop: 8,
      flexDirection: "row",
      alignItems: "center",
      gap: 7,
    },
    sectionAction: { marginLeft: "auto", flexDirection: "row", alignItems: "center" },
    note: { paddingHorizontal: 32, paddingTop: 10 },
  }),
);
