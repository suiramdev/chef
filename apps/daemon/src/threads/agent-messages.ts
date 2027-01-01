import { randomUUID } from "node:crypto";

import type {
  AgentMessageInput,
  AgentMessageKind,
  AgentMessageOutcome,
  Database,
  StoredAgentMessage,
} from "@chef/database";
import {
  type AgentMessageStop,
  type AgentMessageTarget,
  agentMessageTextLimit,
  type Author,
  type Bot,
  botAvailableIn,
  messageContext,
  type Mission,
  nameList,
} from "@chef/domain";
import type { SendAgentMessageCommand, SendMessageCommand } from "@chef/protocol";
import type { MessageSend } from "@usechef/plugin-sdk/daemon";
import { Match } from "effect";

import { sameName } from "../agents/agent-manager";
import { runOperation } from "../plugins/operations";
import { colleagueLine } from "./agent-service";
import { encodeHeldRequest } from "./held-request";
import type { MissionRun, ThreadCallbacks } from "./live-run";
import type { PromptAssembler } from "./prompt-assembler";

export const userHeading = "User prompt:";

export const chefHeading = "Message from Chef, not from the user:";

export interface MessageSender {
  readonly bot: Pick<Bot, "id" | "name">;
  readonly threadId: string;
  readonly missionId: string | null;
}

export type AgentMessageResult =
  | { readonly type: "refused"; readonly text: string }
  | {
      readonly type: "delivered";
      readonly target: AgentMessageTarget;
      readonly targetName: string;
      readonly text: string;
      readonly stop: AgentMessageStop | null;
    };

export interface AgentMessageDelivery {
  toAgent(
    from: MessageSender,
    request: { readonly agent: string; readonly message: string; readonly ask: boolean },
  ): Promise<AgentMessageResult>;
  toMission(
    from: MessageSender,
    request: { readonly mission: string; readonly message: string },
  ): Promise<AgentMessageResult>;
  collaborated(root: MissionRun, bot: Bot, answer: string): Promise<void>;
}

export interface AgentMessengerHost {
  readonly database: Database;
  readonly prompts: PromptAssembler;
  readonly callbacks: ThreadCallbacks;
  release(threadId: string): void;
  busy(threadId: string): boolean;
  closing(): boolean;
}

type Destination =
  | { readonly type: "agent"; readonly bot: Bot }
  | { readonly type: "mission"; readonly mission: Mission; readonly threadId: string };

class MessageStopped extends Error {
  constructor(
    readonly text: string,
    readonly stop: AgentMessageStop,
  ) {
    super("Chef stopped this message.");
  }
}

const cut = (text: string) =>
  text.length > agentMessageTextLimit
    ? `${text.slice(0, agentMessageTextLimit - 20)}\n\n(Message cut short.)`
    : text;

export function promptHeading(message: StoredAgentMessage | null): string {
  if (!message) return userHeading;
  const name = message.senderName;

  return Match.value(message.kind).pipe(
    Match.when(
      "message",
      () =>
        `${name}, another Chef agent, posted this message under its name. ${message.ask ? `${name} asked for an answer: your last message of this turn goes back to ${name}.` : `${name} expects no answer.`} ${colleagueLine}\n\nMessage from ${name}:`,
    ),
    Match.when(
      "answer",
      () => `${name} answered the message you sent it. ${colleagueLine}\n\nAnswer from ${name}:`,
    ),
    Match.when(
      "collaboration",
      () =>
        `${name}, an agent the user mentioned in this Mission, posted its answer in the conversation as a collaborator. ${colleagueLine}\n\nMessage from ${name}:`,
    ),
    Match.exhaustive,
  );
}

export class AgentMessenger implements AgentMessageDelivery {
  constructor(private readonly host: AgentMessengerHost) {}

