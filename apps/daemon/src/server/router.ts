import type { Command } from "@chef/protocol";
import { Effect, Match } from "effect";

import { changed, type Exchange, type Outcome } from "./exchange";
import { agentAccountCommand, isAgentAccountCommand } from "./handlers/agent-accounts";
import { agentLearningCommand, isAgentLearningCommand } from "./handlers/agent-learning";
import { aiReviewCommand, isAiReviewCommand } from "./handlers/ai-reviews";
import { botCommand, isBotCommand } from "./handlers/bots";
import { draftCommand, isDraftCommand } from "./handlers/drafts";
import {
  forgeCommand,
  forgeItemCommand,
  isForgeCommand,
  isForgeItemCommand,
} from "./handlers/forge";
import { generationCommand, isGenerationCommand } from "./handlers/generation";
import { insightCommand, isInsightCommand } from "./handlers/insights";
import { isMarketplaceCommand, marketplaceCommand } from "./handlers/marketplace";
import { isMcpServerCommand, mcpServerCommand } from "./handlers/mcp-servers";
import { isMissionCommand, missionCommand } from "./handlers/missions";
import { isPluginCommand, pluginCommand } from "./handlers/plugins";
import { isProjectCommand, projectCommand } from "./handlers/projects";
import { isPullRequestCommand, pullRequestCommand } from "./handlers/pull-requests";
import { isReadingGuideCommand, readingGuideCommand } from "./handlers/reading-guides";
import { isRemoteAccessCommand, pairDevice, remoteAccessCommand } from "./handlers/remote-access";
import { isSettingCommand, settingCommand } from "./handlers/settings";
import { isSkillCommand, skillCommand } from "./handlers/skills";
import { isSpeechCommand, speechCommand } from "./handlers/speech";
import { isTerminalCommand, terminalCommand } from "./handlers/terminals";
import { isThreadCommand, threadCommand } from "./handlers/threads";
import { isWorkspaceCommand, workspaceCommand } from "./handlers/workspaces";
import type { Services } from "./services";

export function route(
  services: Services,
  exchange: Exchange,
  command: Exclude<Command, { type: "hello" }>,
): Effect.Effect<Outcome, unknown> {
  if (command.type === "pair-device") return pairDevice(services, exchange, command);
  if (isRemoteAccessCommand(command)) return remoteAccessCommand(services, exchange, command);
  if (isForgeCommand(command)) return forgeCommand(services, exchange, command);
  if (isForgeItemCommand(command)) return forgeItemCommand(services, exchange, command);
  if (isAiReviewCommand(command)) return aiReviewCommand(services, exchange, command);
  if (isReadingGuideCommand(command)) return readingGuideCommand(services, exchange, command);
  if (isAgentAccountCommand(command)) return agentAccountCommand(services, exchange, command);
  if (isPullRequestCommand(command)) return pullRequestCommand(services, exchange, command);
  if (isInsightCommand(command)) return insightCommand(services, exchange, command);
  if (isProjectCommand(command)) return projectCommand(services, exchange, command);
  if (isWorkspaceCommand(command)) return workspaceCommand(services, exchange, command);
  if (isSkillCommand(command)) return skillCommand(services, exchange, command);
  if (isPluginCommand(command)) return pluginCommand(services, exchange, command);
  if (isMarketplaceCommand(command)) return marketplaceCommand(services, exchange, command);
  if (isGenerationCommand(command)) return generationCommand(services, exchange, command);
  if (isSpeechCommand(command)) return speechCommand(services, exchange, command);
  if (isMcpServerCommand(command)) return mcpServerCommand(services, exchange, command);
  if (isBotCommand(command)) return botCommand(services, exchange, command);
  if (isAgentLearningCommand(command)) return agentLearningCommand(services, exchange, command);
  if (isThreadCommand(command)) return threadCommand(services, exchange, command);
  if (isTerminalCommand(command)) return terminalCommand(services, exchange, command);
  if (isMissionCommand(command)) return missionCommand(services, exchange, command);
  if (isDraftCommand(command)) return draftCommand(services, exchange, command);
  if (isSettingCommand(command)) return settingCommand(services, exchange, command);

  return Match.value(command).pipe(
    Match.when({ type: "snapshot" }, () => Effect.succeed(changed)),
    Match.exhaustive,
  );
}
