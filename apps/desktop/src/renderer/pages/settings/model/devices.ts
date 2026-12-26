import {
  type CommandScope,
  type Device,
  type DevicePlatform,
  type ErrorCode,
  type ErrorDetails,
  isPrivateOverlayHost,
  type ListenerCandidate,
  type PairingChange,
  type PairingOffer,
  type RemoteListener,
} from "@chef/protocol";

export type {
  Device,
  ListenerSettings,
  PairingChange,
  PairingOffer,
  RemoteListener,
} from "@chef/protocol";

export type DeviceOs = DevicePlatform["os"];

export type OverlayNetwork = NonNullable<ListenerCandidate["network"]>;

export type PairingStarted = {
  readonly offer: PairingOffer;
  readonly shortCode: string;
  readonly link: string;
};

export type RemoteAccess = {
  readonly supported: boolean;
  readonly listener: RemoteListener;
  readonly offers: ReadonlyArray<PairingOffer>;
  readonly devices: ReadonlyArray<Device>;
};

export type RemoteAccessEvent =
  | { readonly type: "remote-access"; readonly access: RemoteAccess }
  | { readonly type: "listener-changed"; readonly listener: RemoteListener }
  | { readonly type: "devices-changed"; readonly devices: ReadonlyArray<Device> }
  | { readonly type: "pairing-changed"; readonly change: PairingChange }
  | { readonly type: "failed"; readonly message: string };

export type PortInUse = ErrorDetails;

export type RemoteAccessErrorCode = ErrorCode | "unsupported";

export class RemoteAccessError extends Error {
  constructor(
    message: string,
    readonly code?: RemoteAccessErrorCode,
    readonly details?: PortInUse,
  ) {
    super(message);
  }
}

export const defaultPort = 8787;

export const unsupportedMessage =
  "This version of the local service can't pair devices yet. Update Chef on this computer.";

const networkNames: Record<OverlayNetwork, string> = { netbird: "NetBird", tailscale: "Tailscale" };

export function networkName(network: OverlayNetwork | null | undefined): string {
  return network ? networkNames[network] : "the overlay network";
}

export function address(host: string, port: number): string {
  return `${host.includes(":") ? `[${host}]` : host}:${port}`;
}