  async toAgent(
    from: MessageSender,
    { agent, message, ask }: { agent: string; message: string; ask: boolean },
  ): Promise<AgentMessageResult> {
    const bots = (await this.host.database.bots()).filter((bot) => bot.archivedAt === null);
    const target = bots.find((bot) => sameName(bot.name, agent));
    const others = bots.filter((bot) => bot.id !== from.bot.id).map((bot) => bot.name);

    if (!target)
      return {
        type: "refused",
        text: `There is no agent named ${agent}. Message one of: ${others.length ? nameList(others) : "no other agents yet"}.`,
      };

    if (target.id === from.bot.id)
      return { type: "refused", text: "That's you. Message another agent." };

    const { text, stop } = await this.send(from, { type: "agent", bot: target }, message, ask);

    return {
      type: "delivered",
      target: { type: "agent", botId: target.id, name: target.name },
      targetName: target.name,
      text,
      stop,
    };
  }

  async toMission(
    from: MessageSender,
    { mission: wanted, message }: { mission: string; message: string },
  ): Promise<AgentMessageResult> {
    const snapshot = await this.host.database.snapshot();
    const live = snapshot.missions.filter((mission) => mission.archivedAt === null);
    const byId = live.find((mission) => mission.id === wanted);
    const named = byId ? [byId] : live.filter((mission) => sameName(mission.name, wanted));

    if (named.length > 1)
      return {
        type: "refused",
        text: `Several Missions are named ${wanted}: ${named.map((mission) => mission.id).join(", ")}. Choose one by id.`,
      };

    const mission = named[0];

    if (!mission) return { type: "refused", text: `There is no open Mission ${wanted}.` };

    if (mission.id === from.missionId)
      return {
        type: "refused",
        text: "You're in this Mission: answer in its conversation instead.",
      };

    const sender = snapshot.bots.find((bot) => bot.id === from.bot.id);

    if (!sender || !botAvailableIn(sender, mission.projectId))
      return {
        type: "refused",
        text: `You aren't available in ${mission.projectId === null ? "Missions outside Projects" : "this Mission's Project"}, so you can't post in it.`,
      };

    if (!mission.harnessId || !mission.agentAccountId)
      return {
        type: "refused",
        text: "This Mission has no agent conversation to post in.",
      };

    const { text, stop } = await this.send(
      from,
      { type: "mission", mission, threadId: mission.id },
      message,
      false,
    );

    return {
      type: "delivered",
      target: { type: "mission", missionId: mission.id },
      targetName: mission.name,
      text,
      stop,
    };
  }

  private send(
    from: MessageSender,
    destination: Destination,
    message: string,
    ask: boolean,
  ): Promise<{ readonly text: string; readonly stop: AgentMessageStop | null }> {
    const to: MessageSend["to"] =
      destination.type === "agent"
        ? { type: "agent", agentId: destination.bot.id }
        : { type: "mission", missionId: destination.mission.id };

    return runOperation(
      "message.send",
      {
        to,
        sentBy: { type: "agent", agentId: from.bot.id, missionId: from.missionId },
        text: cut(message),
      },
      async (input) => {
        const text = cut(input.text);
        const stop = await this.post({
          kind: "message",
          sender: from.bot,
          originThreadId: from.threadId,
          destination,
          text,
          ask,
          answers: null,
        });

        if (stop) throw new MessageStopped(text, stop);

        return text;
      },
      () => undefined,
    ).then(
      (text) => ({ text, stop: null }),
      (cause) => {
        if (cause instanceof MessageStopped) return { text: cause.text, stop: cause.stop };

        throw cause;
      },
    );
  }

  async collaborated(root: MissionRun, bot: Bot, answer: string): Promise<void> {
    const mission = (await this.host.database.snapshot()).missions.find(
      (item) => item.id === root.mission.id,
    );

    if (!mission) return;

    await this.post({
      kind: "collaboration",
      sender: bot,
      originThreadId: root.threadId,
      destination: { type: "mission", mission, threadId: root.threadId },
      text: answer,
      ask: false,
      answers: null,
    });
  }

  async userSpoke(author: Author | undefined, botId: string | null): Promise<void> {
    if (botId !== null && (author === undefined || author.type === "person"))
      await this.host.database.resetAgentMessages(botId);
  }

