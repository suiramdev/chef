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

type CreateBot = Omit<Extract<BotCommand, { type: "create-bot" }>, "type" | "memory">;

const missingBot = () => new BotError("This agent no longer exists.");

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

  seed(starters: ReadonlyArray<Omit<Bot, "position">>): Promise<boolean> {
    return this.database.seedBots(starters);
  }

  async create(input: CreateBot, id: string = randomUUID()): Promise<Bot> {
    const bot = {
      ...botDefaults(),
      ...input,
      id,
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
