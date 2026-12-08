import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { bridgeModels } from "./models";
import { closeSession, openSession, streamClaude } from "./provider";

export const providerId = "claude-bridge";

export default function claudeBridge(pi: ExtensionAPI): void {
  pi.registerProvider(providerId, {
    name: "Claude Code",
    baseUrl: providerId,
    apiKey: providerId,
    api: providerId,
    models: bridgeModels(),
    streamSimple: streamClaude,
  });

  pi.on("session_start", (_event, context) =>
    openSession(context.sessionManager.getSessionId(), context.cwd),
  );

  pi.on("session_shutdown", (_event, context) =>
    closeSession(context.sessionManager.getSessionId()),
  );
}
