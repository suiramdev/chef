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
  readonly locked: boolean;
};

const scopeOrder: ReadonlyArray<CommandScope> = ["read", "operate", "git", "terminal", "admin"];

export function scopeOptions(here: string): ReadonlyArray<ScopeOption> {
  return [
    {
      scope: "read",
      label: "Read",
      description: "Missions, diffs, pull requests and usage.",
      locked: true,
    },
    {
      scope: "operate",
      label: "Operate",
      description: "Prompts, approvals, missions and files.",
      locked: false,
    },
    {
      scope: "git",
      label: "Git",
      description: "Commit, push, open and merge pull requests.",
      locked: false,
    },
    {
      scope: "terminal",
      label: "Terminal",
      description: `Run any command on ${here}.`,
      locked: false,
    },
    {
      scope: "admin",
      label: "Settings",
      description: "Projects, accounts, skills and every other command.",
      locked: false,
    },
  ];
}

export type AccessKey = "read" | "operate" | "full" | "custom";

export type AccessPreset = {
  readonly key: Exclude<AccessKey, "custom">;
  readonly label: string;
  readonly summary: string;
  readonly scopes: ReadonlyArray<CommandScope>;
};

export const accessPresets: ReadonlyArray<AccessPreset> = [
  { key: "read", label: "Only read", summary: "Can only read", scopes: ["read"] },
  {
    key: "operate",
    label: "Read and operate",
    summary: "Can read and operate",
    scopes: ["read", "operate"],
  },
  { key: "full", label: "Full access", summary: "Full access", scopes: scopeOrder },
];

export function accessDescription(key: AccessPreset["key"], here: string): string {
  switch (key) {
    case "read":
      return "Missions, diffs, pull requests and usage.";
    case "operate":
      return "Also send prompts, approve, start and stop missions, and edit files.";
    case "full":
      return `Also Git, a terminal on ${here}, and settings.`;
  }
}

function presetOf(scopes: ReadonlyArray<CommandScope>): AccessPreset | undefined {
  return accessPresets.find((preset) => sameAccess(preset.scopes, scopes));
}

export function accessKey(scopes: ReadonlyArray<CommandScope>): AccessKey {
  return presetOf(scopes)?.key ?? "custom";
}

export function accessSummary(scopes: ReadonlyArray<CommandScope>): string {
  const preset = presetOf(scopes);

  if (preset) return preset.summary;

  return `Custom access: ${scopeOptions("")
    .filter((option) => scopes.includes(option.scope))
    .map((option) => option.label.toLowerCase())
    .join(", ")}`;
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

export type DeviceKind = "phone" | "tablet" | "computer";

export function deviceKind(device: Device): DeviceKind {
  const model = device.platform?.model ?? "";

  if (/ipad|tablet|tab\b/i.test(model)) return "tablet";
  if (device.platform?.os === "ios" || device.platform?.os === "android") return "phone";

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

  return platform.model ? `${platform.model}, ${os}` : os;
}

export type DeviceStatus = { readonly online: boolean; readonly text: string };

export function deviceStatus(device: Device, now: number): DeviceStatus {
  if (device.online) return { online: true, text: "Online" };

  return {
    online: false,
    text: device.lastSeenAt
      ? `Last seen ${formatMoment(device.lastSeenAt, now)}`
      : "Not connected yet",
  };
}

export function removeDescription(here: string): string {
  return `It loses access to ${here} now. Missions keep running here. To use it again, pair it again.`;
}

export function stopConnectionsWarning(devices: ReadonlyArray<Device>): string | null {
  if (devices.length === 0) return null;
  const online = devices.filter((device) => device.online).map((device) => device.name);
  const connected =
    online.length === 0
      ? ""
      : online.length === 1
        ? `${online[0]} is connected and will be cut off. `
        : online.length === 2
          ? `${online[0]} and ${online[1]} are connected and will be cut off. `
          : `${online.length} devices are connected and will be cut off. `;

  const stay =
    devices.length === 1
      ? "Your device stays paired and connects again when you turn this back on."
      : `All ${devices.length} devices stay paired and connect again when you turn this back on.`;

  return `${connected}${stay}`;
}

export type NetworkOptionKey = "netbird" | "tailscale" | "loopback";

export type NetworkOption = {
  readonly key: NetworkOptionKey;
  readonly label: string;
  readonly host: string | null;
  readonly selectable: boolean;
  readonly badge: "Detected" | "Not running" | null;
  readonly description: string;
  readonly reach: string;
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
      description: `Start ${name} on ${here} to use it.`,
      reach: `Start ${name} on ${here} to use it.`,
    };

  const confirmation = isPrivateOverlayHost(candidate.host)
    ? ""
    : ` The other device asks you to confirm that ${candidate.host} is your ${name} address.`;

  return {
    key: network,
    label: name,
    host: candidate.host,
    selectable: true,
    badge: "Detected",
    description: `Encrypted. The other device needs ${name} too, on the same network.${confirmation}`,
    reach: `Encrypted. Only devices on your ${name} network can connect.${confirmation}`,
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
      label: "Your own https address",
      host: loopbackHost,
      selectable: true,
      badge: null,
      description: "Through a reverse proxy or tailscale serve.",
      reach: "Devices connect through your reverse proxy or tailscale serve.",
    },
  ];
}

