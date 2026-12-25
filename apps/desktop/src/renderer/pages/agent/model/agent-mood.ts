import { traceToolKind } from "@chef/client-runtime/agent-trace";
import { type ThreadProjection } from "@chef/client-runtime/thread-projection";

import type { AgentMood } from "../../../shared/ui/agent-avatar";

const lookingAround: ReadonlySet<ReturnType<typeof traceToolKind>> = new Set([
  "read",
  "search",
  "list",
]);

function runningMood(entries: ThreadProjection["entries"]): AgentMood {
  const last = entries.at(-1);

  if (last?.kind === "message" && last.role === "assistant") return "working";
  if (last?.kind !== "activity") return "thinking";
  const tool = last.tools.findLast(
    (item) => item.status === "running" || item.status === "pending",
  );

  if (!tool) return "thinking";

  return lookingAround.has(traceToolKind(tool.toolName)) ? "reading" : "working";
}

export function agentMood({
  status,
  entries,
}: Pick<ThreadProjection, "status" | "entries">): AgentMood {
  switch (status) {
    case "preparing":
      return "thinking";
    case "running":
      return runningMood(entries);
    case "awaiting-approval":
      return "waiting";
    case "completed":
      return "finished";
    case "failed":
    case "interrupted":
      return "failed";
    case "cancelled":
    case "idle":
      return "idle";
  }
}
