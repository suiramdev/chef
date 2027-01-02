import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { hostname, release } from "node:os";
import path from "node:path";

import {
  EnvironmentConnection,
  RequestFailed,
  type TransportState,
} from "@chef/client-runtime/connection";
import {
  normalizeEnvironmentUrl,
  parsePairLink,
  trustedOverlays,
} from "@chef/client-runtime/links";
import {
  openPairing,
  PairingFailed,
  type PairingSession,
  pairingTarget,
} from "@chef/client-runtime/pairing";
import {
  protocolVersion,
  type Command,
  type CommandScope,
  type DevicePlatform,
  type Push,
  type Reply,
} from "@chef/protocol";
import { Match, Option, Result, Schema } from "effect";

import { daemonOutdated } from "./hello";
import { requestTimeout } from "./request-timeout";

export const localServerId = "local";

export type ServerStatus =
  | "connected"
  | "connecting"
  | "offline"
  | "incompatible"
  | "refused"
  | "off";

export type ServerInfo = {
  readonly id: string;
  readonly name: string;
  readonly address: string | null;
  readonly enabled: boolean;
  readonly status: ServerStatus;
  readonly detail: string | null;
  readonly daemonVersion: string | null;
  readonly protocolVersion: number | null;
  readonly outdated: boolean;
  readonly admin: boolean;
};

export type AddServerInput = {
  readonly address: string;
  readonly code: string;
  readonly name: string;
  readonly netbirdHost?: string;
};

export type PreviewServerInput = Omit<AddServerInput, "name">;

export type ServerField = "code" | "address";

export type ServerPreview =
  | {
      readonly type: "found";
      readonly url: string;
      readonly name: string;
      readonly machineName: string;
      readonly platform: string;
      readonly scopes: ReadonlyArray<CommandScope>;
      readonly known: boolean;
    }
  | { readonly type: "refused"; readonly field: ServerField; readonly message: string };

export type TokenVault = {
  readonly available: () => boolean;
  readonly seal: (token: string) => string;
  readonly open: (sealed: string) => string;
};

const ServerName = Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(64));

const StoredServer = Schema.Struct({
  id: Schema.String.check(Schema.isPattern(/^[0-9a-f]{8}$/)),
  name: ServerName,
  url: Schema.String,
  enabled: Schema.Boolean,
  sealedToken: Schema.String,
});

type StoredServer = typeof StoredServer.Type;

const StoredServers = Schema.Struct({
  version: Schema.Literal(1),
  servers: Schema.Array(StoredServer),
});

const decodeStoredServers = Schema.decodeUnknownSync(StoredServers);

export const AddServerRequest = Schema.Struct({
  address: Schema.String,
  code: Schema.String,
  name: Schema.String,
  netbirdHost: Schema.optional(Schema.String),
});

export const PreviewServerRequest = Schema.Struct({
  address: Schema.String,
  code: Schema.String,
  netbirdHost: Schema.optional(Schema.String),
});

export const decodePreviewServer = Schema.decodeUnknownSync(PreviewServerRequest);
export const decodeAddServer = Schema.decodeUnknownSync(AddServerRequest);
export const decodeServerId = Schema.decodeUnknownSync(Schema.String);
export const decodeEnabled = Schema.decodeUnknownSync(Schema.Boolean);
const decodeServerName = Schema.decodeUnknownOption(ServerName);

export class ServerRequestFailed extends Error {
  constructor(
    message: string,
    readonly field: ServerField | null = null,
  ) {
    super(message);
  }
}

type Entry = {
  stored: StoredServer;
  connection: EnvironmentConnection | null;
  state: TransportState;
  detail: string | null;
  revision: number;
};

const platformNames: Partial<Record<NodeJS.Platform, DevicePlatform["os"]>> = {
  darwin: "macos",
  win32: "windows",
  linux: "linux",
};

function platform(): DevicePlatform {
  return { os: platformNames[process.platform] ?? "other", osVersion: release().slice(0, 64) };
}

function serverName(machineName: string, url: string): string {
  return machineName.trim().slice(0, 64) || new URL(url).hostname.slice(0, 64) || "Server";
}