const clock = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function startOfDay(time: number): number {
  const date = new Date(time);

  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function formatClock(timestamp: string): string {
  return clock.format(Date.parse(timestamp));
}

export function formatMoment(timestamp: string, now: number): string {
  const time = Date.parse(timestamp);
  const days = Math.round((startOfDay(now) - startOfDay(time)) / 86_400_000);

  if (days === 0) return `today at ${clock.format(time)}`;
  if (days === 1) return `yesterday at ${clock.format(time)}`;

  const date = new Date(time);
  const day = `${date.getDate()} ${months[date.getMonth()]}`;

  return date.getFullYear() === new Date(now).getFullYear() ? day : `${day} ${date.getFullYear()}`;
}

export type ScopeOption = {
  readonly scope: CommandScope;
  readonly label: string;
  readonly description: string;
  readonly sensitive: boolean;
  readonly locked: boolean;
};

export const sensitiveScopes: ReadonlyArray<CommandScope> = ["git", "terminal", "admin"];

export const defaultScopes: ReadonlyArray<CommandScope> = ["read", "operate"];

const scopeOrder: ReadonlyArray<CommandScope> = ["read", "operate", "git", "terminal", "admin"];

export function scopeOptions(machineName: string): ReadonlyArray<ScopeOption> {
  return [
    {
      scope: "read",
      label: "Read",
      description: "Missions, transcripts, diffs, pull requests and usage.",
      sensitive: false,
      locked: true,
    },
    {
      scope: "operate",
      label: "Operate",
      description:
        "Prompts, approvals, starting and stopping runs, drafts, opening and editing files.",
      sensitive: false,
      locked: false,
    },
    {
      scope: "git",
      label: "Git",
      description: "Commit, push, create and merge pull requests.",
      sensitive: true,
      locked: false,
    },
    {
      scope: "terminal",
      label: "Terminal",
      description: `Open a shell on ${machineName} and run any command.`,
      sensitive: true,
      locked: false,
    },
    {
      scope: "admin",
      label: "Admin",
      description: "Every command, including projects, provider accounts and skills.",
      sensitive: true,
      locked: false,
    },
  ];
}

export function toggleScope(
  scopes: ReadonlyArray<CommandScope>,
  scope: CommandScope,
  checked: boolean,
): ReadonlyArray<CommandScope> {
  const next = new Set(scopes);

  if (checked) next.add(scope);
  else next.delete(scope);

  next.add("read");

  return scopeOrder.filter((entry) => next.has(entry));
}

export function isSensitive(scope: CommandScope): boolean {
  return sensitiveScopes.includes(scope);
}

export type Countdown = {
  readonly label: string;
  readonly fraction: number;
  readonly expired: boolean;
};

export function countdown(offer: PairingOffer, now: number): Countdown {
  const expiresAt = Date.parse(offer.expiresAt);
  const total = Math.max(1, expiresAt - Date.parse(offer.createdAt));
  const remaining = Math.max(0, expiresAt - now);
  const seconds = Math.ceil(remaining / 1000);

  return {
    label: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`,
    fraction: Math.min(1, remaining / total),
    expired: remaining === 0,
  };
}

export type DeviceKind = "phone" | "phone-island" | "tablet" | "computer";

export function deviceKind(device: Device): DeviceKind {
  const model = device.platform?.model ?? "";

  if (/ipad|tablet|tab\b/i.test(model)) return "tablet";
  if (device.platform?.os === "ios") return "phone-island";
  if (device.platform?.os === "android") return "phone";

  return device.clientKind === "mobile" ? "phone" : "computer";
}

const osNames: Record<DeviceOs, string> = {
  ios: "iOS",
  android: "Android",
  macos: "macOS",
  windows: "Windows",
  linux: "Linux",
  web: "Web",
  other: "Other",
};

export function osLabel(platform: DevicePlatform | null): string | null {
  if (!platform) return null;
  const name =
    platform.os === "ios" && /ipad/i.test(platform.model ?? "") ? "iPadOS" : osNames[platform.os];

  return platform.osVersion ? `${name} ${platform.osVersion}` : name;
}

export function modelLabel(platform: DevicePlatform | null): string | null {
  if (!platform) return null;
  const os = osLabel(platform);

  return platform.model ? `${platform.model} · ${os}` : os;
}

export type DeviceStatus = { readonly online: boolean; readonly text: string };

export function deviceStatus(device: Device, now: number): DeviceStatus {
  if (device.online)
    return {
      online: true,
      text: device.lastSeenIp ? `Online via ${device.lastSeenIp}` : "Online",
    };

  return {
    online: false,
    text: device.lastSeenAt
      ? `Last seen ${formatMoment(device.lastSeenAt, now)}`
      : "Not connected yet",
  };
}

export function deviceDetails(device: Device, now: number): ReadonlyArray<string> {
  const os = osLabel(device.platform);

  return [
    deviceStatus(device, now).text,
    ...(os ? [os] : []),
    `paired ${formatMoment(device.createdAt, now)}`,
  ];
}

export function isPhone(device: Device): boolean {
  return deviceKind(device) !== "computer";
}

export function revokeDescription(device: Device, machineName: string): string {
  const what = deviceKind(device) === "tablet" ? "tablet" : isPhone(device) ? "phone" : "device";
  const connections = device.scopes.includes("terminal")
    ? "its open connections close, terminal included"
    : "its open connections close";

  return `Its token stops working now and ${connections}. Missions keep running on ${machineName}. To use this ${what} again, pair it again.`;
}

export function stopListeningWarning(
  devices: ReadonlyArray<Device>,
  machineName: string,
): string | null {
  if (devices.length === 0) return null;
  const count =
    devices.length === 1
      ? `1 paired device loses access to ${machineName}`
      : `${devices.length} paired devices lose access to ${machineName}`;

  const online = devices.filter((device) => device.online).map((device) => device.name);
  const connected =
    online.length === 0
      ? ""
      : online.length === 1
        ? `, and ${online[0]} is connected right now`
        : online.length === 2
          ? `, and ${online[0]} and ${online[1]} are connected right now`
          : `, and ${online.length} of them are connected right now`;

  const stay =
    devices.length === 1
      ? "It stays paired and reconnects when you turn this back on."
      : "They stay paired and reconnect when you turn this back on.";

  return `${count}${connected}. ${stay}`;
}

export type NetworkOptionKey = "netbird" | "tailscale" | "loopback" | "lan";

export type NetworkOption = {
  readonly key: NetworkOptionKey;
  readonly label: string;
  readonly host: string | null;
  readonly selectable: boolean;
  readonly badge: "Detected" | "Not running" | "Not offered" | null;
  readonly description: string;
  readonly interfaceName: string | null;
};

const loopbackHost = "127.0.0.1";

function overlayOption(
  network: OverlayNetwork,
  candidates: ReadonlyArray<ListenerCandidate>,
  here: string,
): NetworkOption {
  const candidate = candidates.find(
    (entry) => entry.kind === "overlay" && entry.network === network,
  );

  const name = networkNames[network];

  if (!candidate)
    return {
      key: network,
      label: name,
      host: null,
      selectable: false,
      badge: "Not running",
      description: `Start ${name} on ${here} to listen on its ${network === "netbird" ? "address" : "100.x address"}.`,
      interfaceName: null,
    };

  const where = candidate.interfaceName ? `Interface ${candidate.interfaceName}. ` : "";

  const tunnel = network === "netbird" ? "the WireGuard tunnel" : "the tailnet";

  const confirmation = isPrivateOverlayHost(candidate.host)
    ? ""
    : ` The phone asks you to confirm that this is your ${name} address.`;

  return {
    key: network,
    label: name,
    host: candidate.host,
    selectable: true,
    badge: "Detected",
    description: `${where}Plain http is accepted here: traffic stays in ${tunnel}.${confirmation}`,
    interfaceName: candidate.interfaceName,
  };
}

export function thisComputer(platform: string): string {
  return platform === "darwin" ? "this Mac" : "this computer";
}

export function networkOptions(
  listener: RemoteListener,
  here = "this Mac",
): ReadonlyArray<NetworkOption> {
  return [
    overlayOption("netbird", listener.candidates, here),
    overlayOption("tailscale", listener.candidates, here),
    {
      key: "loopback",
      label: "Localhost behind an https proxy",
      host: loopbackHost,
      selectable: true,
      badge: null,
      description: "",
      interfaceName: null,
    },
    {
      key: "lan",
      label: "Local network",
      host: null,
      selectable: false,
      badge: "Not offered",
      description:
        "A phone refuses plain http outside an overlay network. Put an https proxy in front instead.",
      interfaceName: null,
    },
  ];
}

export type ListenerChoice = {
  readonly option: Exclude<NetworkOptionKey, "lan">;
  readonly port: number;
  readonly publicUrl: string;
};

function optionFor(host: string, listener: RemoteListener): ListenerChoice["option"] | null {
  if (host === loopbackHost || host === "localhost" || host === "::1") return "loopback";
  const candidate = listener.candidates.find(
    (entry) => entry.host === host && entry.kind === "overlay",
  );

  return candidate?.network ?? null;
}

export function listenerNetwork(listener: RemoteListener): OverlayNetwork | null {
  if (!listener.host) return null;

  return (
    listener.candidates.find((entry) => entry.kind === "overlay" && entry.host === listener.host)
      ?.network ?? null
  );
}

export function initialChoice(listener: RemoteListener): ListenerChoice {
  const current = listener.state === "off" ? listener.saved : listener;
  const host = current?.host ?? null;
  const port = current?.port ?? listener.saved?.port ?? defaultPort;
  const publicUrl = current?.publicUrl ?? "";
  const known = host ? optionFor(host, listener) : null;

  if (known) return { option: known, port, publicUrl };

  const overlay = listener.candidates.find(
    (candidate) => candidate.kind === "overlay" && candidate.network !== null,
  );

  return { option: overlay?.network ?? "loopback", port, publicUrl };
}

export function choiceHost(choice: ListenerChoice, listener: RemoteListener): string | null {
  if (choice.option === "loopback") return loopbackHost;

  return networkOptions(listener).find((option) => option.key === choice.option)?.host ?? null;
}

export type ListenerSummary =
  | { readonly kind: "unsupported"; readonly text: string }
  | { readonly kind: "off"; readonly text: string; readonly address: string | null }
  | {
      readonly kind: "listening";
      readonly address: string | null;
      readonly fromEnvironment: boolean;
    }
  | { readonly kind: "unreachable"; readonly text: string; readonly network: string };

export function listenerSummary(access: RemoteAccess, here = "this Mac"): ListenerSummary {
  const { listener } = access;

  if (!access.supported && listener.state === "off")
    return { kind: "unsupported", text: `Off. ${unsupportedMessage}` };

  if (listener.state === "unreachable") {
    const name = networkName(listenerNetwork(listener));
    const gone = listener.host
      ? `${listener.host} is gone${listener.unreachableSince ? ` since ${formatClock(listener.unreachableSince)}` : ""}.`
      : "its address is gone.";

    return {
      kind: "unreachable",
      text: `${name === "the overlay network" ? "The overlay network" : name} is down on ${here}: ${gone}`,
      network: name,
    };
  }

  if (listener.state === "listening")
    return {
      kind: "listening",
      address:
        listener.host && listener.port !== null ? address(listener.host, listener.port) : null,
      fromEnvironment: listener.source === "env",
    };

  const choice = initialChoice(listener);
  const host = choiceHost(choice, listener);

  if (choice.option === "loopback")
    return {
      kind: "off",
      text: `Off. When on, Chef listens on ${here} for an https proxy:`,
      address: address(loopbackHost, choice.port),
    };

  return {
    kind: "off",
    text: `Off. When on, Chef uses ${networkNames[choice.option]}, detected on ${here}:`,
    address: host ? address(host, choice.port) : null,
  };
}

export function reaches(listener: RemoteListener): { address: string; via: string } | null {
  if (listener.state !== "listening") return null;
  if (listener.publicUrl) return { address: listener.publicUrl, via: "through the https proxy" };

  if (!listener.host || listener.port === null) return null;
  const option = optionFor(listener.host, listener);

  return {
    address: address(listener.host, listener.port),
    via:
      option === "netbird" || option === "tailscale"
        ? `on ${networkNames[option]}`
        : listener.source === "env"
          ? "from CHEF_DAEMON_TCP"
          : "",
  };
}

export const unsafeAddressMessage =
  "A phone refuses plain http outside NetBird, Tailscale or localhost: the code would cross the network in clear. Use an https URL, like the one tailscale serve gives.";

export const httpsProxyMessage =
  "The proxy URL must use https, like https://studio.tail1234.ts.net.";

export function publicUrlProblem(value: string): string | null {
  const trimmed = value.trim();

  if (trimmed === "") return null;
  let url: URL;

  try {
    url = new URL(trimmed);
  } catch {
    return "Enter a full URL, like https://studio.tail1234.ts.net.";
  }

  if (url.protocol !== "https:" && url.protocol !== "http:")
    return "Enter a full URL, like https://studio.tail1234.ts.net.";

  if (url.protocol === "https:") return null;

  return isPrivateOverlayHost(url.hostname) ? httpsProxyMessage : unsafeAddressMessage;
}

export type ListenerProblem = {
  readonly field: "port" | "publicUrl" | "listener";
  readonly message: string;
};

export function portInUseMessage(details: PortInUse): string {
  const holder = [details.processName, details.pid === null ? null : `pid ${details.pid}`]
    .filter((part) => part !== null)
    .join(", ");

  return `Port ${details.port} is already in use on ${details.host}${holder ? ` (${holder})` : ""}. Pick another port, then turn listening on.`;
}

export function listenerProblem(cause: unknown): ListenerProblem {
  if (!(cause instanceof RemoteAccessError))
    return {
      field: "listener",
      message: cause instanceof Error ? cause.message : "The request failed. Try again.",
    };

  switch (cause.code) {
    case "port-in-use":
      return {
        field: "port",
        message: cause.details ? portInUseMessage(cause.details) : cause.message,
      };
    case "unsafe-address":
      return { field: "publicUrl", message: unsafeAddressMessage };
    case "invalid-url":
      return { field: "publicUrl", message: httpsProxyMessage };
    case "env-override":
      return {
        field: "listener",
        message:
          "CHEF_DAEMON_TCP is set, so these settings apply only after Chef restarts without it.",
      };
    default:
      return { field: "listener", message: cause.message };
  }
}

export function parsePort(value: string): number | null {
  if (!/^\d{1,5}$/.test(value.trim())) return null;
  const port = Number(value);

  return port >= 1 && port <= 65535 ? port : null;
}

export type PairingState =
  | { readonly stage: "access"; readonly scopes: ReadonlyArray<CommandScope> }
  | { readonly stage: "creating"; readonly scopes: ReadonlyArray<CommandScope> }
  | {
      readonly stage: "failed";
      readonly scopes: ReadonlyArray<CommandScope>;
      readonly message: string;
    }
  | {
      readonly stage: "offer";
      readonly scopes: ReadonlyArray<CommandScope>;
      readonly started: PairingStarted;
    }
  | {
      readonly stage: "expired";
      readonly scopes: ReadonlyArray<CommandScope>;
      readonly started: PairingStarted;
    }
  | {
      readonly stage: "connected";
      readonly scopes: ReadonlyArray<CommandScope>;
      readonly started: PairingStarted;
      readonly device: Device;
    };

export type PairingEvent =
  | { readonly type: "toggle-scope"; readonly scope: CommandScope; readonly checked: boolean }
  | { readonly type: "create" }
  | { readonly type: "started"; readonly started: PairingStarted }
  | { readonly type: "failed"; readonly message: string }
  | { readonly type: "change"; readonly change: PairingChange }
  | { readonly type: "tick"; readonly now: number }
  | { readonly type: "change-access" }
  | { readonly type: "reset" };

export const initialPairing: PairingState = { stage: "access", scopes: defaultScopes };

export function pairingReducer(state: PairingState, event: PairingEvent): PairingState {
  switch (event.type) {
    case "toggle-scope":
      return state.stage === "access" || state.stage === "failed"
        ? { stage: "access", scopes: toggleScope(state.scopes, event.scope, event.checked) }
        : state;
    case "create":
      return state.stage === "access" || state.stage === "failed" || state.stage === "expired"
        ? { stage: "creating", scopes: state.scopes }
        : state;
    case "started":
      return state.stage === "creating"
        ? { stage: "offer", scopes: state.scopes, started: event.started }
        : state;
    case "failed":
      return state.stage === "creating"
        ? { stage: "failed", scopes: state.scopes, message: event.message }
        : state;
    case "change": {
      if (state.stage !== "offer" || event.change.offer.id !== state.started.offer.id) return state;
      if (event.change.status === "created") return state;
      if (event.change.status === "consumed")
        return { ...state, stage: "connected", device: event.change.device };

      return event.change.status === "expired" || event.change.status === "locked"
        ? { ...state, stage: "expired" }
        : { stage: "access", scopes: state.scopes };
    }
    case "tick":
      return state.stage === "offer" && countdown(state.started.offer, event.now).expired
        ? { ...state, stage: "expired" }
        : state;
    case "change-access":
      return state.stage === "offer" || state.stage === "expired"
        ? { stage: "access", scopes: state.scopes }
        : state;
    case "reset":
      return initialPairing;
  }
}

export function pendingOffer(state: PairingState): PairingOffer | null {
  return state.stage === "offer" ? state.started.offer : null;
}

export function offersAfter(
  offers: ReadonlyArray<PairingOffer>,
  change: PairingChange,
): ReadonlyArray<PairingOffer> {
  const others = offers.filter((offer) => offer.id !== change.offer.id);

  return change.status === "created" ? [...others, change.offer] : others;
}
