import { modelName } from "@chef/client-runtime/spending-facts";
import { useLocalSearchParams } from "expo-router";
import { StyleSheet, View } from "react-native";

import { themed } from "../../../../../lib/theme";
import { useEnvironment } from "../../../../../model/use-environments";
import { useThread } from "../../../../../model/use-thread";
import { Loading, Problem } from "../../../../../ui/feedback";
import { Group, Note, Row, SectionHeader } from "../../../../../ui/list";
import { NavBar, Screen } from "../../../../../ui/screen";
import { Txt } from "../../../../../ui/text";

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 4,
});

const count = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

const time = (ms: number | null) => {
  if (ms === null) return "Not reported";
  const seconds = Math.round(ms / 1000);

  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
};

const tokens = (value: number | null | undefined) =>
  value === null || value === undefined ? "Not reported" : count.format(value);

export default function UsageScreen() {
  const styles = useStyles();
  const params = useLocalSearchParams<{ environmentId: string; missionId: string }>();
  const environment = useEnvironment(params.environmentId);
  const thread = useThread(environment?.key ?? null, params.missionId);
  const { usage } = thread;
  const total = usage.costUsd ?? 0;

  return (
    <Screen header={<NavBar title="Mission usage" />}>
      {thread.error ? <Problem message={thread.error} onRetry={thread.retry} /> : null}
      {thread.loading ? <Loading label="Adding up the runs" /> : null}
      <View style={styles.head}>
        <Txt variant="small" tone="mutedForeground">
          Spent so far
        </Txt>
        <Txt variant="display" style={styles.total}>
          {usage.costUsd === null ? "Not reported" : usd.format(usage.costUsd)}
        </Txt>
      </View>
      {usage.modelCosts.length > 0 ? (
        <>
          <SectionHeader title="Cost by model" />
          <View style={styles.models}>
            {usage.modelCosts.map(({ model, costUsd }) => {
              const share = total > 0 && costUsd !== null ? costUsd / total : 0;

              return (
                <View key={model} style={styles.model}>
                  <View style={styles.line}>
                    <Txt variant="item" style={styles.fill} numberOfLines={1}>
                      {modelName(model)}
                    </Txt>
                    <Txt variant="item">
                      {costUsd === null ? "Not reported" : usd.format(costUsd)}
                    </Txt>
                  </View>
                  <View style={styles.track}>
                    <View style={[styles.bar, { width: `${Math.round(share * 100)}%` }]} />
                  </View>
                </View>
              );
            })}
          </View>
        </>
      ) : null}
      <SectionHeader title="Tokens" />
      <Group>
        <Row title="Input" value={tokens(usage.tokens?.inputTokens)} />
        <Row title="Output" value={tokens(usage.tokens?.outputTokens)} />
        <Row title="Cache read" value={tokens(usage.tokens?.cacheReadTokens)} />
        <Row title="Cache write" value={tokens(usage.tokens?.cacheWriteTokens)} />
      </Group>
      <SectionHeader title="Time" />
      <Group>
        <Row title="Query duration" value={time(usage.durationMs)} />
        <Row title="API duration" value={time(usage.apiDurationMs)} />
      </Group>
      {usage.partial ? <Note>Some runs haven’t reported yet, so this is a minimum.</Note> : null}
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
