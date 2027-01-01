import { randomUUID } from "node:crypto";

import type { Database, StoredCredential } from "@chef/database";
import type {
  AgentCredential,
  CredentialAudience,
  CredentialHolder,
  CredentialRequest,
} from "@chef/domain";
import { log } from "evlog";

import { Redactor, type Secret, shortestSecret } from "../shared/redaction";
import type { SecretStore } from "../shared/secrets";

export interface CredentialAnswer {
  readonly values: Readonly<Record<string, string>>;
  readonly audience: CredentialAudience;
}

export interface AgentCredentials {
  readonly holderId: CredentialHolder;
  list(): Promise<ReadonlyArray<Pick<AgentCredential, "name" | "label">>>;
  environment(command: string): Promise<Readonly<Record<string, string>>>;
  redactor(): Promise<Redactor>;
}

export class CredentialError extends Error {}

const longestValue = 16_384;

const reservedNames =
  /^(PATH|HOME|SHELL|USER|LOGNAME|PWD|OLDPWD|TMPDIR|TERM|IFS|ENV|BASH_.*|LD_.*|DYLD_.*|NODE_.*|GIT_.*|PI_.*|CHEF_.*)$/;

const reservable: ReadonlySet<string> = new Set(["NODE_AUTH_TOKEN", "GIT_TOKEN", "GIT_PASSWORD"]);

export const isReserved = (name: string) => reservedNames.test(name) && !reservable.has(name);

interface EnteredCredential extends Pick<AgentCredential, "name" | "label"> {
  readonly value: string;
}

const listed = (rows: ReadonlyArray<StoredCredential>): ReadonlyArray<AgentCredential> =>
  [...Map.groupBy(rows, ({ sharedId }) => sharedId)].flatMap(([id, [first, ...others]]) =>
    first
      ? [
          {
            id,
            name: first.name,
            label: first.label,
            holderIds: [first, ...others].map(({ holderId }) => holderId),
            updatedAt: first.updatedAt,
          },
        ]
      : [],
  );

const contextOf = ({ holderId, name }: Pick<StoredCredential, "holderId" | "name">) =>
  `agent-credential:${holderId}:${name}`;

const mentions = (command: string, name: string) =>
  new RegExp(`(?<![A-Za-z0-9_])${name}(?![A-Za-z0-9_])`).test(command);

export const holderOf = (botId: string | null): CredentialHolder => botId ?? "assistant";

export class CredentialVault {
  private readonly opened = new Map<string, { readonly sealed: string; readonly value: string }>();

  constructor(
    private readonly database: Pick<
      Database,
      "credentials" | "saveCredentials" | "deleteCredential"
    >,
    private readonly secrets: Pick<SecretStore, "seal" | "open">,
  ) {}

  async list(): Promise<ReadonlyArray<AgentCredential>> {
    return listed(await this.database.credentials());
  }

  async save(botId: string | null, request: CredentialRequest, answer: CredentialAnswer) {
    const own = holderOf(botId);
    const holderId = answer.audience === "all" ? "all" : own;

    const entered = request.fields.map(({ name, label }) => {
      const value = answer.values[name]?.trim() ?? "";

      if (!value) throw new CredentialError(`Enter the ${label}, or deny this request.`);

      return { id: randomUUID(), name, label, value };
    });

    await this.store(entered, [holderId], holderId === "all" ? own : null);
  }

  async add(credential: EnteredCredential & Pick<AgentCredential, "holderIds">) {
    await this.put(randomUUID(), credential);
  }

  async update(
    id: string,
    {
      value,
      ...credential
    }: Pick<AgentCredential, "name" | "label" | "holderIds"> & { readonly value: string | null },
  ) {
    const saved = (await this.database.credentials()).find(({ sharedId }) => sharedId === id);

    if (!saved) throw new CredentialError("This credential was deleted. Add it again.");

    const kept = value ?? (await this.open(saved));

    if (kept === null)
      throw new CredentialError("Chef couldn't decrypt the saved value. Enter it again.");

    await this.put(id, { ...credential, value: kept });
  }

