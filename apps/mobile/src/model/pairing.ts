import {
  EnvironmentConnection,
  type HelloReply,
  type TransportState,
} from "@chef/client-runtime/connection";
import {
  parseOverlayDomains,
  routeSendsTokenInClear,
  trustedOverlays,
} from "@chef/client-runtime/links";
import type { DevicePlatform } from "@chef/protocol";
import { Platform } from "react-native";

import { clientVersion, environments, type EnvironmentView } from "./environments";
import { type EnvironmentAccess, environmentAccess, PairingError } from "./pairing-failure";
import { networkOf, type PairingCredential, type PairingTarget } from "./pairing-input";
import {
  type CodeSessionOptions,
  openCodeSession,
  type PairedEnvironment,
  type PairingPreview,
  type PairingSession,
} from "./pairing-session";

export const overlayDomains = parseOverlayDomains(process.env.EXPO_PUBLIC_CHEF_OVERLAY_DOMAINS);

export const reachTimeoutSeconds = 10;

export type { PairedEnvironment, PairingPreview, PairingSession };

export type PairingApi = {
  readonly open: (target: PairingTarget) => Promise<PairingSession>;
  readonly access: (environment: EnvironmentView) => EnvironmentAccess;
};

export function defaultDeviceName(): string {
  if (Platform.OS === "ios") return Platform.isPad ? "iPad" : "iPhone";
  if (Platform.OS === "android") return "Android phone";

  return "Web browser";
}

function deviceOs(): DevicePlatform["os"] {
  switch (Platform.OS) {
    case "ios":
    case "android":
    case "macos":
    case "windows":
    case "web":
      return Platform.OS;
    default:
      return "other";
  }
}

function deviceModel(): string | undefined {
  if (Platform.OS === "ios") return Platform.isPad ? "iPad" : "iPhone";
  if (Platform.OS === "android") return Platform.constants.Model || undefined;

  return undefined;
}

export function devicePlatform(): DevicePlatform {
  const model = deviceModel();
  const platform: { -readonly [Key in keyof DevicePlatform]: DevicePlatform[Key] } = {
    os: deviceOs(),
  };

  if (Platform.OS !== "web") platform.osVersion = String(Platform.Version).slice(0, 64);
  if (model) platform.model = model.slice(0, 128);

  return platform;
}

function probeToken(target: PairingTarget, token: string): Promise<HelloReply> {
  const { promise, resolve, reject } = Promise.withResolvers<HelloReply>();
  const settle = (outcome: () => void) => {
    clearTimeout(timer);
    connection.stop();
    outcome();
  };

  const connection = new EnvironmentConnection({
    route: { url: target.url, token },
    client: { kind: "mobile", version: clientVersion },
    onState: (state: TransportState, detail) => {
      if (state === "connected" && connection.hello) {
        const hello = connection.hello;
        settle(() => resolve(hello));
      } else if (state === "unauthorized" || state === "revoked")
        settle(() => reject(new PairingError({ kind: "refused", target })));
      else if (state === "offline")
        settle(() => reject(new PairingError({ kind: "unreachable", target, timedOut: false })));
      else if (state === "incompatible")
        settle(() => reject(new PairingError({ kind: "incompatible", detail: detail ?? "" })));
    },
  });

  const timer = setTimeout(
    () => settle(() => reject(new PairingError({ kind: "unreachable", target, timedOut: true }))),
    reachTimeoutSeconds * 1000,
  );

  connection.start();

  return promise;
}

function oneTimeSecret(credential: PairingCredential): string | null {
  if (credential.kind === "secret") return credential.secret;
  if (credential.kind === "code") return credential.code;

  return null;
}

const codeSessionOptions: CodeSessionOptions = {
  pairing: { client: { kind: "mobile", version: clientVersion }, overlayDomains },
  reachMs: reachTimeoutSeconds * 1000,
  platform: devicePlatform,
  store: (route, label) => environments.add(route, label),
};

async function openTokenSession(target: PairingTarget, token: string): Promise<PairingSession> {
  const hello = await probeToken(target, token);
  const preview: PairingPreview = {
    target,
    machine: hello.machine,
    url: target.url,
    network: networkOf(target.url, overlayDomains),
    scopes: hello.scopes,
    deviceName: null,
    expiresAt: null,
    registersDevice: false,
  };

  return {
    preview,
    close: () => {},
    pair: async () => ({
      key: await environments.add({ url: preview.url, token }, preview.machine.name),
      machine: preview.machine,
      url: preview.url,
      network: preview.network,
      scopes: preview.scopes,
      usedCode: false,
    }),
  };
}

export const pairingApi: PairingApi = {
  open: async (target) => {
    const trusted = trustedOverlays(target, overlayDomains);

    if (routeSendsTokenInClear(target, trusted))
      throw new PairingError({ kind: "unsafe-address", target });

    const { credential } = target;
    const secret = oneTimeSecret(credential);

    if (secret !== null)
      return openCodeSession(target, secret, {
        ...codeSessionOptions,
        pairing: { ...codeSessionOptions.pairing, overlayDomains: trusted },
      });

    return openTokenSession(target, credential.kind === "token" ? credential.token : "");
  },

  access: environmentAccess,
};
