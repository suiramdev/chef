import { effortRank } from "@chef/domain";

import { effortLabels } from "../../../entities/agent-model";
import type { EffortChange } from "./thread-projection";

const causes: Record<Exclude<EffortChange["reason"], "initial">, string> = {
  steer: "for your latest message",
  "tool-failures": "after repeated tool failures",
  agent: "at the agent's request",
};

export function effortStepText({ effort, previous, reason, note }: EffortChange): string {
  const level = effortLabels[effort];

  if (reason === "initial") return `Auto chose ${level} effort.`;

  const ending = reason === "agent" && note ? `: ${note}` : ".";

  if (previous === null)
    return reason === "agent"
      ? `The agent set effort to ${level}${ending}`
      : `Auto set effort to ${level} ${causes[reason]}.`;

  const change = effortRank(effort) > effortRank(previous) ? "raised" : "lowered";

  return `Auto ${change} effort from ${effortLabels[previous]} to ${level} ${causes[reason]}${ending}`;
}
