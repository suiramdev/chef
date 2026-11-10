import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { Effect } from "effect";

import { attempt, runPromise } from "../../shared/errors";
import { isHostname } from "../cli-tools";

export type GlabHost = {
  readonly hostname: string;
  readonly subfolder: string | null;
};

export function glabConfigPath(): string {
  if (process.env.GLAB_CONFIG_DIR) return join(process.env.GLAB_CONFIG_DIR, "config.yml");

  const base = process.env.XDG_CONFIG_HOME || join(homedir(), ".config");

  return join(base, "glab-cli", "config.yml");
}

function parseGlabHostsConfig(text: string): ReadonlyArray<GlabHost> {
  const hosts: GlabHost[] = [];
  let inHosts = false;
  let current: { hostname: string; subfolder: string | null } | undefined;

  const flush = () => {
    if (current) hosts.push(current);
    current = undefined;
  };

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\t/g, "  ");

    if (!inHosts) {
      if (/^hosts:\s*(?:#.*)?$/.test(line)) inHosts = true;
      continue;
    }

    if (line.length > 0 && !line.startsWith(" ") && !line.startsWith("#")) {
      flush();

      break;
    }

    const host = /^  ([^ #\t][^:]*?):\s*(?:#.*)?$/.exec(line);

    if (host) {
      flush();
      const hostname = (host[1] ?? "").trim().toLowerCase();
      current = isHostname(hostname) ? { hostname, subfolder: null } : undefined;

      continue;
    }

    if (!current) continue;
    const subfolder =
      /^    (?:subfolder|gitlab_subfolder):\s*["']?([^"'#\n]+?)["']?\s*(?:#.*)?$/.exec(line);

    const value = subfolder?.[1]?.replace(/^\/+|\/+$/g, "").trim();

    if (value) current = { ...current, subfolder: value };
  }

  flush();

  return hosts;
}

export function readGlabHosts(): Promise<ReadonlyArray<GlabHost>> {
  return runPromise(
    attempt(() => readFile(glabConfigPath(), "utf8")).pipe(
      Effect.map(parseGlabHostsConfig),
      Effect.orElseSucceed(() => []),
    ),
  );
}

export function glabSubfolders(hosts: ReadonlyArray<GlabHost>): ReadonlyMap<string, string> {
  return new Map(
    hosts.flatMap((host) => (host.subfolder ? [[host.hostname, host.subfolder] as const] : [])),
  );
}