const statuses: Record<TransportState, ServerStatus> = {
  connected: "connected",
  incompatible: "incompatible",
  unauthorized: "refused",
  revoked: "refused",
  offline: "offline",
  idle: "connecting",
  connecting: "connecting",
};

function statusOf(entry: Entry): ServerStatus {
  return entry.stored.enabled ? statuses[entry.state] : "off";
}

export class Servers {
  private readonly entries = new Map<string, Entry>();
  private saving: Promise<void> = Promise.resolve();

  constructor(
    private readonly options: {
      readonly file: string;
      readonly appVersion: string;
      readonly vault: TokenVault;
      readonly changed: () => void;
      readonly pushed: (serverId: string, push: Push) => void;
    },
  ) {}

  async load(): Promise<void> {
    const text = await readFile(this.options.file, "utf8").catch((cause: NodeJS.ErrnoException) => {
      if (cause.code === "ENOENT") return undefined;
      throw cause;
    });

    if (text === undefined) return;

    for (const stored of decodeStoredServers(JSON.parse(text)).servers) {
      const entry: Entry = { stored, connection: null, state: "idle", detail: null, revision: 0 };

      this.entries.set(stored.id, entry);

      if (stored.enabled) this.connect(entry);
    }

    this.options.changed();
  }

  list(): ReadonlyArray<ServerInfo> {
    return [...this.entries.values()].map((entry) => {
      const hello = entry.connection?.hello ?? null;

      return {
        id: entry.stored.id,
        name: entry.stored.name,
        address: entry.stored.url,
        enabled: entry.stored.enabled,
        status: statusOf(entry),
        detail: entry.stored.enabled ? entry.detail : null,
        daemonVersion: hello?.daemonVersion ?? null,
        protocolVersion: hello?.protocolVersion ?? null,
        outdated: hello !== null && daemonOutdated(hello.daemonVersion, this.options.appVersion),
        admin: hello?.scopes.includes("admin") ?? false,
      };
    });
  }

  preview(input: PreviewServerInput): Promise<ServerPreview> {
    return this.open(input).then(
      (session): ServerPreview => {
        session.close();
        const { machine, scopes } = session.preview;
        const known = this.known(session.url);

        return {
          type: "found",
          url: session.url,
          name: known?.stored.name ?? serverName(machine.name, session.url),
          machineName: machine.name,
          platform: machine.platform,
          scopes,
          known: known !== undefined,
        };
      },
      (cause: unknown): ServerPreview => {
        if (cause instanceof ServerRequestFailed && cause.field)
          return { type: "refused", field: cause.field, message: cause.message };

        throw cause;
      },
    );
  }

  async add(input: AddServerInput): Promise<ServerInfo> {
    const chosen = input.name.trim();

    if (chosen !== "" && Option.isNone(decodeServerName(chosen)))
      throw new ServerRequestFailed("Use a name of 64 characters or fewer.");

    const session = await this.open(input);

    const paired = await session
      .pair({
        deviceName: `Chef on ${hostname()}`.slice(0, 64),
        scopes: session.preview.scopes,
        platform: platform(),
      })
      .catch((cause: Error) => {
        throw pairingFailure(cause);
      });

    const existing = this.known(session.url);
    const stored: StoredServer = {
      id: existing?.stored.id ?? this.mintId(),
      name:
        chosen === ""
          ? (existing?.stored.name ?? serverName(paired.machine.name, session.url))
          : chosen,
      url: session.url,
      enabled: true,
      sealedToken: this.options.vault.seal(paired.route.token),
    };

    if (existing) this.disconnect(existing);
    const entry: Entry = { stored, connection: null, state: "idle", detail: null, revision: 0 };

    this.entries.set(stored.id, entry);
    await this.save();
    this.connect(entry);
    this.options.changed();

    return this.info(stored.id);
  }

  async rename(id: string, name: string): Promise<void> {
    const entry = this.entry(id);
    const decoded = Option.getOrUndefined(decodeServerName(name.trim()));

    if (decoded === undefined)
      throw new ServerRequestFailed("Give the server a name of 64 characters or fewer.");

    entry.stored = { ...entry.stored, name: decoded };
    await this.save();
    this.options.changed();
  }

