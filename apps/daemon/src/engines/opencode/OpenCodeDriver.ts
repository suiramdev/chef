import type { EngineDriver } from "../Engine";
import { makeOpenCodeAccounts } from "./OpenCodeAccounts";
import { generateWithOpenCode } from "./OpenCodeGenerate";
import { defaultServerTiming, makeOpenCodeServers, type OpenCodeServers } from "./OpenCodeServer";
import {
  defaultSessionTiming,
  openOpenCodeSession,
  type OpenCodeSessionTiming,
} from "./OpenCodeSession";

export interface OpenCodeDriverOptions {
  readonly servers?: OpenCodeServers;
  readonly session?: OpenCodeSessionTiming;
}

export function makeOpenCodeDriver(options: OpenCodeDriverOptions = {}): EngineDriver {
  const servers = options.servers ?? makeOpenCodeServers(defaultServerTiming);
  const timing = options.session ?? defaultSessionTiming;

  return {
    kind: "opencode",
    displayName: "OpenCode",
    capabilities: {
      session: {
        resume: true,
        resumeRequiresCwd: false,
        fork: false,
        rewind: false,
        list: false,
        process: "shared-server",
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
      options: { modelSelection: true, effort: false, fastMode: false, autoCompactWindow: false },
      usage: { tokens: true, cost: "engine", quotaWindows: false },
      tools: { mcpInjection: false, structuredOutput: true, images: true, restrictTools: false },
    },
    openSession: (input) => openOpenCodeSession(servers, timing, input),
    generate: generateWithOpenCode(servers, timing),
    accounts: makeOpenCodeAccounts(servers),
    stop: servers.stopAll,
  };
}

export const openCodeDriver = makeOpenCodeDriver();
