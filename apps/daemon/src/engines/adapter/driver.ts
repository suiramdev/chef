import type { AgentAccountStatus } from "@chef/domain";

import type { DetectedEngine, EngineAccounts, EngineDriver } from "../engine";
import { generateInSession } from "../generate";
import { judges } from "./judge";
import { openAdapterSession } from "./session";

export const noAgentMessage =
  "Chef found no agent on this computer. Install Claude Code, Codex, OpenCode or Antigravity.";

const ready: DetectedEngine = { available: true, version: null, message: null };

const accounts: EngineAccounts = {
  detect: async () => ready,
  authStatus: async (account, _detected, runtime): Promise<AgentAccountStatus> => {
    const base = { agentAccountId: account.id, identity: null, version: null };
    const installed = await runtime.runtime.installed();

    if (installed.length === 0)
      return {
        ...base,
        available: false,
        authentication: "required",
        authKind: "unknown",
        message: noAgentMessage,
      };

    return {
      ...base,
      available: true,
      authentication: "ready",
      authKind: "other",
      message: `Chef can use ${installed.map(({ name }) => name).join(", ")}.`,
    };
  },
  models: async ({ runtime, signal }) => {
    await runtime.prepare();
    await runtime.discoverModels(signal);

    const models = await runtime.availableModels();

    return { models: [...models], defaultModel: null, hasClassifier: models.some(judges) };
  },
};

export const adapterDriver: EngineDriver = {
  kind: "chef",
  displayName: "Chef",
  capabilities: {
    session: { resume: true, rewind: true },
    turns: { interrupt: true, steer: true, queue: true },
    streaming: { text: true, reasoning: true },
    approvals: { command: true, fileEdit: true, questions: true },
    options: { modelSelection: true, effort: true },
    usage: { tokens: true },
    tools: { delegation: true, structuredOutput: true, images: true, restrictTools: true },
  },
  openSession: openAdapterSession,
  generate: (input) => generateInSession(input, openAdapterSession),
  accounts,
};
