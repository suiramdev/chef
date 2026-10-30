import type { EngineDriver } from "../Engine";
import { claudeAccounts } from "./ClaudeAccounts";
import { generateWithClaude } from "./ClaudeGenerate";
import { openClaudeSession } from "./ClaudeSession";

export const claudeCodeDriver: EngineDriver = {
  kind: "claude-code",
  displayName: "Claude Code",
  capabilities: {
    session: {
      resume: true,
      resumeRequiresCwd: true,
      fork: false,
      rewind: true,
      list: false,
      process: "per-turn",
    },
    turns: { interrupt: true, steer: false, queue: false },
    streaming: { text: true, reasoning: true, toolInput: true },
    approvals: {
      enforcement: "native",
      command: true,
      fileEdit: true,
      questions: true,
      planMode: true,
    },
    options: { modelSelection: true, effort: true, fastMode: true, autoCompactWindow: true },
    usage: { tokens: true, cost: "engine", quotaWindows: true },
    tools: { mcpInjection: true, structuredOutput: true, images: true, restrictTools: true },
  },
  openSession: openClaudeSession,
  generate: generateWithClaude,
  accounts: claudeAccounts,
};
