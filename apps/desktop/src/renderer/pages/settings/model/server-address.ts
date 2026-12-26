import { isPrivateIpv4, isPrivateOverlayHost } from "@chef/protocol";

const linkPrefix = "chef://pair";

export function isPairLink(value: string): boolean {
  return value.trim().startsWith(linkPrefix);
}

export function needsAddress(linkOrCode: string): boolean {
  const value = linkOrCode.trim();

  return value !== "" && !value.startsWith(linkPrefix) && !linkPrefix.startsWith(value);
}

export function privateHttpHost(addressOrLink: string): string | null {
  const value = addressOrLink.trim();
  const query = /^chef:\/\/pair\?([^#]*)/.exec(value)?.[1];
  const address =
    query === undefined ? value : (new URLSearchParams(query).get("env") ?? "").trim();

  const url = URL.parse(/^[a-z][a-z0-9+.-]*:\/\//i.test(address) ? address : `http://${address}`);

  return url?.protocol === "http:" && isPrivateIpv4(url.hostname) ? url.hostname : null;
}

export function connectionLabel(url: string): string {
  const parsed = URL.parse(url);

  if (!parsed) return "Unknown";
  if (parsed.protocol === "https:") return "Encrypted";
  if (/^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(parsed.hostname)) return "On this computer";

  return isPrivateOverlayHost(parsed.hostname)
    ? "Encrypted by your private network"
    : "Encrypted by NetBird";
}
