import { join } from "node:path";

import type { Database, StoredMcpServer } from "@chef/database";
import type { McpServer, McpServerSettings, McpServerStatus } from "@chef/domain";
import type { McpServerCommand } from "@chef/protocol";
import type { McpServerEntry } from "@earendil-works/pi-coding-agent";
import type { AuthProvider } from "@earendil-works/pi-mcp";
import { Duration, Effect, Schema } from "effect";
import { log } from "evlog";

import { narrowDefaultsBotName } from "../agents/bots";
import {
  chefMcpTransport,
  loadPiMcp,
  type McpScope,
  type PiMcp,
  type PiMcpConfigPatch,
  type PiMcpHost,
  type PiMcpSetup,
  signInWithPi,
} from "../engines/pi/mcp";
import { openPiDirectory } from "../engines/pi/sdk";
import { attempt, runPromise } from "../shared/errors";
import { withoutGitEnvironment } from "../shared/processes";
import type { SecretStore } from "../shared/secrets";
import { daemonVersion } from "../shared/version";
import { McpServerError, describe, statusLimit } from "./errors";
import { McpOAuthVault } from "./oauth-vault";

type McpServerInput = Omit<Extract<McpServerCommand, { type: "update-mcp-server" }>, "type">;

type CreateMcpServer = Omit<Extract<McpServerCommand, { type: "create-mcp-server" }>, "type">;

const decodeSecrets = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.String)),
);

const probeTimeout = Duration.seconds(45);

const missing = () => new McpServerError("This MCP server no longer exists.");

const secretContext = (name: string) => `mcp-server:${name}`;

const usesOAuth = (settings: McpServerSettings) =>
  settings.transport.type === "http" &&
  !settings.transport.headers.some((header) => header.toLowerCase() === "authorization");

export interface McpServersOptions {
  readonly database: Database;
  readonly secrets: SecretStore;
  readonly dataDirectory: string;
  readonly changed: () => void;
  // SAFETY: an enabled server's settings or sign-in changed; agent sessions kept open with the old connections must reopen.
  readonly reconfigured?: () => void;
}

export class McpServers implements PiMcpHost {
  private readonly vault: McpOAuthVault;
  private readonly pi: { readonly root: string; readonly agentDir: string };
  private readonly statuses = new Map<string, McpServerStatus>();
  private readonly checks = new Map<string, symbol>();
  private readonly signIns = new Map<string, AbortController>();

  constructor(private readonly options: McpServersOptions) {
    this.vault = new McpOAuthVault(options.database, options.secrets);
    this.pi = openPiDirectory(options.dataDirectory);
  }

  async list(): Promise<McpServer[]> {
    const servers = await this.options.database.mcpServers();

    await this.vault
      .ready()
      .catch((cause: unknown) =>
        log.warn({ action: "mcp_oauth_unavailable", reason: describe(cause) }),
      );

    return servers.map(({ settings }) => ({
      ...settings,
      signedIn:
        settings.transport.type === "http" &&
        this.vault.read(settings.name, settings.transport.url)?.tokens !== undefined,
      status: this.statuses.get(settings.name) ?? { type: "unchecked" },
    }));
  }

  async create(input: CreateMcpServer): Promise<void> {
    const { settings, secrets } = this.settings(input, input.enabled, new Date().toISOString(), {});
    const existing = (await this.options.database.mcpServers()).map(
      ({ settings }) => settings.name,
    );

    if (!(await this.options.database.createMcpServer(await this.sealed(settings, secrets))))
      throw new McpServerError(
        `An MCP server named "${input.name}" already exists. MCP server names that differ only in - and _ count as the same.`,
        "name",
        "name-taken",
      );

    for (const bot of await this.options.database.bots())
      if (
        existing.length > 0
          ? existing.every((name) => bot.mcpServers.includes(name))
          : bot.name !== narrowDefaultsBotName
      )
        await this.options.database.updateBot(bot.id, {
          mcpServers: [...bot.mcpServers, settings.name],
        });

    log.info({
      action: "mcp_server_created",
      server: input.name,
      transport: settings.transport.type,
    });

    if (settings.enabled) {
      this.options.reconfigured?.();
      this.check(settings.name);
    }
  }

