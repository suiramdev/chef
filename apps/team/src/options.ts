import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs, parseEnv } from "node:util";

import { isPrivateOverlayHost } from "@chef/protocol";

export const commands = ["serve", "setup-code"] as const;

export type Command = (typeof commands)[number];

export const usage = `Usage: chef-team [command] [options]

Commands:
  serve        Run the team host in the foreground, logging to stdout (default)
  setup-code   Print a new setup code for the first admin, while nobody has joined

Options:
  --data-dir <path>     Data directory (overrides CHEF_TEAM_DATA_DIR, default ~/.chef-team)
  --listen <host:port>  Address to listen on (overrides CHEF_TEAM_LISTEN, default 127.0.0.1:7430)
  --url <url>           Address people reach the team host at (overrides CHEF_TEAM_URL)
  --env-file <path>     Load KEY=value lines first, overriding the inherited environment
  -h, --help            Show this help
`;

export class UsageError extends Error {
  override readonly name = "UsageError";
}

export type GitHubConfig = {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly webUrl: string;
  readonly apiUrl: string;
  readonly callbackUrl: string;
};

export type TeamConfig = {
  readonly dataDir: string;
  readonly listen: { readonly host: string; readonly port: number };
  readonly url: string | null;
  readonly trustProxy: boolean;
  readonly github: GitHubConfig | null;
};

export type Invocation =
  | { readonly command: "help" }
  | { readonly command: Command; readonly config: TeamConfig };

const isCommand = (value: string): value is Command => commands.some((name) => name === value);

function readEnvFile(path: string): NodeJS.Dict<string> {
  try {
    return parseEnv(readFileSync(path, "utf8"));
  } catch (cause) {
    throw new UsageError(`Can't read the environment file ${path}: ${String(cause)}`);
  }
}

function parseListen(value: string): TeamConfig["listen"] {
  const separator = value.lastIndexOf(":");
  const host = value.slice(0, separator).replace(/^\[(.*)\]$/, "$1");
  const port = Number(value.slice(separator + 1));

  if (separator < 1 || !Number.isInteger(port) || port < 1 || port > 65535)
    throw new UsageError("The listen address (CHEF_TEAM_LISTEN or --listen) looks like host:port.");

  return { host, port };
}

function secureOrigin(name: string, value: string): string {
  const url = URL.parse(value);

  if (
    !url ||
    (url.protocol !== "https:" &&
      !(url.protocol === "http:" && isPrivateOverlayHost(url.hostname))) ||
    url.pathname !== "/" ||
    url.search !== "" ||
    url.username !== ""
  )
    throw new UsageError(
      `${name} must be an https address without a path, like https://team.example.com. Plain http only works on this computer or a private overlay network.`,
    );

  return url.origin;
}

function githubConfig(environment: NodeJS.ProcessEnv, url: string | null): GitHubConfig | null {
  const clientId = environment.CHEF_TEAM_GITHUB_CLIENT_ID?.trim() ?? "";
  const clientSecret = environment.CHEF_TEAM_GITHUB_CLIENT_SECRET?.trim() ?? "";

  if (clientId === "" && clientSecret === "") return null;

  if (clientId === "" || clientSecret === "" || url === null)
    throw new UsageError(
      "GitHub sign-in needs CHEF_TEAM_GITHUB_CLIENT_ID, CHEF_TEAM_GITHUB_CLIENT_SECRET and CHEF_TEAM_URL (or --url). Set all three, or none.",
    );

  const webUrl = secureOrigin(
    "CHEF_TEAM_GITHUB_URL",
    environment.CHEF_TEAM_GITHUB_URL?.trim() || "https://github.com",
  );

  return {
    clientId,
    clientSecret,
    webUrl,
    apiUrl: webUrl === "https://github.com" ? "https://api.github.com" : `${webUrl}/api/v3`,
    callbackUrl: `${url}/v1/github/callback`,
  };
}

export function parseInvocation(
  argv: ReadonlyArray<string>,
  inherited: NodeJS.ProcessEnv,
): Invocation {
  const { positionals, values } = (() => {
    try {
      return parseArgs({
        args: [...argv],
        allowPositionals: true,
        strict: true,
        options: {
          "data-dir": { type: "string" },
          listen: { type: "string" },
          url: { type: "string" },
          "env-file": { type: "string" },
          help: { type: "boolean", short: "h" },
        },
      });
    } catch (cause) {
      throw new UsageError(cause instanceof Error ? cause.message : String(cause));
    }
  })();

  const [command = "serve", ...rest] = positionals;

  if (values.help || command === "help") return { command: "help" };
  if (!isCommand(command)) throw new UsageError(`Unknown command "${command}".`);
  if (rest.length > 0) throw new UsageError(`Unexpected argument "${rest[0]}".`);

  const environment = values["env-file"]
    ? { ...inherited, ...readEnvFile(values["env-file"]) }
    : inherited;

  const publicUrl = (values.url ?? environment.CHEF_TEAM_URL)?.trim();
  const url = publicUrl ? secureOrigin("The team host's address (--url)", publicUrl) : null;

  return {
    command,
    config: {
      dataDir: resolve(
        values["data-dir"] ||
          environment.CHEF_TEAM_DATA_DIR ||
          join(environment.HOME ?? process.cwd(), ".chef-team"),
      ),
      listen: parseListen(values.listen || environment.CHEF_TEAM_LISTEN || "127.0.0.1:7430"),
      url,
      trustProxy: environment.CHEF_TEAM_TRUST_PROXY === "1",
      github: githubConfig(environment, url),
    },
  };
}
