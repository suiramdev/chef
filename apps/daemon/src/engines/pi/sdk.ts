import { join } from "node:path";

import type { Api, ImageContent, Model } from "@earendil-works/pi-ai";
import type * as PiSdkModule from "@earendil-works/pi-coding-agent";
import type {
  AgentSession,
  ExtensionFactory,
  ToolDefinition,
  ToolResultEvent,
} from "@earendil-works/pi-coding-agent";
import { Effect } from "effect";
import { satisfies } from "semver";

import { runPromise } from "../../shared/errors";

type PiSdk = typeof PiSdkModule;

export type PiModel = Model<Api>;

export type PiImage = ImageContent;

export type PiThinkingLevel = Parameters<AgentSession["setThinkingLevel"]>[0];

export type PiAgentSession = AgentSession;

export type PiExtension = ExtensionFactory;

export type PiTool = ToolDefinition;

export type PiToolResult = ToolResultEvent;

const minimumNode = "22.19.0";

export class PiUnavailableError extends Error {}

let agentDirectory: string | undefined;

// SAFETY: Pi reads its agent directory from the process-wide PI_CODING_AGENT_DIR, and its tool manager fixes the managed bin folder (where it finds or downloads rg and fd, and which leads every bash PATH) when the SDK first evaluates; unset, both fall back to ~/.pi/agent. The daemon owns one data directory, so the first runtime claims it, before any SDK import, and it never moves.
function claimAgentDirectory(directory: string): void {
  if (agentDirectory !== undefined) return;
  agentDirectory = directory;
  process.env.PI_CODING_AGENT_DIR = directory;
}

// SAFETY: a dynamic import is required: the SDK loads only when Pi is used, so an older system Node or a broken install marks Pi unavailable instead of stopping the daemon.
export const loadPiSdk = (): Promise<PiSdk> =>
  runPromise(
    agentDirectory === undefined
      ? Effect.fail(new PiUnavailableError("Chef's Pi runtime isn't open yet."))
      : satisfies(process.versions.node, `>=${minimumNode}`)
        ? Effect.tryPromise({
            try: () => import("@earendil-works/pi-coding-agent"),
            catch: (cause) =>
              new PiUnavailableError(
                `Chef couldn't load its Pi runtime. ${cause instanceof Error ? cause.message : String(cause)}`,
                { cause },
              ),
          })
        : Effect.fail(
            new PiUnavailableError(
              `Pi needs Node.js ${minimumNode} or later, and Chef's daemon runs on Node.js ${process.versions.node}. Update Node.js, then refresh providers.`,
            ),
          ),
  );

// SAFETY: everything that loads the SDK (a runtime, or MCP checks and sign-ins that run without one) opens the daemon's Pi directory first, so whichever comes first claims the agent directory.
export const openPiDirectory = (dataDirectory: string) => {
  const root = join(dataDirectory, "pi");
  const agentDir = join(root, "agent");

  claimAgentDirectory(agentDir);

  return { root, agentDir };
};
