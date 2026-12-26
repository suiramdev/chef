import { execFile } from "node:child_process";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { networkInterfaces } from "node:os";
import type { Duplex } from "node:stream";
import { promisify } from "node:util";

import type { Database } from "@chef/database";
import type { RemoteListener } from "@chef/protocol";
import { Option, Schema } from "effect";

import { hasErrorCode } from "../shared/errors";
import { RemoteAccessError } from "./devices";
import {
  type InterfaceTable,
  listenerCandidates,
  wildcardHosts,
  urlHost,
  isLoopbackHost,
  isOverlayAddress,
  isOverlayCandidate,
  hostPresent,
  normalizeHttpUrl,
} from "./network";

const execute = promisify(execFile);

export type PortHolder = { readonly pid: number | null; readonly processName: string | null };

const decodeBoundAddress = Schema.decodeUnknownOption(Schema.Struct({ port: Schema.Int }));
const defaultPollMs = 5_000;

export async function findPortHolder(port: number): Promise<PortHolder> {
  const fromSs = await execute("ss", ["-ltnpH", `sport = :${port}`], { timeout: 2_000 }).then(
    ({ stdout }) => {
      const match = /users:\(\("([^"]+)",pid=(\d+)/.exec(stdout);

      return match ? { pid: Number(match[2]), processName: match[1] ?? null } : null;
    },
    () => null,
  );

  if (fromSs) return fromSs;

  return execute("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-Fpc"], {
    timeout: 2_000,
  }).then(
    ({ stdout }) => ({
      pid: Number(/^p(\d+)$/m.exec(stdout)?.[1] ?? Number.NaN) || null,
      processName: /^c(.+)$/m.exec(stdout)?.[1] ?? null,
    }),
    () => ({ pid: null, processName: null }),
  );
}

export type ListenerHandlers = {
  readonly request: (request: IncomingMessage, response: ServerResponse) => void;
  readonly upgrade: (request: IncomingMessage, socket: Duplex, head: Buffer) => void;
  readonly closeConnections: () => void;
  readonly changed: () => void;
  readonly reportError: (cause: unknown) => void;
};

export type ListenerOptions = {
  readonly staticToken: boolean;
  readonly interfaces?: () => InterfaceTable;
  readonly pollMs?: number;
  readonly findHolder?: (port: number) => Promise<PortHolder>;
};

type Desired = {
  readonly host: string;
  readonly port: number;
  readonly publicUrl: string | null;
  readonly source: "env" | "settings";
};

type Bound = { readonly server: Server; readonly port: number };

export class TcpListener {
  private desired: Desired | null = null;
  private bound: Bound | null = null;
  private unreachableSince: string | null = null;
  private saved: RemoteListener["saved"] = null;
  private watcher: ReturnType<typeof setInterval> | null = null;
  private transition: Promise<unknown> = Promise.resolve();
  private readonly interfaces: () => InterfaceTable;

  constructor(
    private readonly store: Pick<Database, "remoteListener" | "setRemoteListener">,
    private readonly handlers: ListenerHandlers,
    private readonly options: ListenerOptions,
  ) {
    this.interfaces = options.interfaces ?? networkInterfaces;
  }

  get listening(): boolean {
    return this.bound !== null;
  }

  status(): RemoteListener {
    const desired = this.desired;

    return {
      state: desired === null ? "off" : this.bound ? "listening" : "unreachable",
      unreachableSince: desired && !this.bound ? this.unreachableSince : null,
      host: desired?.host ?? null,
      port: this.bound?.port ?? desired?.port ?? null,
      publicUrl: desired?.publicUrl ?? null,
      url: this.url(),
      source: desired?.source ?? null,
      saved: this.saved,
      staticToken: this.options.staticToken,
      candidates: listenerCandidates(this.interfaces()),
    };
  }

  url(): string | null {
    const desired = this.desired;
    const bound = this.bound;

    if (!desired || !bound) return null;
    if (desired.publicUrl) return desired.publicUrl;

    const host = wildcardHosts.has(desired.host)
      ? (listenerCandidates(this.interfaces())[0]?.host ?? "127.0.0.1")
      : desired.host;

    return `http://${urlHost(host)}:${bound.port}`;
  }

  async boot(environmentAddress: { host: string; port: number } | null): Promise<void> {
    const saved = await this.store.remoteListener();
    this.saved = saved;

    if (environmentAddress) {
      this.desired = { ...environmentAddress, publicUrl: null, source: "env" };
      await this.serialized(() => this.bindDesired()).catch((cause: unknown) => {
        if (!hasErrorCode(cause, "EADDRNOTAVAIL")) throw cause;
        this.markUnreachable();
      });

      this.watch();

      return;
    }

    if (!saved?.enabled) return;

    this.desired = { ...saved, source: "settings" };

    if (this.onAnotherNetwork(this.desired)) {
      this.markUnreachable();
      this.watch();

      return;
    }

    await this.serialized(() => this.bindDesired()).catch((cause: unknown) => {
      this.handlers.reportError(cause);
      this.markUnreachable();
    });

    this.watch();
  }

