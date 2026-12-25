import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs, parseEnv } from "node:util";

import { parseListenAddress } from "../remote/auth-config";

export const commands = [
  "serve",
  "status",
  "pair",
  "doctor",
  "install-service",
  "uninstall-service",
] as const;

export type Command = (typeof commands)[number];

type Flag = "data-dir" | "projects-dir" | "listen" | "env-file" | "json" | "url";

const accepted: { readonly [Name in Command]: ReadonlyArray<Flag> } = {
  serve: ["data-dir", "projects-dir", "listen", "env-file"],
  status: ["data-dir", "json"],
  pair: ["data-dir", "url", "json"],
  doctor: ["data-dir", "projects-dir", "listen", "env-file"],
  "install-service": ["data-dir", "projects-dir", "listen"],
  "uninstall-service": [],
};

export const usage = `Usage: chef-daemon [command] [options]

Commands:
  serve               Run the daemon in the foreground, logging to stdout (default)
  status [--json]     Print the running daemon's hello reply over its local socket
  pair [--json]       Print a pairing code and link that add this server to a Chef app
  doctor              Check git, gh, agent tooling and the network; print resolved paths
  install-service     Run the daemon at login or boot (systemd user unit or launchd agent)
  uninstall-service   Stop and remove that service

Options:
  --data-dir <path>      Data directory (overrides CHEF_DATA_DIR, default ~/.chef)
  --projects-dir <path>  Projects directory (overrides CHEF_PROJECTS_DIR, default ~/.chef/projects)
  --listen <host:port>   TCP listener for remote clients (overrides CHEF_DAEMON_TCP)
  --env-file <path>      Load KEY=value lines before resolving, overriding the inherited environment
  --url <url>            Address Chef apps reach this server at, put in the pairing link (pair)
  --json                 Machine-readable output (status, pair)
  -h, --help             Show this help
`;

export class UsageError extends Error {
  override readonly name = "UsageError";
}

export type CliArguments = {
  readonly command: Command | "help";
  readonly dataDir: string | undefined;
  readonly projectsDir: string | undefined;
  readonly listen: string | undefined;
  readonly envFile: string | undefined;
  readonly json: boolean;
  readonly url: string | undefined;
};

const isCommand = (value: string): value is Command => commands.some((name) => name === value);

export function parseCli(argv: ReadonlyArray<string>): CliArguments {
  const parsed = (() => {
    try {
      return parseArgs({
        args: [...argv],
        allowPositionals: true,
        strict: true,
        options: {
          "data-dir": { type: "string" },
          "projects-dir": { type: "string" },
          listen: { type: "string" },
          "env-file": { type: "string" },
          json: { type: "boolean" },
          url: { type: "string" },
          help: { type: "boolean", short: "h" },
        },
      });
    } catch (cause) {
      throw new UsageError(cause instanceof Error ? cause.message : String(cause));
    }
  })();

  const [name = "serve", ...rest] = parsed.positionals;
  const { values } = parsed;

  if (values.help || name === "help")
    return {
      command: "help",
      dataDir: undefined,
      projectsDir: undefined,
      listen: undefined,
      envFile: undefined,
      json: false,
      url: undefined,
    };

  if (!isCommand(name)) throw new UsageError(`Unknown command "${name}".`);
  if (rest.length > 0) throw new UsageError(`Unexpected argument "${rest[0]}".`);

  for (const flag of ["data-dir", "projects-dir", "listen", "env-file", "json", "url"] as const)
    if (values[flag] !== undefined && !accepted[name].includes(flag))
      throw new UsageError(`${name} doesn't take --${flag}.`);

  return {
    command: name,
    dataDir: values["data-dir"],
    projectsDir: values["projects-dir"],
    listen: values.listen,
    envFile: values["env-file"],
    json: values.json ?? false,
    url: values.url,
  };
}

export function withEnvFile(
  path: string | undefined,
  environment: NodeJS.ProcessEnv,
): NodeJS.ProcessEnv {
  if (path === undefined) return environment;

  const content = (() => {
    try {
      return readFileSync(path, "utf8");
    } catch (cause) {
      throw new UsageError(`Can't read the environment file ${path}: ${String(cause)}`);
    }
  })();

  return { ...environment, ...parseEnv(content) };
}

export type DaemonConfig = {
  readonly dataDir: string;
  readonly projectsDir: string;
  readonly socketPath: string;
  readonly listen: { readonly host: string; readonly port: number } | null;
  readonly safeMode: boolean;
};

export function resolveConfig(
  options: Pick<CliArguments, "dataDir" | "projectsDir" | "listen">,
  environment: NodeJS.ProcessEnv,
): DaemonConfig {
  const home = environment.HOME ?? environment.USERPROFILE ?? process.cwd();
  const dataDir = resolve(options.dataDir ?? environment.CHEF_DATA_DIR ?? join(home, ".chef"));
  const projectsDir = resolve(
    options.projectsDir ?? environment.CHEF_PROJECTS_DIR ?? join(home, ".chef", "projects"),
  );

  const address = (options.listen ?? environment.CHEF_DAEMON_TCP)?.trim();

  return {
    dataDir,
    projectsDir,
    socketPath: resolve(environment.CHEF_DAEMON_SOCKET ?? join(dataDir, "daemon.sock")),
    listen: address ? parseListenAddress(address) : null,
    safeMode: environment.CHEF_SAFE_MODE === "1",
  };
}