export type ListenerChoice = {
  readonly option: NetworkOptionKey;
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

export type ListenerSummary = {
  readonly kind: "unsupported" | "off" | "listening" | "unreachable";
  readonly text: string;
};

export function listenerSummary(access: RemoteAccess, here = "this Mac"): ListenerSummary {
  const { listener } = access;

  if (!access.supported && listener.state === "off")
    return { kind: "unsupported", text: `Off. ${unsupportedMessage}` };

  if (listener.state === "unreachable") {
    const network = listenerNetwork(listener);

    return {
      kind: "unreachable",
      text: network
        ? `On, but ${networkNames[network]} isn't running on ${here}.`
        : `On, but ${listener.host ?? "its address"} isn't available on ${here}.`,
    };
  }

  if (listener.state === "listening")
    return {
      kind: "listening",
      text:
        listener.host && listener.port !== null
          ? `On, at ${listener.publicUrl ?? address(listener.host, listener.port)}.`
          : "On, at the address set by CHEF_DAEMON_TCP.",
    };

  return { kind: "off", text: `Off. Only ${here} can use Chef here.` };
}

export function unreachableMessage(listener: RemoteListener): string {
  const network = listenerNetwork(listener);
  const since = listener.unreachableSince ? ` at ${formatClock(listener.unreachableSince)}` : "";

  return `${network ? networkNames[network] : "The network"} stopped${since}. Chef resumes by itself when it's back.`;
}

export function reachedAddress(listener: RemoteListener): string | null {
  if (listener.state !== "listening") return null;
  if (listener.publicUrl) return listener.publicUrl;

  return listener.host && listener.port !== null ? address(listener.host, listener.port) : null;
}

export function pairingRequirement(listener: RemoteListener, here: string): string {
  if (listener.publicUrl) return `The other device must be able to open ${listener.publicUrl}.`;
  const network = listener.host ? optionFor(listener.host, listener) : null;

  if (network === "loopback")
    return `Only apps on ${here} can use this code until you add your https address.`;

  if (network === null || !listener.host)
    return "The other device must be able to open this address.";

  const confirmation = isPrivateOverlayHost(listener.host)
    ? ""
    : ` It asks you to confirm that ${listener.host} is your ${networkNames[network]} address.`;

  return `The other device must be on your ${networkNames[network]} network.${confirmation}`;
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
  const holder = details.processName
    ? `${details.processName}${details.pid === null ? "" : ` (pid ${details.pid})`}`
    : details.pid === null
      ? "Another app"
      : `Another app (pid ${details.pid})`;

  return `${holder} already uses port ${details.port}. Choose another one.`;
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

export type PairingStep =
  | { readonly stage: "idle" }
  | { readonly stage: "creating" }
  | { readonly stage: "failed"; readonly message: string }
  | { readonly stage: "offer"; readonly started: PairingStarted }
  | { readonly stage: "expired"; readonly started: PairingStarted }
  | { readonly stage: "connected"; readonly device: Device };

export type PairingState = {
  readonly access: ReadonlyArray<CommandScope>;
  readonly step: PairingStep;
};

export type PairingEvent =
  | { readonly type: "create"; readonly scopes: ReadonlyArray<CommandScope> }
  | { readonly type: "started"; readonly started: PairingStarted }
  | { readonly type: "failed"; readonly message: string }
  | { readonly type: "change"; readonly change: PairingChange }
  | { readonly type: "tick"; readonly now: number };

export function initialPairing(replacing: Device | null = null): PairingState {
  return { access: replacing?.scopes ?? ["read", "operate"], step: { stage: "idle" } };
}

export function pairingReducer(state: PairingState, event: PairingEvent): PairingState {
  const { step } = state;

  switch (event.type) {
    case "create":
      return { access: event.scopes, step: { stage: "creating" } };
    case "started":
      return step.stage === "creating"
        ? { ...state, step: { stage: "offer", started: event.started } }
        : state;
    case "failed":
      return step.stage === "creating"
        ? { ...state, step: { stage: "failed", message: event.message } }
        : state;
    case "change": {
      if (step.stage !== "offer" || event.change.offer.id !== step.started.offer.id) return state;
      if (event.change.status === "created") return state;
      if (event.change.status === "consumed")
        return { ...state, step: { stage: "connected", device: event.change.device } };

      return { ...state, step: { stage: "expired", started: step.started } };
    }
    case "tick":
      return step.stage === "offer" && countdown(step.started.offer, event.now).expired
        ? { ...state, step: { stage: "expired", started: step.started } }
        : state;
  }
}

export function sameAccess(
  one: ReadonlyArray<CommandScope>,
  other: ReadonlyArray<CommandScope>,
): boolean {
  return one.length === other.length && one.every((scope) => other.includes(scope));
}

export function offersAfter(
  offers: ReadonlyArray<PairingOffer>,
  change: PairingChange,
): ReadonlyArray<PairingOffer> {
  const others = offers.filter((offer) => offer.id !== change.offer.id);

  return change.status === "created" ? [...others, change.offer] : others;
}
