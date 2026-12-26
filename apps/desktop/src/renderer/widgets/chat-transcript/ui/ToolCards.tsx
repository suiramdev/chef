import type { TraceStatus, TraceStep } from "@chef/client-runtime/agent-trace";
import type { ToolCall } from "@chef/plugin-sdk/app";
import { useMemo } from "react";

import { type AddedToolCard, PluginPart, usePluginHost } from "../../../shared/plugins";

type ToolStep = Extract<TraceStep, { kind: "tool" }>;

const statuses: Record<TraceStatus, ToolCall["status"]> = {
  active: "running",
  waiting: "waiting",
  complete: "completed",
  failed: "failed",
  pending: "stopped",
};

function parsed(input: string | null): ToolCall["input"] {
  try {
    return input === null ? undefined : JSON.parse(input);
  } catch {
    return undefined;
  }
}

export function ToolCards({
  steps,
  missionId,
}: {
  steps: ReadonlyArray<TraceStep>;
  missionId: string | null;
}) {
  const cards = usePluginHost((state) => state.additions.toolCards);
  const drawn = steps.flatMap((step) => {
    const card =
      step.kind === "tool" ? cards.find(({ tool }) => tool === step.toolName) : undefined;

    return step.kind === "tool" && card ? [{ step, card }] : [];
  });

  if (drawn.length === 0) return null;

  return (
    <div className="mt-3 grid min-w-0 gap-2">
      {drawn.map(({ step, card }) => (
        <PluginPart key={step.id} onFailure={card.onFailure}>
          <Card step={step} card={card} missionId={missionId} />
        </PluginPart>
      ))}
    </div>
  );
}

function Card({
  step: { id, toolName, status, input, output },
  card,
  missionId,
}: {
  step: ToolStep;
  card: AddedToolCard;
  missionId: string | null;
}) {
  const Content = card.component;
  const call = useMemo<ToolCall>(
    () => ({ id, tool: toolName, status: statuses[status], input: parsed(input), output }),
    [id, toolName, status, input, output],
  );

  return (
    <section aria-label={`${card.pluginName}: ${toolName}`} className="min-w-0">
      <Content call={call} missionId={missionId} />
    </section>
  );
}
