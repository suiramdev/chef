import type { Database } from "@chef/database";
import type { Credential, CredentialInfo, CredentialStore } from "@earendil-works/pi-ai";
import { Schema } from "effect";
import { log } from "evlog";

import type { SecretStore } from "../../shared/secrets";

export type PiCredentialDatabase = Pick<
  Database,
  "piCredential" | "piCredentialTypes" | "savePiCredential" | "deletePiCredential"
>;

const StoredCredential = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({
      type: Schema.Literal("api_key"),
      key: Schema.optional(Schema.String),
      env: Schema.optional(Schema.Record(Schema.String, Schema.String)),
    }),
    Schema.StructWithRest(
      Schema.Struct({
        type: Schema.Literal("oauth"),
        refresh: Schema.String,
        access: Schema.String,
        expires: Schema.Number,
      }),
      [Schema.Record(Schema.String, Schema.Unknown)],
    ),
  ]),
);

const decodeCredential = Schema.decodeUnknownSync(StoredCredential);
const encodeCredential = Schema.encodeSync(StoredCredential);

// SAFETY: each credential is sealed whole with the account and provider as AES-GCM context, so a row moved to another account or provider never opens; only its type is stored in the clear.
export class ChefCredentialStore implements CredentialStore {
  private readonly operations = new Map<string, Promise<void>>();

  constructor(
    private readonly database: PiCredentialDatabase,
    private readonly secrets: SecretStore,
    private readonly agentAccountId: string,
  ) {}

  async read(providerId: string): Promise<Credential | undefined> {
    const row = await this.database.piCredential(this.agentAccountId, providerId);

    if (!row) return undefined;

    return decodeCredential(await this.secrets.open(row.sealed, this.context(providerId)));
  }

  async list(): Promise<readonly CredentialInfo[]> {
    return (await this.database.piCredentialTypes(this.agentAccountId)).map(
      ({ providerId, type }) => ({ providerId, type }),
    );
  }

  modify(
    providerId: string,
    update: (current: Credential | undefined) => Promise<Credential | undefined>,
  ): Promise<Credential | undefined> {
    return this.serialized(providerId, async () => {
      const current = await this.read(providerId);
      const next = await update(current);

      if (next === undefined) return current;

      const sealed = await this.secrets.seal(encodeCredential(next), this.context(providerId));

      if (
        !(await this.database.savePiCredential({
          agentAccountId: this.agentAccountId,
          providerId,
          type: next.type,
          sealed,
        }))
      )
        throw new Error("This Pi account no longer exists.");

      log.info({
        action: "pi_credential_saved",
        agentAccountId: this.agentAccountId,
        providerId,
        type: next.type,
      });

      return next;
    });
  }

  delete(providerId: string): Promise<void> {
    return this.serialized(providerId, async () => {
      await this.database.deletePiCredential(this.agentAccountId, providerId);
      log.info({
        action: "pi_credential_deleted",
        agentAccountId: this.agentAccountId,
        providerId,
      });
    });
  }

  private context(providerId: string): string {
    return `pi-credential:${this.agentAccountId}:${providerId}`;
  }

  // SAFETY: CredentialStore requires one writer per provider; OAuth refresh runs inside modify, so two requests never rotate the same token twice.
  private serialized<A>(providerId: string, task: () => Promise<A>): Promise<A> {
    const previous = this.operations.get(providerId) ?? Promise.resolve();
    const run = previous.then(task);
    const settled = run.then(
      () => undefined,
      () => undefined,
    );

    this.operations.set(providerId, settled);
    void settled.then(() => {
      if (this.operations.get(providerId) === settled) this.operations.delete(providerId);
    });

    return run;
  }
}
