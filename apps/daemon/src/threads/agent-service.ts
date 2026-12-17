import { randomUUID } from "node:crypto";

import type { ChildRunParticipation, Database } from "@chef/database";
import {
  type AgentReference,
  type Bot,
  type BotSkills,
  botUsesSkill,
  defaultAgentName,
  type Author,
  type Mission,
  nameList,
  type Recipient,
  type ThreadEvent,
} from "@chef/domain";
import { Effect } from "effect";

import type { ResolvedAgentAccount } from "../agents/accounts";
import type { LiveSessions } from "../agents/live-sessions";
import {
  type AgentImage,
  type AgentManager,
  type AgentMissions,
  type AgentRequest,
  type AgentConversations,
} from "../agents/request";
import type { runEngineTurn } from "../agents/run";
import type { McpScope } from "../engines/pi/mcp";
import { attempt, runPromise } from "../shared/errors";
import { manageAgentsSkillName } from "../skills/builtin";
import type { ApprovalPolicy } from "./approvals/approval-broker";
import type { ApprovalScope } from "./approvals/rules";
import { ThreadError } from "./errors";
import { makeEventProjector, type Coalescing, type EventBody } from "./event-projector";
import { type LiveRun, runFailure } from "./live-run";
import { type ChatLog, chatContext } from "./prompt-assembler";

// SAFETY: a reply's run records the user's prompt as its mission, cut to this length.
const childMissionLimit = 8000;

export interface AgentStage {
  readonly account: ResolvedAgentAccount;
  readonly cwd: string;
  readonly protectedDirectories: readonly string[];
  readonly approvalScope: ApprovalScope;
  readonly context: string;
  readonly attached: { readonly section: string; readonly images: ReadonlyArray<AgentImage> };
  readonly prompt: string;
  readonly roster: ReadonlyArray<Bot>;
  readonly addressed: ReadonlyArray<AgentReference>;
  readonly chat: () => Promise<ChatLog>;
}

export interface AgentHost {
  readonly database: Pick<Database, "beginChildRun" | "agentSession" | "setAgentSession">;
  readonly sessions: LiveSessions;
  readonly coalescing?: Coalescing;
  readonly runTurn: typeof runEngineTurn;
  readonly agentManager?: AgentManager;
  missions(run: LiveRun): AgentMissions;
  conversations(run: LiveRun): AgentConversations;
  closing(): boolean;
  permission(run: LiveRun, policy: ApprovalPolicy): AgentRequest["onApproval"];
  emit(run: LiveRun, events: readonly EventBody[]): Promise<void>;
  serialize<T>(run: LiveRun, work: () => Promise<T>): Promise<T>;
  track(run: LiveRun, update: () => void): Promise<void>;
  publish(event: ThreadEvent, threadId: string): void;
  reportError(cause: unknown): void;
  endResponse(run: LiveRun, messageId: string, text: string): Promise<EventBody>;
}

export const agentManagerFor = (skills: BotSkills, manager: AgentManager | undefined) =>
  botUsesSkill(skills, manageAgentsSkillName) ? manager : undefined;

export const piReference: AgentReference = { botId: null, name: defaultAgentName };

export const botReference = (bot: Pick<Bot, "id" | "name">): AgentReference => ({
  botId: bot.id,
  name: bot.name,
});

export const authorOf = (agent: AgentReference): Author =>
  agent.botId === null ? { type: "pi" } : { type: "bot", botId: agent.botId, name: agent.name };

export const participantOf = (agent: AgentReference): Recipient =>
  agent.botId === null ? { type: "pi" } : { type: "bot", botId: agent.botId };

export const sameAgent = (left: AgentReference, right: AgentReference) =>
  left.botId === right.botId;

function rosterLine(self: Bot, roster: ReadonlyArray<Bot>): string {
  const others = roster.filter((bot) => bot.id !== self.id);

  return others.length
    ? `The other Chef agents are: ${others.map((bot) => `${bot.name} (${bot.title}): ${bot.description}`).join("; ")}.`
    : "There are no other Chef agents.";
}

const handOffLine =
  "Work for another agent goes to it as a conversation with start_conversation. Work that can ship as its own pull request goes to create_mission. Only your own messages answer the user.";

