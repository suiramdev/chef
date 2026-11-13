import type { EngineDriver } from "../engine";
import { generateInSession } from "../generate";
import { piAccounts } from "./accounts";
import { openPiSession } from "./session";

export const piDriver: EngineDriver = {
  kind: "pi",
  displayName: "Pi",
  capabilities: {
    session: { resume: true, rewind: true },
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
