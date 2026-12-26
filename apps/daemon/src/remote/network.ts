import { networkInterfaces, type NetworkInterfaceInfo } from "node:os";

import {
  isPrivateIpv4,
  isPrivateOverlayHost,
  type ListenerCandidate,
  type PairingNetwork,
} from "@chef/protocol";

import { RemoteAccessError } from "./devices";

export type InterfaceTable = NodeJS.Dict<
  ReadonlyArray<Pick<NetworkInterfaceInfo, "address" | "family">>
>;

const overlayIpv4 = /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$/;
const loopbackIpv4 = /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;

export const wildcardHosts: ReadonlySet<string> = new Set(["0.0.0.0", "::", ""]);

export function isOverlayAddress(host: string): boolean {
  return overlayIpv4.test(host);
}

export function isLoopbackHost(host: string): boolean {
  return host === "localhost" || host === "::1" || loopbackIpv4.test(host);
}

const networkNames = { tailscale: "Tailscale", netbird: "NetBird" } as const;
const overlayKinds = { tailscale: "overlay-tailscale", netbird: "overlay-netbird" } as const;

function overlayNetwork(interfaceName: string): ListenerCandidate["network"] {
  if (/netbird|^wt\d|^utun100$/i.test(interfaceName)) return "netbird";
  if (/tailscale|^utun/i.test(interfaceName)) return "tailscale";

  return null;
}

export function listenerCandidates(
  interfaces: InterfaceTable = networkInterfaces(),
): ReadonlyArray<ListenerCandidate> {
  const overlays = Object.entries(interfaces).flatMap(([name, addresses]) =>
    (addresses ?? []).flatMap((entry): ReadonlyArray<ListenerCandidate> => {
      const network = overlayNetwork(name);
      const reachable =
        isOverlayAddress(entry.address) || (network === "netbird" && isPrivateIpv4(entry.address));

      if (entry.family !== "IPv4" || !reachable) return [];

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

export function isOverlayCandidate(host: string, interfaces: InterfaceTable): boolean {
  return listenerCandidates(interfaces).some(
    (candidate) => candidate.kind === "overlay" && candidate.host === host,
  );
}

export function hostPresent(host: string, interfaces: InterfaceTable): boolean {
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

export function assertSafeAdvertisedUrl(
  url: string,
  overlayDomains: readonly string[],
  interfaces: InterfaceTable = networkInterfaces(),
): void {
  const parsed = new URL(url);

  if (
    parsed.protocol === "http:" &&
    !isPrivateOverlayHost(parsed.hostname, overlayDomains) &&
    !isOverlayCandidate(parsed.hostname, interfaces)
  )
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

  const network = listenerCandidates(interfaces).find((item) => item.host === host)?.network;

  if (network) return overlayKinds[network];
  if (isOverlayAddress(host)) return "overlay";

  if (isLoopbackHost(host)) return "localhost";
  if (protocol === "https:") return "loopback-proxy";

  return "other";
}

export function urlHost(host: string): string {
  return host.includes(":") ? `[${host}]` : host;
}
