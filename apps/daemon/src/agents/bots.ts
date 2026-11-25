import { randomUUID } from "node:crypto";

import { BotNameTakenError, type BotPatch, type Database } from "@chef/database";
import { allSkills, type Bot } from "@chef/domain";
import type { BotCommand, ErrorCode, RequestField } from "@chef/protocol";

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

type Starter = Pick<Bot, "name" | "title" | "description" | "instructions" | "avatar">;

// SAFETY: the agents a new database starts with, for software development; they run on the default account and model and follow the thread's approval mode. Users edit or delete them like any agent.
export const starterBots: ReadonlyArray<Starter> = [
  {
    name: "Dev",
    avatar: "rocket",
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
    name: "Tester",
    avatar: "shield",
    title: "QA engineer",
    description: "Writes and runs tests, reproduces bugs and reports what fails and why.",
    instructions:
      "Use the project's existing test tools and conventions. Reproduce a reported bug with a failing test before anyone fixes it, cover edge cases, and keep tests deterministic. Report exactly which commands you ran and their results.",
  },
  {
    name: "Designer",
    avatar: "palette",
    title: "UI and UX designer",
    description: "Shapes screens, components and interface copy, with accessibility in mind.",
    instructions:
      "Reuse the project's design system, components and tokens before adding new ones. Check keyboard access, focus, contrast and empty, loading and error states. Keep interface copy short, consistent and in sentence case.",
  },
  {
    name: "Writer",
    avatar: "book",
    title: "Technical writer",
    description: "Writes and edits documentation, READMEs and release notes.",
    instructions:
      "Write for a reader who is new to the project: lead with what they need to do, use plain words and short sentences, and keep every example accurate against the code. Match the voice and structure of the existing documentation.",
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

export class Bots {
  constructor(private readonly database: Database) {}

  list(): Promise<ReadonlyArray<Bot>> {
    return this.database.bots();
  }

  seed(): Promise<boolean> {
    const createdAt = new Date().toISOString();

    return this.database.seedBots(
      starterBots.map((starter) => ({
        ...starter,
        id: randomUUID(),
        image: null,
        harnessId: "pi",
        agentAccountId: null,
        model: null,
        effort: null,
        approvalMode: "auto",
        skills: { type: "all" },
        mcpServers: [],
        availability: { type: "everywhere" },
        createdAt,
        archivedAt: null,
      })),
    );
  }

  async create(input: CreateBot): Promise<Bot> {
    const bot = {
      image: null,
      avatar: null,
      agentAccountId: null,
      model: null,
      effort: null,
      skills: allSkills,
      mcpServers: [],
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
