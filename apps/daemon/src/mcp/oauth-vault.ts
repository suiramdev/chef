import type { Database } from "@chef/database";
import type {
  OAuthClientInformationMixed,
  OAuthTokens,
} from "@modelcontextprotocol/sdk/shared/auth.js";
import { Effect, Option, Schema } from "effect";
import { log } from "evlog";

import { attempt, runPromise } from "../shared/errors";
import type { SecretStore } from "../shared/secrets";
import { McpServerError, describe } from "./errors";

export interface McpOAuthState {
  readonly serverUrl: string;
  readonly clientInformation?: OAuthClientInformationMixed | undefined;
  readonly tokens?: OAuthTokens | undefined;
  readonly tokensExpireAt?: number | undefined;
  readonly codeVerifier?: string | undefined;
}

export interface McpOAuthStore {
  readonly load: () => Promise<McpOAuthState | undefined>;
  readonly save: (state: McpOAuthState) => Promise<void>;
  readonly withRefreshLock: <A>(task: () => Promise<A>) => Promise<A>;
}

const decodeOAuthState = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.StructWithRest(Schema.Struct({ serverUrl: Schema.String }), [
      Schema.Record(Schema.String, Schema.Json),
    ]),
  ),
);

export class McpOAuthVault {
  private readonly states = new Map<string, McpOAuthState>();
  private readonly operations = new Map<string, Promise<void>>();
  private loading: Promise<void> | undefined;

  constructor(
    private readonly database: Database,
    private readonly secrets: SecretStore,
  ) {}

  ready(): Promise<void> {
    this.loading ??= this.load().catch((cause: unknown) => {
      this.loading = undefined;

      throw cause;
    });

    return this.loading;
  }

  read(name: string, url: string): McpOAuthState | undefined {
    const state = this.states.get(name);

    return state?.serverUrl === url ? state : undefined;
  }

  forget(name: string): void {
    this.states.delete(name);
  }

  remove(name: string, url: string): boolean {
    if (!this.read(name, url)) return false;
    this.states.delete(name);
    void this.serialized(name, () => this.database.deleteMcpOAuthCredential(name)).catch(
      (cause: unknown) =>
        log.warn({ action: "mcp_oauth_remove_failed", server: name, reason: describe(cause) }),
    );

    log.info({ action: "mcp_oauth_removed", server: name });

    return true;
  }

  store(name: string, url: string): McpOAuthStore {
    return {
      load: async () => {
        await this.ready();

        return this.read(name, url);
      },
      save: (state: McpOAuthState) => {
        this.states.set(name, { ...state, serverUrl: url });

        return this.serialized(name, async () => {
          const sealed = await this.secrets.seal(
            JSON.stringify({ ...state, serverUrl: url }),
            this.context(name, url),
          );

          if (
            !(await this.database.saveMcpOAuthCredential({
              serverName: name,
              serverUrl: url,
              sealed,
            }))
          )
            throw new McpServerError("This MCP server no longer exists.");

          log.info({ action: "mcp_oauth_saved", server: name });
        });
      },
      withRefreshLock: <A>(task: () => Promise<A>) => this.serialized(`refresh:${name}`, task),
    };
  }

  private context(name: string, url: string): string {
    return `mcp-oauth:${name}:${url}`;
  }

  private async load(): Promise<void> {
    for (const row of await this.database.mcpOAuthCredentials()) {
      const opened = await runPromise(
        attempt(() =>
          this.secrets.open(row.sealed, this.context(row.serverName, row.serverUrl)),
        ).pipe(
          Effect.map((json) => Option.some(decodeOAuthState(json))),
          Effect.catch((cause) =>
            Effect.sync(() => {
              log.warn({
                action: "mcp_oauth_unreadable",
                server: row.serverName,
                reason: describe(cause),
              });

              return Option.none();
            }),
          ),
        ),
      );

      // SAFETY: the envelope is AES-GCM sealed by this store from a state handed to save(), so an envelope that opens holds that same McpOAuthState.
      if (Option.isSome(opened)) this.states.set(row.serverName, opened.value as McpOAuthState);
    }
  }

  private serialized<A>(key: string, task: () => Promise<A>): Promise<A> {
    const previous = this.operations.get(key) ?? Promise.resolve();
    const run = previous.then(task);
    const settled = run.then(
      () => undefined,
      () => undefined,
    );

    this.operations.set(key, settled);
    void settled.then(() => {
      if (this.operations.get(key) === settled) this.operations.delete(key);
    });

    return run;
  }
}
