import { effortLabels } from "@chef/client-runtime/agent-models";
import type { Delegation } from "@chef/client-runtime/thread-projection";
import { useLocalSearchParams } from "expo-router";
import { StyleSheet, View } from "react-native";

import { workOf } from "../../../../../mission/activity";
import { useEnvironment } from "../../../../../model/use-environments";
import { useThread } from "../../../../../model/use-thread";
import { Banner, Empty, Loading } from "../../../../../ui/feedback";
import { Group, Row, SectionHeader } from "../../../../../ui/list";
import { Markdown } from "../../../../../ui/markdown";
import { NavBar, Screen } from "../../../../../ui/screen";
import { Txt } from "../../../../../ui/text";
import { RunState } from "../../../../../ui/transcript";

const count = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

const isLive = (run: Delegation) =>
  ["preparing", "running", "awaiting-approval"].includes(run.status);

export default function RunScreen() {
  const params = useLocalSearchParams<{
    environmentId: string;
    missionId: string;
    runId: string;
  }>();

  const environment = useEnvironment(params.environmentId);
  const thread = useThread(environment?.key ?? null, params.missionId);
  const { subagents, delegated } = workOf(thread);
  const run = [...subagents, ...delegated].find((entry) => entry.id === params.runId);

  if (!run)
    return (
      <Screen header={<NavBar title="Sub-agent" />}>
        {thread.loading ? (
          <Loading label="Loading" />
        ) : (
          <Empty icon="subagent" title="This run isn’t in the conversation any more" />
        )}
      </Screen>
    );

  const effort = run.efforts.at(-1);

  return (
    <Screen
      header={
        <NavBar
          title={run.subagent ? "Sub-agent" : "Delegated mission"}
          detail={<RunState status={run.status} />}
        />
      }
    >
      <SectionHeader title={run.subagent ? "Task" : "Mission"} />
      <Txt selectable style={styles.words}>
        {run.mission}
      </Txt>
      <SectionHeader title="Progress" />
      <Group>
        {run.latestTool ? (
          <Row
            icon="tool"
            title={isLive(run) ? `Using ${run.latestTool.toolName}` : "Last tool"}
            detail={
              run.latestTool.operation.command ??
              run.latestTool.operation.path ??
              run.latestTool.operation.pattern ??
              run.latestTool.toolName
            }
            detailLines={2}
          />
        ) : null}
        <Row title="Tools used" value={String(run.toolCalls)} />
        {run.tokens === null ? null : <Row title="Tokens" value={count.format(run.tokens)} />}
        {effort ? <Row title="Effort" value={effortLabels[effort.effort]} /> : null}
      </Group>
      {run.statusMessage && run.status === "failed" ? (
        <View style={styles.banner}>
          <Banner tone="bad" icon="warning" title="It failed" detail={run.statusMessage} />
        </View>
      ) : null}
      {run.text ? (
        <>
          <SectionHeader title={isLive(run) ? "Answering" : "Answer"} />
          <View style={styles.words}>
            <Markdown text={run.text} />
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
