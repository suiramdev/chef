import { Effect } from "effect";

import type { EngineDriver } from "../Engine";
import { EngineOptionUnsupported } from "../EngineOptions";
import { piAccounts } from "./PiAccounts";
import { openPiSession } from "./PiSession";

export const piDriver: EngineDriver = {
  kind: "pi",
  displayName: "Pi",
  capabilities: {
    session: {
      resume: true,
      resumeRequiresCwd: false,
      fork: false,
      rewind: false,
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
  },
  openSession: openPiSession,
  generate: () =>
    Effect.fail(
      new EngineOptionUnsupported({
        option: "structuredOutput",
        message:
          "Pi can't constrain a reply to a JSON schema, so it can't write titles, rephrasings, drafts or commit messages.",
      }),
    ),
  accounts: piAccounts,
};