  async update(input: McpServerInput): Promise<void> {
    const current = await this.options.database.mcpServer(input.name);

    if (!current) throw missing();

    const { settings, secrets } = this.settings(
      input,
      current.settings.enabled,
      current.settings.createdAt,
      await this.openSecrets(current),
    );

    if (!(await this.options.database.updateMcpServer(await this.sealed(settings, secrets))))
      throw missing();

    if (
      current.settings.transport.type !== "http" ||
      settings.transport.type !== "http" ||
      current.settings.transport.url !== settings.transport.url
    )
      this.vault.forget(settings.name);

    log.info({
      action: "mcp_server_updated",
      server: input.name,
      transport: settings.transport.type,
    });

    this.statuses.delete(settings.name);

    if (settings.enabled) {
      this.options.reconfigured?.();
      this.check(settings.name);
    }
  }

  async remove(name: string): Promise<void> {
    this.signIns.get(name)?.abort();

    const enabled = (await this.options.database.mcpServer(name))?.settings.enabled;

    if (!(await this.options.database.removeMcpServer(name))) throw missing();
    this.vault.forget(name);
    this.statuses.delete(name);
    this.checks.delete(name);
    log.info({ action: "mcp_server_removed", server: name });

    if (enabled) this.options.reconfigured?.();
  }

  async setEnabled(name: string, enabled: boolean): Promise<void> {
    if (!(await this.options.database.setMcpServerEnabled(name, enabled))) throw missing();
    log.info({ action: "mcp_server_enabled", server: name, enabled });
    this.statuses.delete(name);
    this.options.reconfigured?.();

    if (enabled) this.check(name);
  }

  // SAFETY: a check connects outside any session, like `pi mcp list`, and reports into Settings; only the newest check of a server may set its status.
  check(name: string): void {
    const attemptId = Symbol(name);

    this.checks.set(name, attemptId);
    this.status(name, { type: "checking" });

    void runPromise(
      attempt(async () => {
        const stored = await this.options.database.mcpServer(name);

        if (!stored) throw missing();

        return this.probe(stored);
      }).pipe(
        Effect.timeoutOrElse({
          duration: probeTimeout,
          orElse: () =>
            Effect.succeed<McpServerStatus>({
              type: "failed",
              message: "The server didn't answer within 45 seconds.",
            }),
        }),
        Effect.catch((cause) =>
          Effect.succeed<McpServerStatus>({ type: "failed", message: describe(cause) }),
        ),
        Effect.tap((status) =>
          Effect.sync(() => {
            if (this.checks.get(name) !== attemptId) return;
            this.checks.delete(name);
            log.info({ action: "mcp_server_checked", server: name, state: status.type });
            this.status(name, status);
          }),
        ),
      ),
    );
  }

  async signIn(name: string): Promise<void> {
    const stored = await this.options.database.mcpServer(name);

    if (!stored) throw missing();
    if (!usesOAuth(stored.settings))
      throw new McpServerError(
        "Only HTTP servers without an Authorization header sign in with OAuth.",
      );

    if (this.signIns.has(name)) return;

    const controller = new AbortController();
    const entry = await this.entry(stored);

    this.signIns.set(name, controller);
    this.checks.delete(name);
    this.status(name, { type: "signing-in", url: null });
    log.info({ action: "mcp_sign_in_started", server: name });

    void signInWithPi({
      agentDir: this.pi.agentDir,
      cwd: this.options.dataDirectory,
      server: entry,
      setup: {
        ...this.hooks(),
        openUrl: (url) => {
          if (
            this.signIns.get(name) === controller &&
            URL.canParse(url) &&
            ["https:", "http:"].includes(new URL(url).protocol)
          )
            this.status(name, { type: "signing-in", url });
        },
      },
      signal: controller.signal,
    })
      .then(
        (failure) => failure,
        (cause: unknown) => describe(cause),
      )
      .then((failure) => {
        if (this.signIns.get(name) !== controller) return;
        this.signIns.delete(name);
        log.info({
          action: "mcp_sign_in_finished",
          server: name,
          outcome: controller.signal.aborted ? "cancelled" : failure ? "failed" : "signed-in",
        });

        if (failure && !controller.signal.aborted)
          this.status(name, { type: "failed", message: failure.slice(0, statusLimit) });
        else {
          if (!controller.signal.aborted) this.options.reconfigured?.();
          this.check(name);
        }
      });
  }

