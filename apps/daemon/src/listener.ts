import { execFile } from "node:child_process";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { networkInterfaces, type NetworkInterfaceInfo } from "node:os";
import type { Duplex } from "node:stream";
import { promisify } from "node:util";

import type { Database } from "@chef/database";
import {
  isPrivateOverlayHost,
  type ListenerCandidate,
  type PairingNetwork,
  type RemoteListener,
} from "@chef/protocol";
import { Option, Schema } from "effect";

import { RemoteAccessError } from "./devices";
import { hasErrorCode } from "./errors";

const execute = promisify(execFile);

export type InterfaceTable = NodeJS.Dict<
  ReadonlyArray<Pick<NetworkInterfaceInfo, "address" | "family">>
>;

export type PortHolder = { readonly pid: number | null; readonly processName: string | null };

const overlayIpv4 = /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$/;
const loopbackIpv4 = /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;
const decodeBoundAddress = Schema.decodeUnknownOption(Schema.Struct({ port: Schema.Int }));
const wildcardHosts: ReadonlySet<string> = new Set(["0.0.0.0", "::", ""]);
const defaultPollMs = 5_000;

export function isOverlayAddress(host: string): boolean {
  return overlayIpv4.test(host);
}

export function isLoopbackHost(host: string): boolean {
  return host === "localhost" || host === "::1" || loopbackIpv4.test(host);
}

const networkNames = { tailscale: "Tailscale", netbird: "NetBird" } as const;
const overlayKinds = { tailscale: "overlay-tailscale", netbird: "overlay-netbird" } as const;

function overlayNetwork(interfaceName: string): ListenerCandidate["network"] {
  if (/tailscale|^utun/i.test(interfaceName)) return "tailscale";
  if (/netbird|^wt\d/i.test(interfaceName)) return "netbird";

  return null;
}

export function listenerCandidates(
  interfaces: InterfaceTable = networkInterfaces(),
): ReadonlyArray<ListenerCandidate> {
  const overlays = Object.entries(interfaces).flatMap(([name, addresses]) =>
    (addresses ?? []).flatMap((entry): ReadonlyArray<ListenerCandidate> => {
      if (entry.family !== "IPv4" || !isOverlayAddress(entry.address)) return [];

      const network = overlayNetwork(name);
      const product = network ? networkNames[network] : "overlay";

      return [
        {
          host: entry.address,
          kind: "overlay",
          network,
          interfaceName: name,
          label: `${name} (${entry.address}, ${product})`,
        },
      ];
    }),
  );

  return [
    ...overlays,
    {
      host: "127.0.0.1",
      kind: "loopback",
      network: null,
      interfaceName: null,
      label: "This computer only (127.0.0.1), behind an https proxy such as tailscale serve",
    },
  ];
}

function hostPresent(host: string, interfaces: InterfaceTable): boolean {
  return (
    host === "localhost" ||
    wildcardHosts.has(host) ||
    Object.values(interfaces).some((addresses) =>
      (addresses ?? []).some((entry) => entry.address === host),
    )
  );
}

export function normalizeHttpUrl(value: string, protocols: ReadonlyArray<string>): string {
  const url = URL.parse(value.trim());

  if (!url || !protocols.includes(url.protocol) || url.hostname === "")
    throw new RemoteAccessError(
      `Use an ${protocols.map((protocol) => protocol.slice(0, -1)).join(" or ")} address.`,
      "invalid-url",
    );

  return `${url.protocol}//${url.host}`;
}

export function assertSafeAdvertisedUrl(url: string, overlayDomains: readonly string[]): void {
  const parsed = new URL(url);

  if (parsed.protocol === "http:" && !isPrivateOverlayHost(parsed.hostname, overlayDomains))
    throw new RemoteAccessError(
      "A phone would send its token in clear to this address. Use https, loopback or an overlay address.",
      "unsafe-address",
    );
}

export function pairingNetwork(
  url: string,
  interfaces: InterfaceTable = networkInterfaces(),
): PairingNetwork {
  const { protocol, hostname } = new URL(url);
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();

  if (host.endsWith(".ts.net")) return "overlay-tailscale";
  if (host.endsWith(".netbird.cloud")) return "overlay-netbird";

  if (isOverlayAddress(host)) {
    const network = listenerCandidates(interfaces).find((item) => item.host === host)?.network;

    return network ? overlayKinds[network] : "overlay";
  }

  if (isLoopbackHost(host)) return "localhost";
  if (protocol === "https:") return "loopback-proxy";

  return "other";
}

function urlHost(host: string): string {
  return host.includes(":") ? `[${host}]` : host;
}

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
    await this.serialized(() => this.bindDesired()).catch((cause: unknown) => {
      this.handlers.reportError(cause);
      this.markUnreachable();
    });

    this.watch();
  }

  enable(host: string, port: number, publicUrl: string | null): Promise<void> {
    if (this.desired?.source === "env") return Promise.reject(this.envOverride());

    const address = host.trim();

    if (!isLoopbackHost(address) && !isOverlayAddress(address))
      return Promise.reject(
        new RemoteAccessError(
          "Listen on 127.0.0.1 or an overlay address in 100.64.0.0/10. Raw internet exposure isn't supported.",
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

      const present = hostPresent(desired.host, this.interfaces());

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