  private async put(
    id: string,
    { name, label, value, holderIds }: EnteredCredential & Pick<AgentCredential, "holderIds">,
  ) {
    if (isReserved(name))
      throw new CredentialError(`${name} is a system variable. Choose a specific name.`);

    const entered = { name, label: label.trim(), value: value.trim() };

    if (!entered.value) throw new CredentialError("Enter a value.");

    await this.store(
      [{ ...entered, id }],
      holderIds.includes("all") ? ["all"] : [...new Set(holderIds)],
      null,
    );
  }

  private async store(
    entered: ReadonlyArray<EnteredCredential & Pick<AgentCredential, "id">>,
    holderIds: ReadonlyArray<CredentialHolder>,
    supersedes: CredentialHolder | null,
  ) {
    const updatedAt = new Date().toISOString();

    for (const { label, value } of entered) {
      if (value.length < shortestSecret)
        throw new CredentialError(
          `The ${label} is shorter than ${shortestSecret} characters, too short for Chef to keep it hidden.`,
        );

      if (value.length > longestValue || value.includes("\0"))
        throw new CredentialError(`Chef can't save this ${label}. Check it and try again.`);
    }

    const sealed = await Promise.all(
      entered.flatMap(({ id: sharedId, name, label, value }) =>
        holderIds.map(async (holderId) => ({
          id: randomUUID(),
          sharedId,
          name,
          label,
          holderId,
          updatedAt,
          sealed: await this.secrets.seal(value, contextOf({ holderId, name })),
        })),
      ),
    ).catch((cause: unknown) => {
      throw new CredentialError(
        "Chef couldn't reach the key that encrypts credentials, so it saved nothing. Unlock your keychain and try again.",
        { cause },
      );
    });

    await this.database.saveCredentials(sealed, supersedes);
    log.info({
      action: "credentials_saved",
      audience: holderIds.includes("all") ? "all" : "agent",
      count: entered.length,
    });
  }

  async remove(id: string): Promise<void> {
    this.opened.clear();

    if (!(await this.database.deleteCredential(id)))
      throw new CredentialError("This credential was already deleted.");
  }

  forAgent(botId: string | null): AgentCredentials {
    const holderId = holderOf(botId);

    return {
      holderId,
      list: () => this.usable(holderId),
      environment: async (command) => {
        const named = (await this.usable(holderId)).filter(({ name }) => mentions(command, name));

        const values = await Promise.all(
          named.map(async (credential) => {
            const value = await this.open(credential);

            if (value === null)
              throw new CredentialError(
                `Chef couldn't decrypt ${credential.name}. Ask the user to enter it again with request_credential, with replace set to true.`,
              );

            return [credential.name, value] as const;
          }),
        );

        return Object.fromEntries(values);
      },
      redactor: () => this.redactor(),
    };
  }

  private async redactor(): Promise<Redactor> {
    const secrets = await Promise.all(
      (await this.database.credentials()).map(async (credential): Promise<Secret[]> => {
        const value = await this.open(credential);

        return value === null ? [] : [{ name: credential.name, value }];
      }),
    );

    return new Redactor(secrets.flat());
  }

  private async usable(holderId: CredentialHolder): Promise<ReadonlyArray<StoredCredential>> {
    const saved = await this.database.credentials();
    const own = saved.filter((credential) => credential.holderId === holderId);
    const names = new Set(own.map(({ name }) => name));

    return [...own, ...saved.filter((item) => item.holderId === "all" && !names.has(item.name))];
  }

  private async open(credential: StoredCredential): Promise<string | null> {
    const cached = this.opened.get(credential.id);

    if (cached?.sealed === credential.sealed) return cached.value;

    return this.secrets.open(credential.sealed, contextOf(credential)).then(
      (value) => {
        this.opened.set(credential.id, { sealed: credential.sealed, value });

        return value;
      },
      () => {
        log.warn({ action: "credential_unreadable", credentialId: credential.id });

        return null;
      },
    );
  }
}
