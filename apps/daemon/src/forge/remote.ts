import type { ForgeProvider } from "@chef/domain";
import { Option } from "effect";

export type ForgeRemote = { hostname: string; owner: string; name: string };

export type PullRequestForge = "github" | "gitlab";

export const httpsUrl = (url: string | null): string | null =>
  url && URL.canParse(url) && ["https:", "http:"].includes(new URL(url).protocol) ? url : null;

export type GlabSubfolders = ReadonlyMap<string, string>;

function subfolderPrefix(hostname: string, subfolders: GlabSubfolders): string | undefined {
  const value = subfolders.get(hostname.toLowerCase());

  if (!value) return undefined;
  const prefix = value.replace(/^\/+|\/+$/g, "");

  return prefix || undefined;
}

function pathWithoutSubfolder(path: string, subfolder: string | undefined): string {
  const normalized = path.replace(/^\/+|\/+$/g, "").replace(/\.git$/, "");

  if (!subfolder) return normalized;
  const prefix = subfolder.replace(/^\/+|\/+$/g, "");
  const lower = normalized.toLowerCase();
  const head = prefix.toLowerCase();

  if (lower === head) return "";
  if (lower.startsWith(`${head}/`)) return normalized.slice(prefix.length + 1);

  return normalized;
}

export function parseForgeRemote(
  remote: string,
  subfolders: GlabSubfolders = new Map(),
): Option.Option<ForgeRemote> {
  const scp = /^(?:[^@/\s]+@)?([^:/\s]+):(?!\/)(.+)$/.exec(remote);
  const location = scp
    ? { hostname: scp[1] ?? "", path: scp[2] ?? "" }
    : URL.canParse(remote) && ["https:", "http:", "ssh:", "git:"].includes(new URL(remote).protocol)
      ? { hostname: new URL(remote).hostname, path: new URL(remote).pathname }
      : undefined;

  if (!location) return Option.none();
  const hostname = location.hostname.toLowerCase();
  const segments = pathWithoutSubfolder(location.path, subfolderPrefix(hostname, subfolders)).split(
    "/",
  );

  const name = segments.at(-1);

  return name && segments.length >= 2 && segments.every(Boolean)
    ? Option.some({
        hostname,
        owner: segments.slice(0, -1).join("/"),
        name,
      })
    : Option.none();
}

export const parseGitHubRemote = parseForgeRemote;

const knownHosts: Partial<Record<string, ForgeProvider>> = {
  "github.com": "github",
  "gitlab.com": "gitlab",
  "codeberg.org": "gitea",
  "gitea.com": "gitea",
};

export function forgeProviderForHost(
  hostname: string,
  glabHosts: ReadonlyArray<string> = [],
): ForgeProvider | null {
  const host = hostname.toLowerCase();
  const known = knownHosts[host];

  if (known) return known;
  if (glabHosts.some((item) => item.toLowerCase() === host)) return "gitlab";

  return host.split(".").slice(0, -1).includes("gitlab") ? "gitlab" : null;
}

export function pullRequestForge(
  hostname: string,
  provider: ForgeProvider | null,
  glabHosts: ReadonlyArray<string> = [],
): PullRequestForge | null {
  if (hostname === "github.com") return "github";
  const forge = provider ?? forgeProviderForHost(hostname, glabHosts);

  return forge === "github" || forge === "gitlab" ? forge : null;
}
