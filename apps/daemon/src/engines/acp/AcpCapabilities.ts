import type { AgentCapabilities } from "@agentclientprotocol/sdk";

import type { EngineCapabilities } from "../Engine";

// SAFETY: every ACP capability lives here. Without a handshake (`agent` undefined) nothing the agent must advertise is claimed. Options, MCP injection and structured output stay off until the adapter implements them; cost stays "none" because ACP doesn't advertise it, even though a USD cost an agent volunteers is forwarded.
export const acpCapabilities = (agent?: AgentCapabilities): EngineCapabilities => ({
  session: {
    resume: agent?.loadSession === true,
    resumeRequiresCwd: true,
    fork: false,
    list: false,
    process: "per-session",
  },
  turns: { interrupt: true, steer: false, queue: false },
  streaming: { text: true, reasoning: true, toolInput: false },
  approvals: {
    enforcement: "native",
    command: true,
    fileEdit: true,
    questions: false,
    planMode: false,
  },
  options: { modelSelection: false, effort: false, fastMode: false, autoCompactWindow: false },
  usage: { tokens: false, cost: "none", quotaWindows: false },
  tools: {
    mcpInjection: false,
    structuredOutput: false,
    images: agent?.promptCapabilities?.image === true,
    restrictTools: false,
  },
});
