import type { EngineDriver } from "../Engine";
import { generateInSession } from "../EngineGenerate";
import { piAccounts } from "./PiAccounts";
import { openPiSession } from "./PiSession";

export const piDriver: EngineDriver = {
  kind: "pi",
  displayName: "Pi",
  capabilities: {
    session: { resume: true },
    turns: { interrupt: true, steer: true, queue: true },
    streaming: { text: true, reasoning: true },
    approvals: { command: true, fileEdit: true, questions: true },
    options: { modelSelection: true, effort: true },
    usage: { tokens: true },
    tools: { delegation: true, structuredOutput: true, images: true, restrictTools: true },
  },
  openSession: openPiSession,
  generate: (input) => generateInSession(input, openPiSession),
  accounts: piAccounts,
};
