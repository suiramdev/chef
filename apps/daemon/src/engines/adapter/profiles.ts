import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";

import { Schema } from "effect";
import { log } from "evlog";

import type { SecretStore } from "../../shared/secrets";
import type { AgentProfile, CliAgent } from "./agents";
import type {
  ProviderAccountDatabase,
  ProviderAccounts,
  StoredProviderAccount,
} from "./provider-accounts";

const StoredProfile = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({
      type: Schema.Literal("oauth"),
      directory: Schema.NullOr(Schema.String),
    }),
    Schema.Struct({
      type: Schema.Literal("api_key"),
      key: Schema.String,
      variable: Schema.String,
    }),
  ]),
);

export type StoredProfile = typeof StoredProfile.Type;

const decodeProfile = Schema.decodeUnknownSync(StoredProfile);
const encodeProfile = Schema.encodeSync(StoredProfile);

export const nativeProfile: AgentProfile = { directory: null, variables: {} };

export class ProfileStore {
  constructor(
    private readonly database: ProviderAccountDatabase,
    private readonly secrets: SecretStore,
    private readonly accounts: ProviderAccounts,
    private readonly root: string,
  ) {}

  directory(agent: CliAgent, accountId: string): string {
    return join(this.root, agent.id, accountId);
  }

  async prepare(agent: CliAgent, accountId: string): Promise<AgentProfile> {
    const directory = this.directory(agent, accountId);

    await mkdir(directory, { recursive: true, mode: 0o700 });

    return { directory, variables: {} };
  }

  async open(agent: CliAgent, account: StoredProviderAccount | null): Promise<AgentProfile> {
    if (!account) return nativeProfile;

    const stored = await this.read(account);

    if (!stored) throw new Error(`The ${account.name} account was removed. Choose another one.`);

    if (stored.type === "oauth") return { directory: stored.directory, variables: {} };
    if (!agent.profileVariable)
      return { directory: null, variables: await this.keys(agent, account) };

    const profile = await this.prepare(agent, account.id);

    return { ...profile, variables: { [stored.variable]: stored.key } };
  }

  private async keys(
    agent: CliAgent,
    chosen: StoredProviderAccount,
  ): Promise<Readonly<Record<string, string>>> {
    const others = (await this.accounts.of(agent.id)).filter(
      ({ id, paused }) => !paused && id !== chosen.id,
    );

    const variables: Record<string, string> = {};

    for (const account of [...others.toReversed(), chosen]) {
      const stored = await this.read(account);

      if (stored?.type === "api_key") variables[stored.variable] = stored.key;
    }

    return variables;
  }

  async read({ id, providerId }: Pick<StoredProviderAccount, "id" | "providerId">) {
    const row = await this.database.providerSecret(id);

    return row
      ? decodeProfile(await this.secrets.open(row.sealed, this.context(providerId, id)))
      : undefined;
  }

  async save(
    agent: CliAgent,
    account: { readonly id?: string; readonly name: string },
    profile: StoredProfile,
  ): Promise<string> {
    const id = account.id ?? randomUUID();
    const sealed = await this.secrets.seal(encodeProfile(profile), this.context(agent.id, id));

    const saved = await this.database.saveProviderSecret({
      id,
      agentAccountId: this.accounts.agentAccountId,
      providerId: agent.id,
      name: account.name,
      type: profile.type,
      sealed,
    });

    if (!saved) throw new Error("This agent account no longer exists.");

    if (profile.type === "api_key")
      await this.accounts.save(
        { id },
        { hint: profile.key.length >= 16 ? profile.key.slice(-4) : null },
      );

    log.info({
      action: "agent_profile_saved",
      agent: agent.id,
      accountId: id,
      type: profile.type,
    });

    return id;
  }

  async remove(agent: CliAgent, accountId: string): Promise<void> {
    await this.database.deleteProviderAccount(this.accounts.agentAccountId, accountId);
    await this.discard(agent, accountId);
    log.info({ action: "agent_profile_removed", agent: agent.id, accountId });
  }

  discard(agent: CliAgent, accountId: string): Promise<void> {
    return rm(this.directory(agent, accountId), { recursive: true, force: true });
  }

  private context(providerId: string, id: string): string {
    return `agent-profile:${this.accounts.agentAccountId}:${providerId}:${id}`;
  }
}
