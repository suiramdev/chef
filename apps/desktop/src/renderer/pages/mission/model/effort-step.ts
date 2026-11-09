import { effortRank } from "@chef/domain";

import { effortLabels } from "../../../entities/agent-model";
import type { ActivityStep } from "./thread-projection";

type EffortStep = Extract<ActivityStep, { kind: "effort" }>;

// SAFETY: one whole sentence per case, so each reads on its own inside the agent activity, where it sits beside the turn's thinking and tool steps.
export function effortStepText({ effort, previous, reason }: EffortStep): string {
  const level = effortLabels[effort];

  if (reason === "initial") return `Auto chose ${level} effort.`;

  const from = previous === null ? null : effortLabels[previous];
  const raised = previous === null || effortRank(effort) > effortRank(previous);

  if (reason === "steer")
    return from === null
      ? `Auto set effort to ${level} for your latest message.`
      : raised
        ? `Auto raised effort from ${from} to ${level} for your latest message.`
        : `Auto lowered effort from ${from} to ${level} for your latest message.`;

  return from === null
    ? `Auto set effort to ${level} after repeated tool failures.`
    : raised
      ? `Auto raised effort from ${from} to ${level} after repeated tool failures.`
      : `Auto lowered effort from ${from} to ${level} after repeated tool failures.`;
}
