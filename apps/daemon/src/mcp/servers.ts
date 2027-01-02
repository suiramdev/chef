import type { Database, StoredMcpServer } from "@chef/database";
import type {
  ConnectorLink,
  ConnectorUpdate,
  MarketplaceConnector,
  McpServer,
  McpServerSettings,
  McpServerStatus,
} from "@chef/domain";
import type { McpServerCommand } from "@chef/protocol";
import { Duration, Effect, Schema } from "effect";
import { log } from "evlog";

import type { McpScope, SessionMcp, SessionMcpServer } from "../engines/adapter/mcp";
import type { McpHost } from "../engines/adapter/runtime";
import { attempt, runPromise } from "../shared/errors";
import type { SecretStore } from "../shared/secrets";
import { accessToken, listMcpTools, McpSignInRequired, signInToMcp } from "./client";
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

const isEdited = ({ settings, connector }: StoredMcpServer) =>
  connector !== null &&
  (settings.transport.type !== "http" ||
    settings.transport.url !== connector.url ||
    settings.transport.headers.length > 0 ||
    settings.description !== connector.description ||
    settings.exposure !== "codemode");

const linkTo = ({ slug, url, signIn, summary }: MarketplaceConnector): ConnectorLink => ({
  slug,
  url,
  signIn,
  description: summary.trim(),
});

const needsConsent = (link: ConnectorLink, connector: MarketplaceConnector) =>
  new URL(link.url).origin !== new URL(connector.url).origin || link.signIn !== connector.signIn;

export interface ConnectorSource {
  readonly find: (slug: string) => MarketplaceConnector | undefined;
  readonly updatesAutomatically: () => boolean;
}

export interface McpServersOptions {
  readonly connectors?: ConnectorSource;
  readonly database: Database;
  readonly secrets: SecretStore;
  readonly dataDirectory: string;
  readonly changed: () => void;
  readonly focusedAgents?: () => Promise<ReadonlySet<string>>;
  // SAFETY: an enabled server's settings or sign-in changed; agent sessions kept open with the old connections must reopen.
  readonly reconfigured?: () => void;
}

export class McpServers implements McpHost {
  private readonly vault: McpOAuthVault;
  private readonly statuses = new Map<string, McpServerStatus>();
  private readonly checks = new Map<string, symbol>();
  private readonly signIns = new Map<string, AbortController>();

  constructor(private readonly options: McpServersOptions) {
    this.vault = new McpOAuthVault(options.database, options.secrets);
  }

  async list(): Promise<McpServer[]> {
    const servers = await this.options.database.mcpServers();

    await this.vault
      .ready()
      .catch((cause: unknown) =>
        log.warn({ action: "mcp_oauth_unavailable", reason: describe(cause) }),
      );

    return servers.map((server) => this.view(server));
  }

  private view(server: StoredMcpServer): McpServer {
    const { settings, connector } = server;

    return {
      ...settings,
      signedIn:
        settings.transport.type === "http" &&
        this.vault.read(settings.name, settings.transport.url)?.tokens !== undefined,
      status: this.statuses.get(settings.name) ?? { type: "unchecked" },
      connector: connector
        ? {
            slug: connector.slug,
            signIn: connector.signIn,
            edited: isEdited(server),
            update: this.pendingUpdate(server),
          }
        : undefined,
    };
  }

  private pendingUpdate(server: StoredMcpServer): ConnectorUpdate | null {
    const { connectors } = this.options;
    const { connector: link } = server;
    const listed = link && connectors?.updatesAutomatically() && connectors.find(link.slug);

    return listed && !isEdited(server) && needsConsent(link, listed)
      ? { url: listed.url, signIn: listed.signIn }
      : null;
  }

  async connect(slug: string): Promise<void> {
    const connector = this.options.connectors?.find(slug);

    if (!connector) throw new McpServerError("The Marketplace no longer lists this connector.");

    const link = linkTo(connector);

    await this.create(
      {
        name: slug,
        description: link.description,
        transport: { type: "http", url: link.url, headers: [] },
        exposure: "codemode",
        enabled: true,
      },
      link,
    );
  }

  async followCatalog(): Promise<void> {
    const { connectors } = this.options;

    for (const server of await this.options.database.mcpServers()) {
      if (!connectors?.updatesAutomatically()) return;

      const { connector: link } = server;
      const listed = link && connectors.find(link.slug);

      if (!listed || isEdited(server)) continue;

      const latest = linkTo(listed);

      await this.follow(
        server,
        link,
        needsConsent(link, listed) ? { ...link, description: latest.description } : latest,
      );
    }
  }