  cancelSignIn(name: string): void {
    this.signIns.get(name)?.abort();
  }

  async signOut(name: string): Promise<void> {
    const stored = await this.options.database.mcpServer(name);

    if (!stored) throw missing();
    await this.vault.ready();

    if (stored.settings.transport.type === "http")
      this.vault.remove(name, stored.settings.transport.url);

    if (stored.settings.enabled) {
      this.options.reconfigured?.();
      this.check(name);
    }
  }

  async session(scope: McpScope): Promise<PiMcpSetup> {
    await this.vault.ready();

    const stored = await this.options.database.mcpServers();
    const byName = new Map(stored.map((server) => [server.settings.name, server]));
    const errors: string[] = [];
    const chosen =
      scope.type === "enabled"
        ? stored.filter((server) => server.settings.enabled)
        : scope.servers.flatMap((name) => {
            const server = byName.get(name);

            if (!server)
              errors.push(
                `${scope.bot} uses the MCP server "${name}", which isn't set up in Settings › MCP.`,
              );
            else if (!server.settings.enabled)
              errors.push(`${scope.bot} uses the MCP server "${name}", which is turned off.`);

            return server?.settings.enabled ? [server] : [];
          });

    const servers = await Promise.all(
      chosen.map((server) =>
        this.entry(server).then(
          (entry) => [entry],
          (cause: unknown) => {
            errors.push(`${server.settings.name}: ${describe(cause)}`);

            return [];
          },
        ),
      ),
    );

    log.info({
      action: "mcp_session_scoped",
      scope: scope.type,
      servers: chosen.map((server) => server.settings.name),
      problems: errors.length,
    });

    return {
      ...this.hooks(),
      config: { servers: servers.flat(), errors },
      // SAFETY: Pi opens an authorization URL only for its /mcp login command, which Chef sessions never dispatch; signing in happens from Settings › MCP, so a session never launches a browser.
      openUrl: () => log.warn({ action: "mcp_session_authorization_ignored" }),
    };
  }

  private hooks(): Omit<PiMcpSetup, "config" | "openUrl"> {
    return {
      credentials: this.vault.piCredentials(),
      logPath: join(this.pi.root, "mcp.log"),
      updateConfig: (entry, patch) => {
        void this.applyPatch(entry.name, patch).catch((cause: unknown) =>
          log.warn({
            action: "mcp_server_patch_failed",
            server: entry.name,
            reason: describe(cause),
          }),
        );
      },
    };
  }

  private async applyPatch(name: string, patch: PiMcpConfigPatch): Promise<void> {
    const current = await this.options.database.mcpServer(name);

    if (!current) throw missing();

    await this.options.database.updateMcpServer({
      settings: {
        ...current.settings,
        enabled: patch.enabled ?? current.settings.enabled,
        exposure: patch.exposure ?? current.settings.exposure,
      },
      sealed: current.sealed,
    });

    this.options.changed();
  }

  private status(name: string, status: McpServerStatus): void {
    this.statuses.set(name, status);
    this.options.changed();
  }

  private settings(
    input: McpServerInput,
    enabled: boolean,
    createdAt: string,
    saved: Readonly<Record<string, string>>,
  ): { settings: McpServerSettings; secrets: Record<string, string> } {
    const entries =
      input.transport.type === "stdio" ? input.transport.env : input.transport.headers;

    const keys = entries.map(({ name }) =>
      input.transport.type === "http" ? name.toLowerCase() : name,
    );

    if (new Set(keys).size !== keys.length)
      throw new McpServerError(
        input.transport.type === "http"
          ? "Each header can only be set once."
          : "Each environment variable can only be set once.",
      );

    const secrets = Object.fromEntries(
      entries.map(({ name, value }) => {
        const resolved = value ?? (Object.hasOwn(saved, name) ? saved[name] : undefined);

        if (resolved === undefined) throw new McpServerError(`Enter a value for ${name}.`);

        return [name, resolved];
      }),
    );

    const names = entries.map(({ name }) => name);

    return {
      settings: {
        name: input.name,
        description: input.description,
        transport:
          input.transport.type === "stdio"
            ? {
                type: "stdio",
                command: input.transport.command,
                args: input.transport.args,
                cwd: input.transport.cwd,
                env: names,
              }
            : { type: "http", url: input.transport.url, headers: names },
        enabled,
        exposure: input.exposure,
        createdAt,
      },
      secrets,
    };
  }

