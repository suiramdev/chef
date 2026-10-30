import type { EngineDriver } from "../Engine";
import { codexAccounts } from "./CodexAccounts";
import { generateWithCodex } from "./CodexGenerate";
import { openCodexSession } from "./CodexSession";

export const codexDriver: EngineDriver = {
  kind: "codex",
  displayName: "Codex",
  capabilities: {
    // SAFETY: a thread id resumes anywhere; rollouts live in CODEX_HOME, not under the cwd.
    session: {
      resume: true,
      resumeRequiresCwd: false,
      fork: false,
      rewind: false,
      list: false,
      process: "per-session",
    },
    turns: { interrupt: true, steer: true, queue: false },
    streaming: { text: true, reasoning: true, toolInput: false },
    approvals: {
      enforcement: "native",
      command: true,
      fileEdit: true,
      questions: true,
      planMode: false,
    },
    options: { modelSelection: true, effort: true, fastMode: false, autoCompactWindow: false },
    usage: { tokens: true, cost: "none", quotaWindows: true },
    tools: { mcpInjection: false, structuredOutput: true, images: true, restrictTools: false },
  },
  openSession: (input) => openCodexSession(input),
  generate: generateWithCodex,
  accounts: codexAccounts,
};