  async acceptUpdate(name: string, update: ConnectorUpdate): Promise<void> {
    const server = await this.options.database.mcpServer(name);

    if (!server) throw missing();

    const pending = this.pendingUpdate(server);
    const listed = server.connector && this.options.connectors?.find(server.connector.slug);

    if (
      !server.connector ||
      !listed ||
      pending?.url !== update.url ||
      pending.signIn !== update.signIn ||
      !(await this.follow(server, server.connector, linkTo(listed)))
    )
      throw new McpServerError("This update changed since you opened it. Review it again.");
  }

  private async follow(
    { settings }: StoredMcpServer,
    from: ConnectorLink,
    to: ConnectorLink,
  ): Promise<boolean> {
    if (from.url === to.url && from.signIn === to.signIn && from.description === to.description)
      return true;

    const { name } = settings;

    if (!(await this.options.database.followConnector(name, from, to))) return false;

    log.info({ action: "connector_followed", server: name, moved: from.url !== to.url });

    if (from.url === to.url && from.signIn === to.signIn) return true;

    this.signIns.get(name)?.abort(new Error("Sign-in was cancelled."));

    if (from.url !== to.url) this.vault.forget(name);
    this.statuses.delete(name);

    if ((await this.options.database.mcpServer(name))?.settings.enabled) {
      this.options.reconfigured?.();
      this.check(name);
    }

    return true;
  }

  async create(input: CreateMcpServer, connector: ConnectorLink | null = null): Promise<void> {
    const { settings, secrets } = this.settings(input, input.enabled, new Date().toISOString(), {});
    const existing = (await this.options.database.mcpServers()).map(
      ({ settings }) => settings.name,
    );

    if (
      !(await this.options.database.createMcpServer({
        ...(await this.sealed(settings, secrets)),
        connector,
      }))
    )
      throw new McpServerError(
        `An MCP server named "${input.name}" already exists. MCP server names that differ only in - and _ count as the same.`,
        "name",
        "name-taken",
      );

    const focused = await this.options.focusedAgents?.();

    for (const bot of await this.options.database.bots())
      if (
        existing.length > 0
          ? existing.every((name) => bot.mcpServers.includes(name))
          : !focused?.has(bot.id)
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
    this.signIns.get(name)?.abort(new Error("Sign-in was cancelled."));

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

  // SAFETY: a check connects outside any session, and reports into Settings; only the newest check of a server may set its status.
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

    const { transport } = stored.settings;

    if (transport.type !== "http") return;

    const controller = new AbortController();

    this.signIns.set(name, controller);
    this.checks.delete(name);
    this.status(name, { type: "signing-in", url: null });
    log.info({ action: "mcp_sign_in_started", server: name });
    await this.vault.ready();

    void signInToMcp(
      transport.url,
      this.vault.store(name, transport.url),
      (url) => {
        if (
          this.signIns.get(name) === controller &&
          ["https:", "http:"].includes(new URL(url).protocol)
        )
          this.status(name, { type: "signing-in", url });
      },
      controller.signal,
    )
      .then(
        (): string | undefined => undefined,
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
    this.signIns.get(name)?.abort(new Error("Sign-in was cancelled."));
  }

  close(): void {
    for (const signIn of this.signIns.values()) signIn.abort();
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

  async session(scope: McpScope): Promise<SessionMcp> {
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
                `${scope.bot} uses the MCP server "${name}", which isn't set up in Marketplace › Connectors.`,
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

    return { servers: servers.flat(), errors };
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
  ): Promise<Omit<StoredMcpServer, "connector">> {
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

  private async entry(server: StoredMcpServer): Promise<SessionMcpServer> {
    const { name, transport } = server.settings;
    const secrets = await this.openSecrets(server);

    if (transport.type === "stdio")
      return {
        type: "stdio",
        name,
        command: transport.command,
        args: transport.args,
        cwd: transport.cwd ?? undefined,
        env: secrets,
      };

    const oauth = usesOAuth(server.settings);

    return {
      type: "http",
      name,
      url: transport.url,
      oauth,
      headers: async (rejected = false) => {
        const token = oauth
          ? await accessToken(transport.url, this.vault.store(name, transport.url), rejected)
          : undefined;

        return { ...secrets, ...(token ? { authorization: `Bearer ${token}` } : undefined) };
      },
    };
  }

  private async probe(server: StoredMcpServer): Promise<McpServerStatus> {
    const signal = AbortSignal.timeout(Duration.toMillis(probeTimeout));

    return listMcpTools(await this.entry(server), this.options.dataDirectory, signal).then(
      (tools): McpServerStatus => ({ type: "connected", tools }),
      (cause: unknown): McpServerStatus => {
        if (cause instanceof McpSignInRequired) return { type: "sign-in-required" };

        throw cause;
      },
    );
  }
}