  async answerAsks(threadId?: string): Promise<void> {
    const pending = await this.host.database.pendingAsks(threadId);
    const threads = [...new Set(pending.map((ask) => ask.targetThreadId))];

    for (const target of threads) {
      if (this.host.closing() || this.host.busy(target)) continue;
      const { messages } = await this.host.prompts.chatLog(target);
      const bots = await this.host.database.bots();

      for (const ask of pending.filter((item) => item.targetThreadId === target)) {
        const answerer = bots.find((bot) => bot.id === ask.peer);
        const asked = messages.findIndex((message) => message.messageId === ask.messageId);
        const reply = messages
          .slice(asked + 1)
          .findLast((message) => message.role === "assistant" && message.runId === ask.runId)
          ?.text.trim();

        if (!answerer) continue;
        const destination = await this.origin(ask);

        if (!destination) continue;

        await this.post({
          kind: "answer",
          sender: answerer,
          originThreadId: target,
          destination,
          text: reply || `${answerer.name} ended its turn without an answer.`,
          ask: false,
          answers: ask.id,
        });
      }
    }
  }

  private async origin(ask: StoredAgentMessage): Promise<Destination | null> {
    const thread = await this.host.database.thread(ask.originThreadId);

    if (!thread) return null;

    if (thread.missionId === null) {
      const bot = thread.botId === null ? null : await this.host.database.bot(thread.botId);

      return bot && bot.archivedAt === null ? { type: "agent", bot } : null;
    }

    const mission = (await this.host.database.snapshot()).missions.find(
      (item) => item.id === thread.missionId,
    );

    return mission ? { type: "mission", mission, threadId: ask.originThreadId } : null;
  }

  private async post({
    kind,
    sender,
    originThreadId,
    destination,
    text,
    ask,
    answers,
  }: {
    kind: AgentMessageKind;
    sender: Pick<Bot, "id" | "name">;
    originThreadId: string;
    destination: Destination;
    text: string;
    ask: boolean;
    answers: string | null;
  }): Promise<AgentMessageStop | null> {
    const prompt = cut(text);
    const context = { mentions: [], attachmentIds: [] };
    const author: Author = { type: "bot", botId: sender.id, name: sender.name };
    const { threadId, missionId, peer, command } = await Match.value(destination).pipe(
      Match.discriminatorsExhaustive("type")({
        agent: async ({ bot }) => {
          const existing = await this.host.database.agentChat(bot.id);
          const opened = existing ?? (await this.host.database.openAgentChat(bot.id));

          if (!opened) throw new Error(`${bot.name}'s chat is closed.`);
          if (!existing) await this.host.callbacks.snapshotChanged();

          const command: SendAgentMessageCommand = {
            type: "send-agent-message",
            botId: bot.id,
            prompt,
            context,
          };

          return { threadId: opened, missionId: null, peer: bot.id, command };
        },
        mission: async ({ mission, threadId }) => {
          const command: SendMessageCommand = {
            type: "send-message",
            missionId: mission.id,
            threadId,
            prompt,
            model: mission.model,
            effort: mission.effort,
            effortAuto: mission.effortAuto,
            approvalMode: mission.approvalMode,
            context,
          };

          return {
            threadId,
            missionId: mission.id,
            peer: mission.ownerBotId ?? `chef:${mission.id}`,
            command,
          };
        },
      }),
    );

    const id = randomUUID();
    const input: AgentMessageInput = {
      id,
      kind,
      senderBotId: sender.id,
      senderName: sender.name,
      peer,
      originThreadId,
      targetThreadId: threadId,
      text: prompt,
      ask,
      answers,
      held: {
        message: { id, missionId, threadId, prompt, context: messageContext({ mentions: [] }, []) },
        request: encodeHeldRequest({ command, author }),
      },
    };

    const outcome: AgentMessageOutcome = await this.host.database.sendAgentMessage(input);

    if (outcome !== "sent") return outcome === "answered-already" ? null : outcome;

    await this.host.callbacks.snapshotChanged();
    this.host.release(threadId);

    return null;
  }
}
