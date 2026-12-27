import { type AgentTraceView, type TraceStatus } from "@chef/client-runtime/agent-trace";
import type { ToolCall } from "@chef/plugin-sdk/app";
import { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";

import { useRemote } from "../model/remote";
import { type PluginSight, PluginView } from "./plugin-view";

const statuses: Record<TraceStatus, ToolCall["status"]> = {
  active: "running",
  waiting: "waiting",
  complete: "completed",
  failed: "failed",
  pending: "stopped",
};

const toolOwners: Readonly<Record<string, string>> = { stir_pot: "pot" };

type ToolStep = Extract<AgentTraceView["steps"][number], { kind: "tool" }>;

function parsed(input: string | null): ToolCall["input"] {
  try {
    return input === null ? undefined : JSON.parse(input);
  } catch {
    return undefined;
  }
}

function Card({
  environmentKey,
  missionId,
  step: { id, toolName, status, input, output },
}: {
  readonly environmentKey: string;
  readonly missionId: string | null;
  readonly step: ToolStep;
}) {
  const [height, setHeight] = useState(1);
  const plugins = useRemote(environmentKey, { type: "plugins" }, "plugins");
  const plugin = plugins.value?.plugins.find((entry) => entry.id === toolOwners[toolName]);
  const sight = useMemo<PluginSight>(
    () => ({
      kind: "tool",
      missionId,
      call: { id, tool: toolName, status: statuses[status], input: parsed(input), output },
    }),
    [id, input, missionId, output, status, toolName],
  );

  if (!plugin?.enabled || plugin.digest === null) return null;

  return (
    <View style={{ height }}>
      <PluginView
        environmentKey={environmentKey}
        plugin={plugin}
        sight={sight}
        style={styles.fill}
        scrollEnabled={false}
        onHeight={(next) => setHeight(Math.max(1, next))}
      />
    </View>
  );
}

export function ToolCards({
  view,
  environmentKey,
  missionId,
}: {
  readonly view: AgentTraceView;
  readonly environmentKey: string;
  readonly missionId: string | null;
}) {
  return view.steps.map((step) =>
    step.kind === "tool" && Object.hasOwn(toolOwners, step.toolName) ? (
      <Card key={step.id} step={step} environmentKey={environmentKey} missionId={missionId} />
    ) : null,
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