  private async sealed(
    settings: McpServerSettings,
    secrets: Readonly<Record<string, string>>,
  ): Promise<StoredMcpServer> {
    return {
      settings,
      sealed:
        Object.keys(secrets).length === 0
          ? null
          : await this.options.secrets.seal(JSON.stringify(secrets), secretContext(settings.name)),
    };
  }

  private async openSecrets(server: StoredMcpServer): Promise<Readonly<Record<string, string>>> {
    return server.sealed === null
      ? {}
      : decodeSecrets(
          await this.options.secrets.open(server.sealed, secretContext(server.settings.name)),
        );
  }

  private async entry(server: StoredMcpServer): Promise<McpServerEntry> {
    const { name, description, transport, exposure } = server.settings;
    const secrets = await this.openSecrets(server);

    return {
      name,
      source: "Chef",
      scope: "global",
      config:
        transport.type === "stdio"
          ? {
              type: "stdio",
              command: transport.command,
              args: [...transport.args],
              cwd: transport.cwd ?? undefined,
              env: { ...secrets },
              exposure,
              description: description || undefined,
            }
          : {
              type: "http",
              url: transport.url,
              headers: { ...secrets },
              exposure,
              description: description || undefined,
            },
    };
  }

  private async probe(server: StoredMcpServer): Promise<McpServerStatus> {
    const mcp = await loadPiMcp();
    const entry = await this.entry(server);
    const { settings } = server;
    const oauthUrl =
      settings.transport.type === "http" && usesOAuth(settings) ? settings.transport.url : null;

    const transport = chefMcpTransport(mcp, withoutGitEnvironment(process.env))(
      entry,
      this.options.dataDirectory,
      oauthUrl === null ? undefined : this.probeAuth(mcp, settings.name, oauthUrl),
    );

    return runPromise(
      Effect.acquireUseRelease(
        Effect.sync(() => new mcp.client.McpClient({ name: "chef", version: daemonVersion })),
        (client) =>
          attempt(() => client.connect(transport)).pipe(
            Effect.andThen(attempt(() => client.listTools())),
            Effect.map((tools): McpServerStatus => ({
              type: "connected",
              tools: tools.map((tool) => tool.name),
            })),
            Effect.catchIf(
              (cause) =>
                oauthUrl !== null &&
                (cause instanceof mcp.oauth.McpOAuthAuthorizationRequiredError ||
                  cause instanceof mcp.client.McpAuthRequiredError),
              () => Effect.succeed<McpServerStatus>({ type: "sign-in-required" }),
            ),
          ),
        (client) => attempt(() => client.close()).pipe(Effect.ignore),
      ),
    );
  }

  // SAFETY: like Pi's own provider, a check sends the stored access token and refreshes it once after a 401; it never starts a browser flow or registers a client, so it can only report that a sign-in is needed.
  private probeAuth(mcp: PiMcp, name: string, url: string): AuthProvider {
    const store = this.vault.store(name, url);

    return {
      token: async () => (await store.load())?.tokens?.access_token,
      onUnauthorized: async () => {
        const state = await store.load();

        if (!state?.tokens?.refresh_token) throw new mcp.oauth.McpOAuthAuthorizationRequiredError();

        const outcome = await store.withRefreshLock(() =>
          mcp.oauth.authorizeMcp(
            new mcp.oauth.McpOAuthProvider({
              serverUrl: url,
              redirectUrl: "http://127.0.0.1/callback",
              clientMetadata: { client_name: "Chef" },
              store,
              onRedirect: () => undefined,
            }),
            { serverUrl: url },
          ),
        );

        if (outcome === "REDIRECT") throw new mcp.oauth.McpOAuthAuthorizationRequiredError();
      },
    };
  }
}
