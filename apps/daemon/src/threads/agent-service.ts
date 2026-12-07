import { randomUUID } from "node:crypto";

import type { ChildRunParticipation, Database } from "@chef/database";
import {
  type AgentReference,
  allSkills,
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
import { sameName } from "../agents/agent-manager";
import type { LiveSessions } from "../agents/live-sessions";
import {
  type AgentConsult,
  type AgentImage,
  type AgentManager,
  type AgentMissions,
  type AgentRequest,
  type AgentTasks,
  type AgentToolReply,
  refuse,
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

const consultMessageLimit = 8000;

const consultReplyLimit = 8000;

const maxActiveConsults = 3;

// SAFETY: a consult is a quick, read-only question: the agent asked can't ask another one in turn.
const maxConsultDepth = 1;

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

interface ConsultChain {
  readonly root: LiveRun;
  readonly requester: LiveRun;
  readonly self: AgentReference;
  readonly stage: AgentStage;
  readonly waiting: ReadonlyArray<AgentReference>;
}

export interface AgentHost {
  readonly database: Pick<Database, "beginChildRun" | "agentSession" | "setAgentSession">;
  readonly sessions: LiveSessions;
  readonly coalescing?: Coalescing;
  readonly runTurn: typeof runEngineTurn;
  readonly agentManager?: AgentManager;
  missions(run: LiveRun): AgentMissions;
  tasks(run: LiveRun): AgentTasks;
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

function rosterLine(roster: ReadonlyArray<Bot>): string {
  return roster.length
    ? `The chat has the user, ${defaultAgentName} (the default agent) and these agents: ${roster.map((bot) => `${bot.name} (${bot.title}): ${bot.description}`).join("; ")}.`
    : `The chat has the user and ${defaultAgentName}, the default agent.`;
}

const consultLine =
  "Quick questions that need an answer now go to another agent with ask_agent; it answers privately, reading but changing nothing, and the chat folds the exchange away. Work that changes files, takes long or must survive restarts goes to an agent as a task with create_task. Work that can ship as its own pull request goes to create_mission. Only your own messages answer the user.";

function botInstructions(bot: Bot, roster: ReadonlyArray<Bot>, consulted: boolean): string {
  return [
    `You are ${bot.name}, ${bot.title}, one of the agents in a Chef mission chat. ${bot.description}`,
    rosterLine(roster),
    consulted
      ? "Another agent is asking you privately; answer it, not the user."
      : `Your messages appear in the chat under your name and answer the user directly. ${consultLine}`,
    bot.instructions.trim() ? `Your instructions:\n${bot.instructions.trim()}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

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
    const chain: ConsultChain = { root, requester: root, self, stage, waiting: [self] };
    const child = await this.begin(chain, bot, { kind: "reply", agent: self });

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
          tasks: this.host.tasks(child.run),
          resume,
          keep: {
            sessions: this.host.sessions,
            threadId: root.threadId,
            missionId: root.mission.id,
            agent: bot.id,
          },
          instructions: botInstructions(bot, stage.roster, false),
          agents: this.consultant({ ...chain, requester: child.run }),
          messaging: true,
          prompt: `${stage.context}${chatSection(chat, resume === null)}\n\n${addressedLine(self, stage.addressed)}${stage.attached.section}\n\nUser prompt:\n${stage.prompt}`,
          userPrompt: stage.prompt,
          images: stage.attached.images,
        },
        (session) => projector.run(session),
      );
    });
  }

  private consultant(chain: ConsultChain): AgentConsult {
    const { stage, waiting } = chain;
    const everyone: ReadonlyArray<{ reference: AgentReference; bot: Bot | null }> = [
      { reference: piReference, bot: null },
      ...stage.roster.map((bot) => ({ reference: botReference(bot), bot })),
    ];

    const targets =
      waiting.length > maxConsultDepth
        ? []
        : everyone.filter(({ reference }) => !waiting.some((agent) => sameAgent(agent, reference)));

    return {
      description: `Ask another agent of this chat a quick question and get its answer back now. It reads the chat and the workspaces and answers you privately; the chat folds the exchange away. It only reads: Chef refuses its commands and file edits, and it can't ask other agents in turn. At most ${maxActiveConsults} agents answer at once. For work that changes files, takes long or must survive restarts, create a task instead; for work that can ship as its own pull request, start a Mission. Agents: ${targets.map(({ reference, bot }) => (bot ? `${bot.name} (${bot.title}: ${bot.description})` : `${reference.name} (the default agent)`)).join("; ")}.`,
      roster: targets.map(({ reference }) => reference.name),
      ask: async (name, message, signal, callId) => {
        const target = targets.find(({ reference }) => sameName(reference.name, name));

        if (!target)
          return refuse(
            `There is no agent named ${name} in this chat. Ask one of: ${nameList(targets.map(({ reference }) => reference.name))}.`,
          );

        return this.consult(chain, target.bot, message, signal, callId);
      },
    };
  }

  private async consult(
    chain: ConsultChain,
    bot: Bot | null,
    message: string,
    signal: AbortSignal | undefined,
    callId: string,
  ): Promise<AgentToolReply> {
    const { root, requester, self, stage, waiting } = chain;
    const target = bot ? botReference(bot) : piReference;

    if (requester.ended || requester.controller.signal.aborted)
      return refuse("The run that asked has stopped.");

    if (!message.trim() || message.length > consultMessageLimit)
      return refuse(`Write the message in 1 to ${consultMessageLimit} characters.`);

    const consulting = [...root.children.values()].filter(
      (child) => !child.ended && child.kind === "consult",
    ).length;

    if (consulting >= maxActiveConsults)
      return refuse(
        `At most ${maxActiveConsults} agents can answer at once. Wait for an answer, then ask again.`,
      );

    const consult = {
      kind: "consult",
      agent: target,
      requestedBy: self,
      requesterRunId: requester.id,
    } as const;

    // SAFETY: the event only holds a 1–256 character call id, so an odd provider id is left out rather than failing the ask.
    const participation =
      callId.length > 0 && callId.length <= 256 ? { ...consult, requesterCallId: callId } : consult;

    const child = await this.begin(chain, bot, participation, message, signal);

    if (!child) return refuse("Chef couldn't start that agent. Try again.");

    const projector = makeEventProjector({
      messageId: randomUUID(),
      phase: "delegation",
      replyLimit: consultReplyLimit,
      author: authorOf(target),
      emit: (events) => attempt(() => this.host.emit(child.run, events)),
      approve: (approval) => attempt(() => child.approve(approval)),
      coalescing: this.host.coalescing,
    });

    const relay = this.consultant({
      root,
      requester: child.run,
      self: target,
      stage,
      waiting: [...waiting, target],
    });

    const ok = await this.drive(child, projector, async () => {
      const chat = chatContext(await stage.chat(), participantOf(target), root.id, true);

      await this.host.runTurn(
        {
          ...this.launch(child.run, stage, bot),
          resume: null,
          instructions: bot ? botInstructions(bot, stage.roster, true) : undefined,
          agents: relay,
          prompt: `${stage.context}${chatSection(chat, true)}\n\nThe user's latest message, which ${waiting[0]!.name} is working on:\n${stage.prompt}\n\n${self.name} asks you privately:\n${message}\n\nYou may read files, but Chef refuses your commands and file edits here. Reply with your answer for ${self.name}; it goes back to ${self.name}, not to the user.`,
        },
        (session) => projector.run(session),
      );
    });

    if (!ok) return refuse(`${target.name} stopped before answering.`);

    return {
      text: projector.reply().text || `${target.name} finished without a reply.`,
      isError: false,
    };
  }

  private launch(run: LiveRun, stage: AgentStage, bot: Bot | null) {
    const account = stage.account;
    const model = bot?.model ?? account.defaultModel;
    const effort = bot?.effort ?? (bot?.model ? null : account.defaultEffort);
    const mcp: McpScope = bot
      ? { type: "bot", bot: bot.id, servers: bot.mcpServers }
      : { type: "enabled" };

    const skills = bot?.skills ?? allSkills;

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
    { root, requester, stage }: ConsultChain,
    bot: Bot | null,
    participation: ChildRunParticipation & { agent: AgentReference },
    message = stage.prompt,
    signal?: AbortSignal,
  ) {
    if (root.ended || root.controller.signal.aborted || this.host.closing()) return null;

    const finished = Promise.withResolvers<void>();
    const mission: Mission =
      bot?.approvalMode === "ask" ? { ...root.mission, approvalMode: "ask" } : root.mission;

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
      readOnly: participation.kind === "consult",
    };

    const stop = () =>
      run.controller.abort(new ThreadError(`${participation.agent.name} was stopped.`));

    const sources = [root.controller.signal, requester.controller.signal, signal].filter(
      (source): source is AbortSignal => source !== undefined,
    );

    for (const source of new Set(sources)) source.addEventListener("abort", stop, { once: true });

    root.children.set(run.id, run);

    const end = () => {
      void this.host
        .track(run, () => {
          run.ended = true;

          for (const source of new Set(sources)) source.removeEventListener("abort", stop);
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
          message.slice(0, consultMessageLimit),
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
