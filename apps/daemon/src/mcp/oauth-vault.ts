import type { Database } from "@chef/database";
import type { McpOAuthState } from "@earendil-works/pi-mcp/oauth";
import { Effect, Option, Schema } from "effect";
import { log } from "evlog";

import type { PiMcpCredentials } from "../engines/pi/mcp";
import { attempt, runPromise } from "../shared/errors";
import type { SecretStore } from "../shared/secrets";
import { McpServerError, describe } from "./errors";

const decodeOAuthState = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.StructWithRest(Schema.Struct({ serverUrl: Schema.String }), [
      Schema.Record(Schema.String, Schema.Json),
    ]),
  ),
);

// SAFETY: Pi's MCP extension reads OAuth state synchronously (tokens, remove) as well as through the per-server store, so the opened states are cached here after one load; every change is sealed with the server name and URL as context and written through to SQLite in order, so mcp-auth.json is never used.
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

  store(name: string, url: string) {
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

  piCredentials(): PiMcpCredentials {
    const credentials: Pick<PiMcpCredentials, "forServer" | "tokens" | "remove"> = {
      forServer: (name, url) => this.store(name, url),
      tokens: (name, url) => this.read(name, url)?.tokens,
      remove: (name, url) => this.remove(name, url),
    };

    // SAFETY: Pi's extension calls only forServer, tokens and remove on its credential store (dist/extensions/mcp/index.js and runtime.js); the class isn't exported, so this SQLite-backed store stands in for its public shape.
    return credentials as PiMcpCredentials;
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

      // SAFETY: the envelope is AES-GCM sealed by this store from a state Pi handed to save(), so an envelope that opens holds that same McpOAuthState.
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
