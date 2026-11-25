import { randomUUID } from "node:crypto";

import type { ChildRunParticipation, Database } from "@chef/database";
import {
  type AgentReference,
  allSkills,
  type Bot,
  type BotSkills,
  botUsesSkill,
  defaultAgentName,
  type MessageAuthor,
  type Mission,
  type ThreadEvent,
} from "@chef/domain";
import { Effect } from "effect";

import type { ResolvedAgentAccount } from "../agents/accounts";
import type { LiveSessions } from "../agents/live-sessions";
import type {
  AgentConsult,
  AgentImage,
  AgentManager,
  AgentRequest,
  AgentToolReply,
} from "../agents/request";
import type { runEngineTurn } from "../agents/run";
import type { McpScope } from "../engines/pi/mcp";
import { attempt, runPromise } from "../shared/errors";
import { manageAgentsSkillName } from "../skills/builtin";
import type { ApprovalPolicy } from "./approvals/approval-broker";
import type { ApprovalScope } from "./approvals/rules";
import { ThreadError } from "./errors";
import { makeEventProjector, type Coalescing, type EventBody } from "./event-projector";
import type { LiveRun } from "./live-run";
import type { ChatParticipant, PromptAssembler } from "./prompt-assembler";

export const consultMessageLimit = 8000;

export const consultReplyLimit = 8000;

// SAFETY: bounds how many private exchanges between agents run at once in one run, so agents asking each other can't fan out without limit.
export const maxActiveConsults = 3;

// SAFETY: bounds how far agents pass work along (Lead asks Dev, Dev asks Reviewer, …), so a chain of agents asking each other always ends.
export const maxConsultDepth = 3;

// SAFETY: what every agent of one run shares: the Mission's workspace, its approvals and the message the user sent. The account is the Mission's; Chef keeps a single Pi account, so a bot runs on it with its own model and instructions.
export interface AgentStage {
  readonly account: ResolvedAgentAccount;
  readonly cwd: string;
  readonly protectedDirectories: readonly string[];
  readonly approvalScope: ApprovalScope;
  readonly context: string;
  readonly attached: { readonly section: string; readonly images: ReadonlyArray<AgentImage> };
  readonly prompt: string;
  // SAFETY: the bots that may take part in this Mission's chat, in the user's order.
  readonly roster: ReadonlyArray<Bot>;
  readonly addressed: ReadonlyArray<AgentReference>;
}

export interface AgentHost {
  readonly database: Pick<Database, "beginChildRun" | "agentSession" | "setAgentSession">;
  readonly prompts: Pick<PromptAssembler, "chatContext">;
  readonly sessions: LiveSessions;
  readonly coalescing?: Coalescing;
  readonly runTurn: typeof runEngineTurn;
  readonly agentManager?: AgentManager;
  closing(): boolean;
  permission(run: LiveRun, policy: ApprovalPolicy): AgentRequest["onApproval"];
  emit(run: LiveRun, events: readonly EventBody[]): Promise<void>;
  serialize<T>(run: LiveRun, work: () => Promise<T>): Promise<T>;
  track(run: LiveRun, update: () => void): Promise<void>;
  publish(event: ThreadEvent, threadId: string): void;
  reportError(cause: unknown): void;
  endResponse(run: LiveRun, messageId: string, text: string): Promise<EventBody>;
}

// SAFETY: the agent tools come with the manage-agents skill, so a run whose skills leave it out can't change agents either.
export const agentManagerFor = (skills: BotSkills, manager: AgentManager | undefined) =>
  botUsesSkill(skills, manageAgentsSkillName) ? manager : undefined;

export const piReference: AgentReference = { botId: null, name: defaultAgentName };

export const botReference = (bot: Pick<Bot, "id" | "name">): AgentReference => ({
  botId: bot.id,
  name: bot.name,
});

const authorOf = (agent: AgentReference): MessageAuthor =>
  agent.botId === null ? { type: "pi" } : { type: "bot", botId: agent.botId, name: agent.name };

const participantOf = (agent: AgentReference): ChatParticipant =>
  agent.botId === null ? { type: "pi" } : { type: "bot", botId: agent.botId };

const sameAgent = (left: AgentReference, right: AgentReference) => left.botId === right.botId;

