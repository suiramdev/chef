import { isPrivateIpv4 } from "@chef/protocol";

export function privateHttpHost(addressOrLink: string): string | null {
  const value = addressOrLink.trim();
  const query = /^chef:\/\/pair\?([^#]*)/.exec(value)?.[1];
  const address =
    query === undefined ? value : (new URLSearchParams(query).get("env") ?? "").trim();

  const url = URL.parse(/^[a-z][a-z0-9+.-]*:\/\//i.test(address) ? address : `http://${address}`);

  return url?.protocol === "http:" && isPrivateIpv4(url.hostname) ? url.hostname : null;
}