export function botInstructions(
  bot: Bot,
  roster: ReadonlyArray<Bot>,
  role: "owner" | "reply",
): string {
  return [
    role === "owner"
      ? `You are ${bot.name}, ${bot.title}, the agent who owns this Chef mission: you answer every message in its conversation. ${bot.description}`
      : `You are ${bot.name}, ${bot.title}, one of the agents in a Chef mission chat. ${bot.description}`,
    rosterLine(bot, roster),
    `Your messages appear in the chat under your name and answer the user directly. ${handOffLine}`,
    bot.instructions.trim() ? `Your instructions:\n${bot.instructions.trim()}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

export const botMcpScope = (bot: Bot): McpScope => ({
  type: "bot",
  bot: bot.id,
  servers: bot.mcpServers,
});

export function chatSection(chat: string, fresh: boolean): string {
  return chat
    ? `\n\n${fresh ? "The chat so far" : "Messages in this chat since you last replied"} (oldest first):\n${chat}`
    : "";
}

function addressedLine(self: AgentReference, addressed: ReadonlyArray<AgentReference>): string {
  const others = addressed.filter((agent) => !sameAgent(agent, self)).map((agent) => agent.name);

  return others.length
    ? `The user addressed this message to you and to ${nameList(others)}, who answer it separately.`
    : "The user addressed this message to you.";
}

export class AgentService {
  constructor(private readonly host: AgentHost) {}

  async reply(root: LiveRun, bot: Bot, stage: AgentStage): Promise<void> {
    const self = botReference(bot);
    const child = await this.begin(root, stage, bot, { kind: "reply", agent: self });

    if (!child) return;

    const projector = makeEventProjector({
      messageId: randomUUID(),
      phase: "response",
      replyLimit: Number.POSITIVE_INFINITY,
      author: authorOf(self),
      emit: (events) => attempt(() => this.host.emit(child.run, events)),
      approve: (approval) => attempt(() => child.approve(approval)),
      ready: (token) =>
        attempt(() =>
          this.host.database.setAgentSession(root.threadId, bot.id, token.value, stage.cwd),
        ),
      end: (id, text) => attempt(() => this.host.endResponse(child.run, id, text)),
      coalescing: this.host.coalescing,
    });

    await this.drive(child, projector, async () => {
      const session = await this.host.database.agentSession(root.threadId, bot.id);
      const resume = session?.cwd === stage.cwd ? session.sessionId : null;
      const chat = chatContext(await stage.chat(), participantOf(self), root.id, resume === null);

      await this.host.runTurn(
        {
          ...this.launch(child.run, stage, bot),
          conversations: this.host.conversations(child.run),
          resume,
          keep: {
            sessions: this.host.sessions,
            threadId: root.threadId,
            missionId: root.mission.id,
            agent: bot.id,
          },
          instructions: botInstructions(bot, stage.roster, "reply"),
          messaging: true,
          prompt: `${stage.context}${chatSection(chat, resume === null)}\n\n${addressedLine(self, stage.addressed)}${stage.attached.section}\n\nUser prompt:\n${stage.prompt}`,
          userPrompt: stage.prompt,
          images: stage.attached.images,
        },
        (session) => projector.run(session),
      );
    });
  }

  private launch(run: LiveRun, stage: AgentStage, bot: Bot) {
    const account = stage.account;
    const model = bot.model ?? account.defaultModel;
    const effort = bot.effort ?? (bot.model ? null : account.defaultEffort);
    const mcp = botMcpScope(bot);
    const skills = bot.skills;

    return {
      harnessId: account.account.harnessId,
      pi: account.pi,
      environment: account.environment,
      model,
      effort,
      cwd: stage.cwd,
      protectedDirectories: stage.protectedDirectories,
      signal: run.controller.signal,
      mcp,
      skills,
      agentManager: agentManagerFor(skills, this.host.agentManager),
      missions: this.host.missions(run),
    };
  }

  private async begin(
    root: LiveRun,
    stage: AgentStage,
    bot: Bot,
    participation: ChildRunParticipation & { agent: AgentReference },
  ) {
    if (root.ended || root.controller.signal.aborted || this.host.closing()) return null;

    const finished = Promise.withResolvers<void>();
    const mission: Mission =
      bot.approvalMode === "ask" ? { ...root.mission, approvalMode: "ask" } : root.mission;

    const run: LiveRun = {
      id: randomUUID(),
      mission,
      controller: new AbortController(),
      approvals: new Map(),
      finished: finished.promise,
      events: Promise.resolve(),
      parent: root,
      children: new Map(),
      ended: false,
      status: "running",
      threadId: root.threadId,
      agentName: participation.agent.name,
      agent: participation.agent,
      kind: participation.kind,
    };

    const stop = () =>
      run.controller.abort(new ThreadError(`${participation.agent.name} was stopped.`));

    root.controller.signal.addEventListener("abort", stop, { once: true });

    root.children.set(run.id, run);

    const end = () => {
      void this.host
        .track(run, () => {
          run.ended = true;

          root.controller.signal.removeEventListener("abort", stop);
          root.children.delete(run.id);
          finished.resolve();
        })
        .catch((cause: unknown) => this.host.reportError(cause));
    };

    const recorded = await this.host
      .serialize(run, async () => {
        const events = await this.host.database.beginChildRun(
          root.mission.id,
          root.id,
          run.id,
          stage.prompt.slice(0, childMissionLimit),
          [],
          participation,
        );

        for (const event of events) this.host.publish(event, run.threadId);
      })
      .then(
        () => true,
        (cause: unknown) => {
          this.host.reportError(cause);

          return false;
        },
      );

    if (!recorded) {
      end();

      return null;
    }

    return {
      run,
      end,
      approve: this.host.permission(run, {
        scope: stage.approvalScope,
        protectedDirectories: stage.protectedDirectories,
      }),
    };
  }

  private drive(
    child: { run: LiveRun; end(): void },
    projector: { reply(): { started: boolean; messageId: string; text: string } },
    turn: () => Promise<void>,
  ): Promise<boolean> {
    const { run } = child;

    return runPromise(
      attempt(async () => {
        await turn();

        const reply = projector.reply();

        if (reply.started)
          await this.host.emit(run, [
            await this.host.endResponse(run, reply.messageId, reply.text),
          ]);

        await this.host.emit(run, [{ type: "run-status", status: "completed", message: null }]);

        return true;
      }).pipe(
        Effect.catch((cause) => {
          const { status, message } = runFailure(
            run,
            () => this.host.closing(),
            cause,
            `${run.agentName ?? "The agent"} stopped unexpectedly.`,
          );

          return attempt(async () => {
            const reply = projector.reply();

            await this.host.emit(run, [
              ...(reply.started
                ? [await this.host.endResponse(run, reply.messageId, reply.text)]
                : []),
              { type: "run-status", status, message },
            ]);
          }).pipe(
            Effect.catch((failure) => Effect.sync(() => this.host.reportError(failure))),
            Effect.as(false),
          );
        }),
        Effect.ensuring(Effect.sync(() => child.end())),
      ),
    );
  }
}
