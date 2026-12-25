export function repositoryWebUrl(remoteUrl: string | null): string | null {
  if (!remoteUrl) return null;
  const scp = /^[^@/\s]+@([^:/\s]+):(.+)$/.exec(remoteUrl);
  const parsed = scp ? null : URL.parse(remoteUrl);

  if (!scp && !parsed) return null;
  if (parsed && !["https:", "http:", "ssh:", "git:"].includes(parsed.protocol)) return null;

  const host = scp?.[1] ?? (parsed?.protocol.startsWith("http") ? parsed.host : parsed?.hostname);
  const path = (scp?.[2] ?? parsed?.pathname ?? "").replace(/^\/+/, "").replace(/\.git\/?$/, "");

  return host && path ? `https://${host}/${path}` : null;
}
