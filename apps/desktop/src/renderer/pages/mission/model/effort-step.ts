import { effortRank } from "@chef/domain";

import { effortLabels } from "../../../entities/agent-model";
import type { ActivityStep } from "./thread-projection";

export type EffortChange = Pick<
  Extract<ActivityStep, { kind: "effort" }>,
  "effort" | "previous" | "reason" | "note"
>;

function agentEffortText(level: string, from: string | null, raised: boolean, note?: string) {
  if (from === null)
    return note ? `The agent set effort to ${level}: ${note}` : `The agent set effort to ${level}.`;

  if (raised)
    return note
      ? `The agent raised effort from ${from} to ${level}: ${note}`
      : `The agent raised effort from ${from} to ${level}.`;

  return note
    ? `The agent lowered effort from ${from} to ${level}: ${note}`
    : `The agent lowered effort from ${from} to ${level}.`;
}

export function effortStepText({ effort, previous, reason, note }: EffortChange): string {
  const level = effortLabels[effort];

  if (reason === "initial") return `Auto chose ${level} effort.`;

  const from = previous === null ? null : effortLabels[previous];
  const raised = previous === null || effortRank(effort) > effortRank(previous);

  if (reason === "agent") return agentEffortText(level, from, raised, note);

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
