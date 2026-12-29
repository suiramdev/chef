import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { themed } from "../../../../../lib/theme";
import { Loading, Problem } from "../../../../../ui/feedback";
import { Group, Note, Row, SectionHeader } from "../../../../../ui/list";
import { NavBar, Screen } from "../../../../../ui/screen";
import { Txt } from "../../../../../ui/text";

export function ModelCostView({
  name,
  cost,
  percent,
}: {
  readonly name: string;
  readonly cost: string;
  readonly percent: number;
}) {
  const styles = useStyles();

  return (
    <View style={styles.model}>
      <View style={styles.line}>
        <Txt variant="item" style={styles.fill} numberOfLines={1}>
          {name}
        </Txt>
        <Txt variant="item">{cost}</Txt>
      </View>
      <View style={styles.track}>
        <View style={[styles.bar, { width: `${percent}%` }]} />
      </View>
    </View>
  );
}

export function UsageView({
  spent,
  input,
  output,
  cacheRead,
  cacheWrite,
  queryTime,
  apiTime,
  partial,
  loading,
  error,
  onRetry,
  children,
}: {
  readonly spent: string;
  readonly input: string;
  readonly output: string;
  readonly cacheRead: string;
  readonly cacheWrite: string;
  readonly queryTime: string;
  readonly apiTime: string;
  readonly partial?: boolean;
  readonly loading?: boolean;
  readonly error?: string | null;
  readonly onRetry: () => void;
  readonly children?: ReactNode;
}) {
  const styles = useStyles();

  return (
    <Screen header={<NavBar title="Mission usage" />}>
      {error ? <Problem message={error} onRetry={onRetry} /> : null}
      {loading ? <Loading label="Adding up the runs" /> : null}
      <View style={styles.head}>
        <Txt variant="small" tone="mutedForeground">
          Spent so far
        </Txt>
        <Txt variant="display" style={styles.total}>
          {spent}
        </Txt>
      </View>
      {children ? (
        <>
          <SectionHeader title="Cost by model" />
          <View style={styles.models}>{children}</View>
        </>
      ) : null}
      <SectionHeader title="Tokens" />
      <Group>
        <Row title="Input" value={input} />
        <Row title="Output" value={output} />
        <Row title="Cache read" value={cacheRead} />
        <Row title="Cache write" value={cacheWrite} />
      </Group>
      <SectionHeader title="Time" />
      <Group>
        <Row title="Query duration" value={queryTime} />
        <Row title="API duration" value={apiTime} />
      </Group>
      {partial ? <Note>Some runs haven’t reported yet, so this is a minimum.</Note> : null}
    </Screen>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    fill: { flex: 1 },
    head: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 6 },
    total: { fontSize: 40, lineHeight: 48, letterSpacing: -1 },
    models: { paddingHorizontal: 16, gap: 16, paddingBottom: 6 },
    model: { gap: 8 },
    line: { flexDirection: "row", gap: 12 },
    track: { height: 8, borderRadius: 4, overflow: "hidden", backgroundColor: colors.active },
    bar: { height: 8, borderRadius: 4, backgroundColor: colors.foreground },
  }),
);
