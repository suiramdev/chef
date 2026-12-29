import { effortLabels } from "@chef/client-runtime/agent-models";
import type { Delegation } from "@chef/client-runtime/thread-projection";
import { useLocalSearchParams } from "expo-router";

import { workOf } from "../../../../../mission/activity";
import { useEnvironment } from "../../../../../model/use-environments";
import { useThread } from "../../../../../model/use-thread";
import {
  MissingRunView,
  RunView,
} from "../../../../../screens/env/environmentId/mission/missionId/run-view";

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

  if (!run) return <MissingRunView loading={thread.loading} />;

  const effort = run.efforts.at(-1);
  const operation = run.latestTool?.operation;

  return (
    <RunView
      kind={run.subagent ? "subagent" : "mission"}
      status={run.status}
      live={isLive(run)}
      task={run.mission}
      tool={run.latestTool?.toolName}
      toolDetail={
        operation?.command ?? operation?.path ?? operation?.pattern ?? run.latestTool?.toolName
      }
      toolCalls={run.toolCalls}
      tokens={run.tokens === null ? undefined : count.format(run.tokens)}
      effort={effort && effortLabels[effort.effort]}
      failure={run.status === "failed" ? run.statusMessage : null}
      answer={run.text}
    />
  );
}
