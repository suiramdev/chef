import { isPrivateIpv4, isPrivateOverlayHost, pairingSecretPrefix } from "@chef/protocol";

export type EnvironmentRoute = {
  readonly url: string;
  readonly token: string;
};

export function normalizeEnvironmentUrl(value: string): string | null {
  const trimmed = value.trim();

  if (trimmed === "") return null;

  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;

  try {
    const url = new URL(candidate);

    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.hostname === "") return null;

    return `${url.protocol}//${url.host}`;
  } catch {
    return null;
  }
}

export type PairingSecretLink = {
  readonly url: string;
  readonly secret: string;
};

export type ParsedPairLink =
  | ({ readonly kind: "token" } & EnvironmentRoute)
  | ({ readonly kind: "secret" } & PairingSecretLink);

export function parsePairLink(link: string): ParsedPairLink | null {
  const trimmed = link.trim();
  const match = /^chef:\/\/pair\?([^#]*)#(.+)$/.exec(trimmed);

  if (!match) return null;

  const environment = new URLSearchParams(match[1]).get("env");
  const url = environment ? normalizeEnvironmentUrl(environment) : null;
  let fragment: string;

  try {
    fragment = decodeURIComponent(match[2] ?? "");
  } catch {
    return null;
  }

  if (!url || fragment === "") return null;

  return fragment.startsWith(pairingSecretPrefix)
    ? { kind: "secret", url, secret: fragment }
    : { kind: "token", url, token: fragment };
}

export function parsePairingLink(link: string): EnvironmentRoute | null {
  const parsed = parsePairLink(link);

  return parsed?.kind === "token" ? { url: parsed.url, token: parsed.token } : null;
}

function pairLink(url: string, fragment: string): string {
  return `chef://pair?env=${encodeURIComponent(url)}#${encodeURIComponent(fragment)}`;
}

export function pairingLink(route: EnvironmentRoute): string {
  return pairLink(route.url, route.token);
}

export function pairingSecretLink(link: PairingSecretLink): string {
  return pairLink(link.url, link.secret);
}

export function missionLink(environmentId: string, missionId: string): string {
  return `chef://env/${encodeURIComponent(environmentId)}/mission/${encodeURIComponent(missionId)}`;
}

export function webSocketUrl(environmentUrl: string, ticket: string): string {
  const url = new URL(environmentUrl);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = "/";
  url.search = new URLSearchParams({ ticket }).toString();

  return url.toString();
}

export function parseOverlayDomains(value: string | undefined): readonly string[] {
  return (value ?? "")
    .split(",")
    .map((domain) => domain.trim())
    .filter((domain) => domain !== "");
}

export function routeSendsTokenInClear(
  route: { readonly url: string },
  overlayDomains: readonly string[] = [],
): boolean {
  const url = new URL(route.url);

  return url.protocol === "http:" && !isPrivateOverlayHost(url.hostname, overlayDomains);
}

export function confirmableNetbirdHost(url: string): string | null {
  const { hostname, protocol } = new URL(url);

  return protocol === "http:" && isPrivateIpv4(hostname) ? hostname : null;
}

export function trustedOverlays(
  target: { readonly url: string; readonly netbirdHost?: string },
  overlayDomains: readonly string[],
): readonly string[] {
  const host = confirmableNetbirdHost(target.url);

  return host !== null && host === target.netbirdHost ? [...overlayDomains, host] : overlayDomains;
}