  async remove(id: string): Promise<void> {
    const entry = this.entry(id);

    this.disconnect(entry);
    this.entries.delete(id);
    await this.save();
    this.options.changed();
  }

  async setEnabled(id: string, enabled: boolean): Promise<void> {
    const entry = this.entry(id);

    if (entry.stored.enabled === enabled) return;
    entry.stored = { ...entry.stored, enabled };
    await this.save();

    if (enabled) this.connect(entry);
    else this.disconnect(entry);

    this.options.changed();
  }

  retry(id: string): void {
    const entry = this.entry(id);

    if (!entry.stored.enabled) return;

    if (entry.state === "offline") entry.connection?.retryNow();
    else if (entry.state !== "connected" && entry.state !== "connecting") {
      this.disconnect(entry);
      this.connect(entry);
    }
  }

  async request(id: string, command: Command): Promise<Reply> {
    const entry = this.entries.get(id);

    if (!entry) throw new ServerRequestFailed("This server was removed from Chef.");
    const connection = entry.connection;

    if (!connection || entry.state !== "connected")
      throw new ServerRequestFailed(`${entry.stored.name} is offline.`);

    if (command.type === "plugin-file")
      throw new ServerRequestFailed("Chef never loads a plug-in's code from a server.");

    if (
      (command.type === "plugins" || command.type === "call-plugin") &&
      connection.hello?.capabilities["plugin-calls"] !== true
    )
      throw new ServerRequestFailed(
        `${entry.stored.name} runs a version of Chef without plug-ins. Update it.`,
      );

    if (
      command.type === "search-messages" &&
      connection.hello?.capabilities["message-search"] !== true
    )
      throw new ServerRequestFailed(
        `${entry.stored.name} runs a version of Chef without message search. Update it.`,
      );

    const reply = await connection
      .request(command, requestTimeout(command))
      .catch((cause: Error) => {
        throw new ServerRequestFailed(
          cause instanceof RequestFailed && cause.message.endsWith("timed out.")
            ? `${entry.stored.name} isn't responding.`
            : `${entry.stored.name} is offline.`,
        );
      });

    if (
      reply.type === "snapshot" ||
      reply.type === "project-created" ||
      reply.type === "mission-started" ||
      reply.type === "draft-created"
    )
      this.forwardSnapshot(entry, { type: "snapshot-changed", snapshot: reply.snapshot });

    return reply;
  }

  stopAll(): void {
    for (const entry of this.entries.values()) this.disconnect(entry);
  }

  private known(url: string): Entry | undefined {
    return [...this.entries.values()].find((entry) => entry.stored.url === url);
  }

  private async open(input: PreviewServerInput): Promise<PairingSession & { url: string }> {
    const link = parsePairLink(input.code);
    const url = link?.url ?? normalizeEnvironmentUrl(input.address);

    if (link?.kind === "token")
      throw new ServerRequestFailed(
        "This link carries a token, not a pairing code. Run chef-daemon pair on the server for a new code.",
        "code",
      );

    if (!url)
      throw new ServerRequestFailed(
        "Enter the server's address, like https://chef.example.com.",
        "address",
      );

    const target = link ?? pairingTarget(url, input.code);

    if (!target)
      throw new ServerRequestFailed(
        "Enter the 8-character code from chef-daemon pair, like 7KQM-4XPD, or paste its link.",
        "code",
      );

    if (!this.options.vault.available())
      throw new ServerRequestFailed(
        "Chef can't store a server's token on this computer: the system keychain isn't available.",
      );

    const session = await openPairing(target, {
      client: { kind: "desktop", version: this.options.appVersion },
      overlayDomains: trustedOverlays({ url: target.url, netbirdHost: input.netbirdHost }, []),
    }).catch((cause: Error) => {
      throw pairingFailure(cause);
    });

    return { ...session, url: target.url };
  }

  private info(id: string): ServerInfo {
    const found = this.list().find((server) => server.id === id);

    if (!found) throw new ServerRequestFailed("This server was removed from Chef.");

    return found;
  }

  private entry(id: string): Entry {
    const entry = this.entries.get(id);

    if (!entry) throw new ServerRequestFailed("This server was removed from Chef.");

    return entry;
  }

