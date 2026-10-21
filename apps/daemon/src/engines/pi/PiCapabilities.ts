import type { EngineCapabilities } from "../Engine";

export const piCapabilities: EngineCapabilities = {
  session: {
    resume: true,
    resumeRequiresCwd: false,
    fork: false,
    list: false,
    process: "per-session",
  },
  turns: { interrupt: true, steer: true, queue: true },
  streaming: { text: true, reasoning: true, toolInput: false },
  approvals: {
    enforcement: "none",
    command: false,
    fileEdit: false,
    questions: false,
    planMode: false,
  },
  options: { modelSelection: true, effort: true, fastMode: false, autoCompactWindow: false },
  usage: { tokens: true, cost: "engine", quotaWindows: false },
  tools: { mcpInjection: false, structuredOutput: false, images: true, restrictTools: true },
};