  enable(host: string, port: number, publicUrl: string | null): Promise<void> {
    if (this.desired?.source === "env") return Promise.reject(this.envOverride());

    const address = host.trim();

    const present = hostPresent(address, this.interfaces());
    const returning = !present && this.saved?.host === address;

    if (
      !isLoopbackHost(address) &&
      !isOverlayAddress(address) &&
      !isOverlayCandidate(address, this.interfaces()) &&
      !returning
    )
      return Promise.reject(
        new RemoteAccessError(
          "Listen on 127.0.0.1, this computer's NetBird address or an overlay address in 100.64.0.0/10. Raw internet exposure isn't supported.",
          "address-not-allowed",
        ),
      );

    // SAFETY: reject missing overlay addresses before bind — some hosts (GHA) return EADDRINUSE instead of EADDRNOTAVAIL for an unassigned overlay IP, which would otherwise map to port-in-use.
    if (!isLoopbackHost(address) && !present)
      return Promise.reject(
        new RemoteAccessError(
          `${address} isn't an address of this computer right now. Check that the overlay network is up.`,
          "address-not-allowed",
        ),
      );

    const advertised = publicUrl ? normalizeHttpUrl(publicUrl, ["https:"]) : null;

    return this.serialized(async () => {
      const desired: Desired = { host: address, port, publicUrl: advertised, source: "settings" };
      const current = this.bound;
      const next =
        current && this.desired?.host === address && current.port === port
          ? current
          : await this.bind(desired).catch(async (cause: unknown) => {
              throw await this.bindFailure(desired, cause);
            });

      if (next !== current) this.unbind();
      this.desired = { ...desired, port: next.port };
      this.bound = next;
      this.unreachableSince = null;
      await this.persist({ host: address, port: next.port, publicUrl: advertised, enabled: true });
      this.watch();
    });
  }

  disable(): Promise<void> {
    if (this.desired?.source === "env") return Promise.reject(this.envOverride());

    return this.serialized(async () => {
      this.unbind();
      this.desired = null;
      this.stopWatching();

      if (this.saved) await this.persist({ ...this.saved, enabled: false });
    });
  }

  close(): Promise<void> {
    this.stopWatching();

    return this.serialized(async () => this.unbind());
  }

  check(): Promise<void> {
    return this.serialized(async () => {
      const desired = this.desired;

      if (!desired) return;

      const present =
        hostPresent(desired.host, this.interfaces()) && !this.onAnotherNetwork(desired);

      if (this.bound && !present) {
        this.unbind();
        this.markUnreachable();
        this.handlers.changed();

        return;
      }

      if (!this.bound && present) {
        const bound = await this.bind(desired).catch(() => null);

        if (bound) {
          this.bound = bound;
          this.unreachableSince = null;
          this.handlers.changed();
        }
      }
    });
  }

  private onAnotherNetwork({ host, source }: Desired): boolean {
    return (
      source === "settings" &&
      !isLoopbackHost(host) &&
      !isOverlayAddress(host) &&
      !isOverlayCandidate(host, this.interfaces())
    );
  }

  private envOverride(): RemoteAccessError {
    return new RemoteAccessError(
      "CHEF_DAEMON_TCP sets the listener for this daemon. Unset it to manage remote access from Settings.",
      "env-override",
    );
  }

  private async bindFailure(desired: Desired, cause: unknown): Promise<RemoteAccessError> {
    if (hasErrorCode(cause, "EADDRINUSE")) {
      const holder = await (this.options.findHolder ?? findPortHolder)(desired.port).catch(() => ({
        pid: null,
        processName: null,
      }));

      return new RemoteAccessError(
        `Port ${desired.port} is already used${holder.processName ? ` by ${holder.processName}` : ""}. Pick another port.`,
        "port-in-use",
        { kind: "port-in-use", host: desired.host, port: desired.port, ...holder },
      );
    }

    if (hasErrorCode(cause, "EADDRNOTAVAIL"))
      return new RemoteAccessError(
        `${desired.host} isn't an address of this computer right now. Check that the overlay network is up.`,
        "address-not-allowed",
      );

    return new RemoteAccessError(
      `Couldn't listen on ${urlHost(desired.host)}:${desired.port}.`,
      "listener-disabled",
    );
  }

  private markUnreachable(): void {
    this.unreachableSince ??= new Date().toISOString();
  }

  private watch(): void {
    if (this.watcher) return;

    this.watcher = setInterval(
      () => void this.check().catch(this.handlers.reportError),
      this.options.pollMs ?? defaultPollMs,
    );

    this.watcher.unref();
  }

  private stopWatching(): void {
    if (this.watcher) clearInterval(this.watcher);

    this.watcher = null;
  }

  private async persist(listener: NonNullable<RemoteListener["saved"]>): Promise<void> {
    await this.store.setRemoteListener(listener);
    this.saved = listener;
  }

  private serialized<A>(operation: () => Promise<A>): Promise<A> {
    const next = this.transition.then(operation, operation);
    this.transition = next.catch(() => undefined);

    return next;
  }

  private async bindDesired(): Promise<void> {
    if (this.desired) this.bound = await this.bind(this.desired);
  }

  private async bind(desired: Desired): Promise<Bound> {
    const server = createServer(this.handlers.request);
    server.on("upgrade", this.handlers.upgrade);
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    server.once("error", reject);
    server.listen(desired.port, desired.host, () => {
      server.off("error", reject);
      resolve();
    });

    await promise;
    server.on("error", this.handlers.reportError);

    return {
      server,
      port: Option.match(decodeBoundAddress(server.address()), {
        onNone: () => desired.port,
        onSome: (address) => address.port,
      }),
    };
  }

  private unbind(): void {
    const bound = this.bound;

    if (!bound) return;

    this.bound = null;
    this.handlers.closeConnections();
    bound.server.close();
    bound.server.closeAllConnections();
  }
}
