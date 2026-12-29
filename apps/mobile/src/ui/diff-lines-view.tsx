import type { ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { fonts, themed } from "../lib/theme";
import { Button } from "./controls";
import { Txt } from "./text";

const signs = { added: "+", removed: "−", context: " " } as const;

export function DiffLinesView({
  more = 0,
  onMore,
  children,
}: {
  readonly more?: number;
  readonly onMore?: () => void;
  readonly children: ReactNode;
}) {
  const styles = useStyles();

  return (
    <View>
      {children}
      {more > 0 && onMore ? (
        <View style={styles.more}>
          <Button label={`Show ${more} more lines`} size="sm" tone="secondary" onPress={onMore} />
        </View>
      ) : null}
    </View>
  );
}

export function DiffGroupView({
  note,
  children,
}: {
  readonly note?: ReactNode;
  readonly children: ReactNode;
}) {
  const styles = useStyles();

  return (
    <View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scroll}
      >
        <View style={styles.block}>{children}</View>
      </ScrollView>
      {note}
    </View>
  );
}

export function DiffLineView({
  kind,
  number,
  text,
  gap = false,
  onPress,
}: {
  readonly kind: "added" | "removed" | "context";
  readonly number: number;
  readonly text: string;
  readonly gap?: boolean;
  readonly onPress?: () => void;
}) {
  const styles = useStyles();

  return (
    <View>
      {gap ? <View style={styles.gap} /> : null}
      <Pressable
        accessibilityRole={onPress ? "button" : undefined}
        accessibilityLabel={`${kind} line ${number}: ${text}`}
        disabled={!onPress}
        onPress={onPress}
        style={[styles.line, styles[kind]]}
      >
        <Txt style={styles.number} tone="mutedForeground">
          {number}
        </Txt>
        <Txt style={styles.sign} tone={kind === "context" ? "mutedForeground" : kind}>
          {signs[kind]}
        </Txt>
        <Txt style={styles.text} selectable={!onPress}>
          {text || " "}
        </Txt>
      </Pressable>
    </View>
  );
}

export function LineCount({
  additions,
  deletions,
}: {
  readonly additions: number;
  readonly deletions: number;
}) {
  const styles = useStyles();

  return (
    <View
      style={styles.counts}
      accessible
      accessibilityLabel={`${additions} added, ${deletions} removed`}
    >
      <Txt style={styles.count} tone="added">
        +{additions}
      </Txt>
      <Txt style={styles.count} tone="removed">
        −{deletions}
      </Txt>
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    scroll: { minWidth: "100%" },
    block: { minWidth: "100%" },
    line: { flexDirection: "row", minHeight: 22, paddingRight: 16 },
    added: { backgroundColor: `${colors.added}1f` },
    removed: { backgroundColor: `${colors.removed}1f` },
    context: {},
    gap: { height: 10, backgroundColor: colors.active },
    number: {
      width: 44,
      paddingRight: 8,
      textAlign: "right",
      fontFamily: fonts.mono,
      fontSize: 12,
      lineHeight: 22,
    },
    sign: { width: 16, fontFamily: fonts.mono, fontSize: 13, lineHeight: 22 },
    text: { fontFamily: fonts.mono, fontSize: 13, lineHeight: 22 },
    more: { alignItems: "center", padding: 12 },
    counts: { flexDirection: "row", gap: 7 },
    count: { fontFamily: fonts.mono, fontSize: 13, lineHeight: 18 },
  }),
);