  private mintId(): string {
    for (;;) {
      const id = randomBytes(4).toString("hex");

      if (!this.entries.has(id)) return id;
    }
  }

  private connect(entry: Entry): void {
    const opened = Result.try(() => this.options.vault.open(entry.stored.sealedToken));

    if (Result.isFailure(opened)) {
      entry.state = "unauthorized";
      entry.detail = "Chef couldn't read this server's token from the keychain.";

      this.options.changed();

      return;
    }

    const connection = new EnvironmentConnection({
      route: { url: entry.stored.url, token: opened.success },
      client: { kind: "desktop", version: this.options.appVersion },
      accepts: ["plugin-event", "plugins-changed"],
      maxBackoffMs: 30_000,
      onState: (state, detail) => {
        if (entry.connection !== connection) return;
        entry.state = state;
        entry.detail = describe(state, detail, connection);

        if (state === "connected") entry.revision = 0;

        this.options.changed();
      },
      onPush: (push) => {
        if (entry.connection !== connection) return;

        if (push.type === "snapshot-changed") this.forwardSnapshot(entry, push);
        else this.options.pushed(entry.stored.id, push);
      },
    });

    entry.connection = connection;
    entry.state = "connecting";
    entry.detail = null;
    connection.start();
  }

  private disconnect(entry: Entry): void {
    const connection = entry.connection;

    entry.connection = null;
    entry.state = "idle";
    entry.detail = null;
    connection?.stop();
  }

  private forwardSnapshot(entry: Entry, push: Extract<Push, { type: "snapshot-changed" }>): void {
    if (push.snapshot.revision <= entry.revision) return;
    entry.revision = push.snapshot.revision;
    this.options.pushed(entry.stored.id, push);
  }

  private save(): Promise<void> {
    const content = JSON.stringify(
      { version: 1, servers: [...this.entries.values()].map((entry) => entry.stored) },
      null,
      2,
    );

    const file = this.options.file;
    const saving = this.saving.then(async () => {
      await mkdir(path.dirname(file), { recursive: true });
      const temporary = `${file}.${process.pid}.tmp`;

      await writeFile(temporary, content, { mode: 0o600 });
      await rename(temporary, file);
    });

    this.saving = saving.catch(() => undefined);

    return saving;
  }
}

function describe(
  state: TransportState,
  detail: string | null,
  connection: EnvironmentConnection,
): string | null {
  return Match.value(state).pipe(
    Match.when(
      "incompatible",
      () =>
        `This server speaks protocol ${connection.hello?.protocolVersion ?? "?"} (Chef daemon ${connection.hello?.daemonVersion ?? "unknown"}); this app speaks protocol ${protocolVersion}. Update Chef on one side.`,
    ),
    Match.when("unauthorized", () => "The server refused this computer's token."),
    Match.when("revoked", () => "The server removed this computer from its devices."),
    Match.when("offline", () =>
      detail === null || detail === "Connection lost"
        ? "Chef can't reach this server."
        : `Chef can't reach this server: ${detail}`,
    ),
    Match.orElse(() => null),
  );
}

const pairingMessages: Partial<Record<PairingFailed["code"], string>> = {
  unreachable:
    "Chef can't reach this address. Check it, and that the server listens on the network.",
  unauthorized:
    "The server doesn't know this code. Run chef-daemon pair on the server for a new one.",
  "pairing-unknown":
    "The server doesn't know this code. Run chef-daemon pair on the server for a new one.",
  incompatible: "This server speaks another protocol version. Update Chef on one side.",
  "insecure-route":
    "Use https for this address. Plain http only works on this computer or a private network like Tailscale.",
};

const addressFailures: ReadonlyArray<PairingFailed["code"]> = [
  "unreachable",
  "insecure-route",
  "incompatible",
];

function pairingFailure(cause: Error): ServerRequestFailed {
  if (!(cause instanceof PairingFailed)) return new ServerRequestFailed(cause.message);

  return new ServerRequestFailed(
    pairingMessages[cause.code] ?? cause.message,
    addressFailures.includes(cause.code) ? "address" : "code",
  );
}
