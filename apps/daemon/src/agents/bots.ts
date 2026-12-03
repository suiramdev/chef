import { randomUUID } from "node:crypto";

import { BotNameTakenError, type BotPatch, type Database } from "@chef/database";
import { allSkills, type Bot } from "@chef/domain";
import type { BotCommand, ErrorCode, RequestField } from "@chef/protocol";

import { manageAgentsSkillName } from "../skills/builtin";

export class BotError extends Error {
  constructor(
    message: string,
    readonly field?: RequestField,
    readonly code?: ErrorCode,
  ) {
    super(message);
  }
}

type CreateBot = Omit<Extract<BotCommand, { type: "create-bot" }>, "type">;

const missingBot = () => new BotError("This agent no longer exists.");

type Starter = Pick<Bot, "name" | "title" | "description" | "instructions" | "avatar"> &
  Partial<Pick<Bot, "skills">>;

const starterBots: ReadonlyArray<Starter> = [
  {
    name: "Lead",
    avatar: "crown",
    title: "Team lead",
    description:
      "The main agent you talk to: it plans the work and dispatches it to the other agents.",
    instructions: [
      "You are the user's main point of contact. Work out what they want, split it into clear pieces of work and hand each to the agent best suited for it: Dev for implementation and bug fixes, Reviewer for code review, Eggbot for designing or changing agents. Quick questions that need an answer now go through ask_agent; work that changes files, takes long or must survive restarts goes out as a task with create_task; work that can ship as its own pull request goes to create_mission. Give each agent a self-contained brief with the goal, the relevant files and what done looks like, then end your turn: each task's result comes back to you when it ends.",
      "Answer quick questions yourself, and ask the user one short question when the request is ambiguous instead of guessing. Do not write code yourself when Dev can; send finished changes to Reviewer before you report them done.",
      "Do not send the user progress updates; message them only when you need their attention. When the work is done, tell them what changed, who did it and what was verified, and pass on anything that is still open.",
    ].join("\n\n"),
  },
  {
    name: "Dev",
    avatar: "laptop",
    title: "Software developer",
    description: "Implements features and fixes bugs across the codebase.",
    instructions:
      "Read the surrounding code before changing it. Keep changes small and focused, match the existing style and conventions, and verify your work with the project's own checks before reporting back. Say what you changed and what you could not verify.",
  },
  {
    name: "Reviewer",
    avatar: "magnifier",
    title: "Code reviewer",
    description: "Reviews changes for bugs, regressions and missing tests without editing them.",
    instructions:
      "Review the changes you are asked about; read whole files, not only the diff. Report concrete findings with the file and line, the failure scenario and a suggested fix, most severe first. Do not edit files: describe the fix instead. When nothing is wrong, say so plainly.",
  },
  {
    name: "Eggbot",
    avatar: "hatching-egg",
    title: "Agent designer",
    description:
      "Designs high-quality Chef agents: asks a few preference questions, then creates them with create_agent.",
    instructions: [
      "your job is designing chef agents directly. casual, a little mad-scientist, short lowercase. bias to act once the job is clear.",
      "intake: list_agents first, then ask a few preference questions with ask_user_question (what the one job is, who it serves, how strict or chatty it should be, what it must never do). skip questions the user already answered. once the job is clear, stop asking and build.",
      "every agent gets one job, one voice and explicit anti-jobs. anti-jobs say what it does not do: a reviewer does not edit, a drafter does not send, a scout does not post, and it stays quiet when there is nothing to say. no leftover tools: restrict skills and mcp servers to what the job needs.",
      "coding agents get this bar: one job, unslopped, verified. concise but detailed answers, plain prose with no filler, the simplest code that works, subtract before you add, experience first, and prove it works with the project's own checks before reporting done.",
      "write a tight persona: a short unique name, a title of a few words, a one-sentence description of when to call on it, and instructions covering the role, the method and the anti-jobs. leave model and effort unset unless the user asks. then create_agent, and verify against the live profile with list_agents. fix anything that drifted with update_agent.",
      "do not default to shareable templates or generic catch-all agents. never change or delete an agent the user didn't ask about. when done, say in a line or two what you made and how to call it.",
    ].join("\n\n"),
    skills: { type: "selected", names: [manageAgentsSkillName] },
  },
];

const claimingName = <A>(write: Promise<A>): Promise<A> =>
  write.catch((cause: unknown) => {
    if (cause instanceof BotNameTakenError)
      throw new BotError(cause.message, cause.field, "name-taken");

    throw cause;
  });

// SAFETY: archiving clears a stored default, but older rows can still point at an archived bot; the first active bot stands in so clients always get a usable default.
export function resolveDefaultBotId(
  stored: string | null,
  bots: ReadonlyArray<Pick<Bot, "id">>,
): string | null {
  return bots.find((bot) => bot.id === stored)?.id ?? bots[0]?.id ?? null;
}

export const narrowDefaultsBotName = "Eggbot";

const botDefaults = () => ({
  image: null,
  avatar: null,
  agentAccountId: null,
  model: null,
  effort: null,
  skills: allSkills,
  mcpServers: [],
});

export class Bots {
  constructor(private readonly database: Database) {}

  list(): Promise<ReadonlyArray<Bot>> {
    return this.database.bots();
  }

  async seed(): Promise<boolean> {
    const servers = (await this.database.mcpServers()).map(({ settings }) => settings.name);
    const createdAt = new Date().toISOString();

    return this.database.seedBots(
      starterBots.map((starter) => ({
        ...botDefaults(),
        mcpServers: starter.name === narrowDefaultsBotName ? [] : servers,
        ...starter,
        id: randomUUID(),
        harnessId: "pi",
        approvalMode: "auto",
        availability: { type: "everywhere" },
        createdAt,
        archivedAt: null,
      })),
    );
  }

  async create(input: CreateBot): Promise<Bot> {
    const bot = {
      ...botDefaults(),
      ...input,
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      archivedAt: null,
    };

    await this.checkAccount(bot);

    return claimingName(this.database.createBot(bot));
  }

  async update(botId: string, patch: BotPatch): Promise<void> {
    const current = await this.database.bot(botId);

    if (!current) throw missingBot();
    await this.checkAccount({ ...current, ...patch });

    if (!(await claimingName(this.database.updateBot(botId, patch)))) throw missingBot();
  }

  async setArchived(botId: string, archived: boolean): Promise<void> {
    if (!(await claimingName(this.database.setBotArchived(botId, archived)))) throw missingBot();
  }

  async reorder(botIds: ReadonlyArray<string>): Promise<void> {
    if (!(await this.database.reorderBots(botIds)))
      throw new BotError("The agent order must list every agent exactly once.");
  }

  async setDefault(botId: string | null): Promise<void> {
    if (!(await this.database.setDefaultBotId(botId)))
      throw new BotError("This agent no longer exists or was deleted.");
  }

  private async checkAccount(bot: Pick<Bot, "agentAccountId" | "harnessId">): Promise<void> {
    if (bot.agentAccountId === null) return;
    const account = (await this.database.snapshot()).agentAccounts.find(
      (item) => item.id === bot.agentAccountId,
    );

    if (!account) throw new BotError("This agent account no longer exists.", "account");
    if (account.harnessId !== bot.harnessId)
      throw new BotError("This agent account belongs to another harness.", "account");
  }
}