const nameList = (names: ReadonlyArray<string>) =>
  names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)!}`;

function rosterLine(roster: ReadonlyArray<Bot>): string {
  return roster.length
    ? `The chat has the user, ${defaultAgentName} (the default agent) and these agents: ${roster.map((bot) => `${bot.name} (${bot.title}): ${bot.description}`).join("; ")}.`
    : `The chat has the user and ${defaultAgentName}, the default agent.`;
}

const consultLine =
  "When another agent's knowledge or skills would help, ask it with the ask_agent tool, or hand it part of the work; it can pass work on to other agents in turn. Those exchanges stay private: the chat folds them away, and only your own messages answer the user.";

// SAFETY: appended to the engine's own system prompt, so the bot keeps the engine's tool guidance; the user's instructions for the bot come last and win on style.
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

// SAFETY: Pi is not a bot, so it learns about the chat through its turn prompt, which leaves its session's system prompt as it always was.
export function piChatNote(roster: ReadonlyArray<Bot>): string {
  return roster.length
    ? `You are ${defaultAgentName}, the default agent of this Chef mission chat. ${rosterLine(roster)} ${consultLine}\n`
    : "";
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

  // SAFETY: a mentioned bot answers in its own child run, which the chat shows as the bot's reply; it keeps a session per thread so it remembers what it said there, and reads what others said since.
  async reply(root: LiveRun, bot: Bot, stage: AgentStage): Promise<void> {
    const self = botReference(bot);
    const child = await this.begin(root, root, stage, bot, {
      kind: "reply",
      agent: self,
    });

    if (!child) return;

    const messageId = randomUUID();
    const projector = makeEventProjector({
      messageId,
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

    await this.drive(child, projector, messageId, async () => {
      const session = await this.host.database.agentSession(root.threadId, bot.id);
      const resume = session?.cwd === stage.cwd ? session.sessionId : null;
      const chat = await this.host.prompts.chatContext(
        root.threadId,
        participantOf(self),
        root.id,
        resume === null,
      );

      await this.host.runTurn(
        {
          ...this.launch(child.run, stage, bot),
          resume,
          keep: {
            sessions: this.host.sessions,
            threadId: root.threadId,
            missionId: root.mission.id,
            agent: bot.id,
          },
          instructions: botInstructions(bot, stage.roster, false),
          agents: this.consultant(root, child.run, self, stage),
          messaging: true,
          prompt: `${stage.context}${chatSection(chat, resume === null)}\n\n${addressedLine(self, stage.addressed)}${stage.attached.section}\n\nUser prompt:\n${stage.prompt}`,
          userPrompt: stage.prompt,
          images: stage.attached.images,
        },
        (session) => projector.run(session),
      );
    });
  }

  // SAFETY: the ask_agent tool of one speaker; it reaches the other agents of the chat, and Pi when a bot asks. `waiting` is the chain of agents waiting on this speaker's answer, the speaker last: none of them can be asked again, and the chain stops at maxConsultDepth, so agents passing work along never loop.
  consultant(
    root: LiveRun,
    requester: LiveRun,
    self: AgentReference,
    stage: AgentStage,
    waiting: ReadonlyArray<AgentReference> = [self],
  ): AgentConsult {
    const everyone: ReadonlyArray<{ reference: AgentReference; bot: Bot | null }> = [
      { reference: piReference, bot: null },
      ...stage.roster.map((bot) => ({ reference: botReference(bot), bot })),
    ];

    const targets =
      waiting.length > maxConsultDepth
        ? []
        : everyone.filter(({ reference }) => !waiting.some((agent) => sameAgent(agent, reference)));

    return {
      description: `Ask another agent of this chat a question, or hand it part of the work, and get its answer back. It works in the same workspaces with the same approvals, reads the chat, and answers you privately; the chat folds the exchange away. The agent you ask may pass part of the work on to another agent in turn, up to ${maxConsultDepth} agents down from the first ask, but never back to an agent waiting on it. At most ${maxActiveConsults} agents answer at once. Agents: ${targets.map(({ reference, bot }) => (bot ? `${bot.name} (${bot.title}: ${bot.description})` : `${reference.name} (the default agent)`)).join("; ")}.`,
      roster: targets.map(({ reference }) => reference.name),
      ask: async (name, message, signal) => {
        const target = targets.find(
          ({ reference }) => reference.name.toLocaleLowerCase() === name.trim().toLocaleLowerCase(),
        );

        if (!target)
          return {
            text: `There is no agent named ${name} in this chat. Ask one of: ${nameList(targets.map(({ reference }) => reference.name))}.`,
            isError: true,
          };

        return this.consult(root, requester, self, target.bot, stage, message, signal, waiting);
      },
    };
  }

  private async consult(
    root: LiveRun,
    requester: LiveRun,
    self: AgentReference,
    bot: Bot | null,
    stage: AgentStage,
    message: string,
    signal: AbortSignal | undefined,
    waiting: ReadonlyArray<AgentReference>,
  ): Promise<AgentToolReply> {
    const refuse = (text: string): AgentToolReply => ({ text, isError: true });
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

    const child = await this.begin(
      root,
      requester,
      stage,
      bot,
      { kind: "consult", agent: target, requestedBy: self, requesterRunId: requester.id },
      message,
      signal,
    );

    if (!child) return refuse("Chef couldn't start that agent. Try again.");

    const messageId = randomUUID();
    const projector = makeEventProjector({
      messageId,
      phase: "delegation",
      replyLimit: consultReplyLimit,
      author: authorOf(target),
      emit: (events) => attempt(() => this.host.emit(child.run, events)),
      approve: (approval) => attempt(() => child.approve(approval)),
      coalescing: this.host.coalescing,
    });

    // SAFETY: the consulted agent may pass part of the work on, never to an agent already waiting in this chain.
    const chain = [...waiting, target];
    const relay = this.consultant(root, child.run, target, stage, chain);
    const passOn = relay.roster.length
      ? `\n\nIf part of this calls for another agent's skills, hand it over with the ask_agent tool and use its answer in yours. ${nameList(waiting.map((agent) => agent.name))} ${waiting.length === 1 ? "is" : "are"} waiting on your answer and can't be asked.`
      : "";

    const ok = await this.drive(child, projector, messageId, async () => {
      const chat = await this.host.prompts.chatContext(
        root.threadId,
        participantOf(target),
        root.id,
        true,
      );

      await this.host.runTurn(
        {
          ...this.launch(child.run, stage, bot),
          resume: null,
          instructions: bot ? botInstructions(bot, stage.roster, true) : undefined,
          agents: relay,
          prompt: `${stage.context}${chatSection(chat, true)}\n\nThe user's latest message, which ${waiting[0]!.name} is working on:\n${stage.prompt}\n\n${self.name} asks you privately:\n${message}${passOn}\n\nReply with your answer for ${self.name}; it goes back to ${self.name}, not to the user.`,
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
    // SAFETY: a bot that names its own model and no effort runs at that model's default effort; otherwise the account's default effort applies, as it does for Pi.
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
    };
  }

  private async begin(
    root: LiveRun,
    requester: LiveRun,
    stage: AgentStage,
    bot: Bot | null,
    participation: ChildRunParticipation & { agent: AgentReference },
    message = stage.prompt,
    signal?: AbortSignal,
  ) {
    if (root.ended || root.controller.signal.aborted || this.host.closing()) return null;

    const finished = Promise.withResolvers<void>();
    // SAFETY: a bot that always asks keeps asking even when the user chose auto approvals.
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
      kind: participation.kind,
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

  // SAFETY: runs one agent turn to its end and records how it ended; it never throws, so one agent failing never fails the others or the message that addressed them.
  private drive(
    child: { run: LiveRun; end(): void },
    projector: { reply(): { started: boolean; messageId: string; text: string } },
    messageId: string,
    turn: () => Promise<void>,
  ): Promise<boolean> {
    const { run } = child;

    return runPromise(
      attempt(async () => {
        await turn();

        const reply = projector.reply();

        if (reply.started)
          await this.host.emit(run, [await this.host.endResponse(run, messageId, reply.text)]);

        await this.host.emit(run, [{ type: "run-status", status: "completed", message: null }]);

        return true;
      }).pipe(
        Effect.catch((cause) => {
          const message = (
            cause instanceof Error
              ? cause.message
              : `${run.agentName ?? "The agent"} stopped unexpectedly.`
          ).slice(0, 4096);

          const status = run.controller.signal.aborted
            ? this.host.closing()
              ? "interrupted"
              : "cancelled"
            : "failed";

          return attempt(async () => {
            const reply = projector.reply();

            await this.host.emit(run, [
              ...(reply.started ? [await this.host.endResponse(run, messageId, reply.text)] : []),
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
