import type { Response } from "@chef/protocol";

import { AgentAccountError } from "../agents/accounts";
import { BotError } from "../agents/bots";
import { CredentialError } from "../agents/credentials";
import { EngineOptionUnsupported } from "../engines/options";
import { PiExtensionError } from "../engines/pi/extensions";
import { ToolError } from "../forge/cli-tools";
import { McpServerError } from "../mcp/errors";
import { PluginError } from "../plugins/errors";
import { RepositoryError } from "../projects/repositories";
import { RemoteAccessError } from "../remote/devices";
import { SkillError } from "../skills/catalog";
import { SpeechError } from "../speech/errors";
import { TerminalError } from "../terminals/terminal-manager";
import { ThreadError } from "../threads/errors";
import { reportError } from "./report-error";

export function failureResponse(id: string, cause: unknown): Response {
  if (
    !(
      cause instanceof RepositoryError ||
      cause instanceof ToolError ||
      cause instanceof SkillError ||
      cause instanceof TerminalError ||
      cause instanceof ThreadError ||
      cause instanceof EngineOptionUnsupported ||
      cause instanceof AgentAccountError ||
      cause instanceof BotError ||
      cause instanceof CredentialError ||
      cause instanceof McpServerError ||
      cause instanceof PiExtensionError ||
      cause instanceof PluginError ||
      cause instanceof SpeechError ||
      cause instanceof RemoteAccessError
    )
  )
    reportError("request_failed", cause);

  return {
    id,
    type: "error",
    message:
      cause instanceof RepositoryError ||
      cause instanceof ToolError ||
      cause instanceof SkillError ||
      cause instanceof TerminalError ||
      cause instanceof ThreadError ||
      cause instanceof EngineOptionUnsupported ||
      cause instanceof AgentAccountError ||
      cause instanceof BotError ||
      cause instanceof CredentialError ||
      cause instanceof McpServerError ||
      cause instanceof PiExtensionError ||
      cause instanceof PluginError ||
      cause instanceof SpeechError ||
      cause instanceof RemoteAccessError
        ? cause.message
        : "Couldn't process the request. Check the fields and try again.",
    field:
      cause instanceof RepositoryError ||
      cause instanceof SkillError ||
      cause instanceof ThreadError ||
      cause instanceof AgentAccountError ||
      cause instanceof BotError ||
      cause instanceof McpServerError ||
      cause instanceof PiExtensionError
        ? cause.field
        : undefined,
    sourceIndex: cause instanceof RepositoryError ? cause.sourceIndex : undefined,
    code:
      cause instanceof RemoteAccessError ||
      cause instanceof BotError ||
      cause instanceof McpServerError ||
      cause instanceof PluginError
        ? cause.code
        : undefined,
    details: cause instanceof RemoteAccessError ? cause.details : undefined,
  };
}
