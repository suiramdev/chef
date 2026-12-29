import { StyleSheet, View } from "react-native";

import { Banner, Empty, Loading } from "../../../../../ui/feedback";
import { Group, Row, SectionHeader } from "../../../../../ui/list";
import { Markdown } from "../../../../../ui/markdown";
import { NavBar, Screen } from "../../../../../ui/screen";
import { Txt } from "../../../../../ui/text";
import { RunStateView, type RunStatus } from "../../../../../ui/transcript-view";

export function MissingRunView({ loading }: { readonly loading: boolean }) {
  return (
    <Screen header={<NavBar title="Sub-agent" />}>
      {loading ? (
        <Loading label="Loading" />
      ) : (
        <Empty icon="subagent" title="This run isn’t in the conversation any more" />
      )}
    </Screen>
  );
}

export function RunView({
  kind,
  status,
  live = false,
  task,
  tool,
  toolDetail,
  toolCalls,
  tokens,
  effort,
  failure,
  answer,
}: {
  readonly kind: "subagent" | "mission";
  readonly status: RunStatus;
  readonly live?: boolean;
  readonly task: string;
  readonly tool?: string;
  readonly toolDetail?: string;
  readonly toolCalls: number;
  readonly tokens?: string;
  readonly effort?: string;
  readonly failure?: string | null;
  readonly answer?: string | null;
}) {
  return (
    <Screen
      header={
        <NavBar
          title={kind === "subagent" ? "Sub-agent" : "Delegated mission"}
          detail={<RunStateView status={status} />}
        />
      }
    >
      <SectionHeader title={kind === "subagent" ? "Task" : "Mission"} />
      <Txt selectable style={styles.words}>
        {task}
      </Txt>
      <SectionHeader title="Progress" />
      <Group>
        {tool === undefined ? null : (
          <Row
            icon="tool"
            title={live ? `Using ${tool}` : "Last tool"}
            detail={toolDetail}
            detailLines={2}
          />
        )}
        <Row title="Tools used" value={String(toolCalls)} />
        {tokens === undefined ? null : <Row title="Tokens" value={tokens} />}
        {effort ? <Row title="Effort" value={effort} /> : null}
      </Group>
      {failure ? (
        <View style={styles.banner}>
          <Banner tone="bad" icon="warning" title="It failed" detail={failure} />
        </View>
      ) : null}
      {answer ? (
        <>
          <SectionHeader title={live ? "Answering" : "Answer"} />
          <View style={styles.words}>
            <Markdown text={answer} />
          </View>
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  words: { paddingHorizontal: 16 },
  banner: { padding: 16 },
});
