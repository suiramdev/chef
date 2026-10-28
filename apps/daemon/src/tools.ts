import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { promisify } from "node:util";

import {
  ForgeHostname,
  ForgeRepository,
  type ForgeProvider,
  type ForgeSignIn,
  type ForgeStatus,
  harnessTool,
  type HarnessId,
  type LocalTool,
} from "@chef/domain";
import type { ForgePage, ForgeQuery } from "@chef/protocol";
import { Effect, Option, Schema } from "effect";

import { installationDirectories } from "./engines/EngineDetect";
import { attempt, hasErrorCode, isSystemError, runPromise } from "./errors";

export const execute = promisify(execFile);

export class ToolError extends Error {}

// SAFETY: each entry is the CLI's own updater and the npm package that updater installs, so "update available" means the button will really install something. Pi's updater installs `@earendil-works/pi-coding-agent` (pi.dev reports the same package), OMP's updater installs the `latest` dist-tag of `@oh-my-pi/pi-coding-agent`, and `opencode upgrade` stays on the `opencode-ai` 1.x line unless `--major` is passed.
const harnessReleases: Partial<
  Record<
    LocalTool["id"] | HarnessId,
    { readonly packageName: string; readonly update: readonly string[] }
  >
> = {
  codex: { packageName: "@openai/codex", update: ["update"] },
  claude: { packageName: "@anthropic-ai/claude-code", update: ["update"] },
  opencode: { packageName: "opencode-ai", update: ["upgrade"] },
  amp: { packageName: "@sourcegraph/amp", update: ["update"] },
  pi: {
    packageName: "@earendil-works/pi-coding-agent",
    update: ["update", "--self", "--no-approve"],
  },
  omp: { packageName: "@oh-my-pi/pi-coding-agent", update: ["update"] },
};

export interface ToolProbe {
  readonly environment?: Readonly<Record<string, string | undefined>>;
  readonly fetch?: (url: URL, init: RequestInit) => Promise<Response>;
}

function toolEnvironment(environment: Readonly<Record<string, string | undefined>>) {
  return {
    ...environment,
    PATH: installationDirectories(environment.PATH).join(delimiter),
    NO_COLOR: "1",
  };
}

function npmRegistry(environment: Readonly<Record<string, string | undefined>>): string {
  const configured = environment.NPM_CONFIG_REGISTRY ?? environment.npm_config_registry;

  return (configured?.trim() || "https://registry.npmjs.org/").replace(/\/?$/, "/");
}

const NpmRelease = Schema.Struct({ version: Schema.String });

function latestRelease(
  name: string,
  environment: Readonly<Record<string, string | undefined>>,
  request: NonNullable<ToolProbe["fetch"]>,
): Effect.Effect<string | null> {
  return attempt(async () => {
    const response = await request(new URL(`${name}/latest`, npmRegistry(environment)), {
      signal: AbortSignal.timeout(5000),
      headers: { accept: "application/json" },
    });

    if (!response.ok) throw new ToolError(`npm answered ${response.status} for ${name}`);
    return Schema.decodeUnknownSync(NpmRelease)(await response.json()).version;
  }).pipe(Effect.orElseSucceed(() => null));
}

export function updateHarness(
  harness: HarnessId,
  probe: ToolProbe = {},
): Promise<ReadonlyArray<LocalTool>> {
  const id = harnessTool(harness);
  const release = harnessReleases[id];

  if (!release) return Promise.reject(new ToolError(`Chef can't update ${id}.`));

  return runPromise(
    attempt(() =>
      execute(id, [...release.update], {
        cwd: tmpdir(),
        timeout: 170_000,
        maxBuffer: 1024 * 1024,
        encoding: "utf8",
        env: { ...toolEnvironment(probe.environment ?? process.env), CI: "1" },
      }),
    ).pipe(
      Effect.mapError((cause) => {
        if (hasErrorCode(cause, "ENOENT")) return new ToolError(`${id} isn't installed.`);
        if (timedOut(cause)) return new ToolError(`${id} took too long to update.`);
        const reason = Option.match(cliOutput(cause), {
          onNone: () => "",
          onSome: ({ stdout, stderr }) =>
            (stderr.trim() || stdout.trim()).replace(ansiEscape, "").split("\n").at(-1) ?? "",
        });

        return new ToolError(`Couldn't update ${id}.${reason ? ` ${reason}` : ""}`);
      }),
      Effect.flatMap(() => attempt(() => listTools(probe))),
    ),
  );
}

export function listTools(probe: ToolProbe = {}): Promise<ReadonlyArray<LocalTool>> {
  const environment = probe.environment ?? process.env;
  const request = probe.fetch ?? fetch;
  const tools = [
    { id: "git", category: "git" },
    { id: "gh", category: "forge" },
    { id: "glab", category: "forge" },
    { id: "tea", category: "forge" },
    { id: "fj", category: "forge" },
    { id: "codex", category: "harness" },
    { id: "claude", category: "harness" },
    { id: "opencode", category: "harness" },
    { id: "amp", category: "harness" },
    { id: "pi", category: "harness" },
    { id: "omp", category: "harness" },
  ] as const;

  return runPromise(
    Effect.forEach(
      tools,
      (tool) =>
        attempt(() =>
          execute(tool.id, tool.id === "fj" ? ["version"] : ["--version"], {
            cwd: tmpdir(),
            timeout: 5000,
            maxBuffer: 64 * 1024,
            encoding: "utf8",
            env: toolEnvironment(environment),
          }),
        ).pipe(
          Effect.match({
            onSuccess: ({ stdout }): LocalTool => ({
              ...tool,
              status: "installed",
              version:
                tool.id === "fj"
                  ? (stdout.split("\n").find((line) => line.startsWith("fj ")) ?? null)
                  : (stdout.replace(ansiEscape, "").trim().split("\n")[0] ?? null),
              latestVersion: null,
            }),
            onFailure: (cause): LocalTool => ({
              ...tool,
              status: hasErrorCode(cause, "ENOENT") ? "missing" : "error",
              version: null,
              latestVersion: null,
            }),
          }),
          Effect.flatMap((probed) => {
            const release = harnessReleases[probed.id];

            return release && probed.status === "installed"
              ? latestRelease(release.packageName, environment, request).pipe(
                  Effect.map((latestVersion) => ({ ...probed, latestVersion })),
                )
              : Effect.succeed(probed);
          }),
        ),
      { concurrency: "unbounded" },
    ),
  );
}

const GitHubRepository = Schema.Struct({
  name: Schema.String,
  full_name: Schema.String,
  html_url: Schema.String,
  owner: Schema.Struct({ login: Schema.String, avatar_url: Schema.NullOr(Schema.String) }),
});

type GitHubRepository = typeof GitHubRepository.Type;

const GitLabRepository = Schema.Struct({
  name: Schema.String,
  path_with_namespace: Schema.String,
  web_url: Schema.String,
  namespace: Schema.Struct({ full_path: Schema.String, avatar_url: Schema.NullOr(Schema.String) }),
});

type GitLabRepository = typeof GitLabRepository.Type;

function forgeApi<A, I>(
  schema: Schema.Codec<A, I>,
  provider: "github" | "gitlab",
  hostname: string,
  endpoint: string,
  timeout = 25000,
): Effect.Effect<A, ToolError | Schema.SchemaError> {
  const cli = provider === "github" ? "gh" : "glab";

  return Effect.tryPromise({
    try: async () => {
      const { stdout } = await execute(
        cli,
        ["api", "--hostname", hostname, "--method", "GET", endpoint],
        {
          encoding: "utf8",
          timeout,
          maxBuffer: 8 * 1024 * 1024,
          env: { ...process.env, GH_PROMPT_DISABLED: "1", GLAB_CHECK_UPDATE: "false" },
        },
      );

      return JSON.parse(stdout);
    },
    catch: (cause) =>
      new ToolError(
        hasErrorCode(cause, "ENOENT")
          ? `${cli} isn't installed. Check Settings or use a Git URL.`
          : provider === "github" && isSystemError(cause) && cause.code === 4
            ? `Sign in with gh auth login to browse your repositories on ${hostname}.`
            : `Couldn't reach ${hostname}. Check your connection and authenticate with ${cli} auth login.`,
      ),
  }).pipe(Effect.flatMap(Schema.decodeUnknownEffect(schema)));
}

function githubRepository(repository: GitHubRepository): ForgeRepository {
  return {
    name: repository.name,
    fullName: repository.full_name,
    url: repository.html_url,
    owner: repository.owner.login,
    avatarUrl: repository.owner.avatar_url,
  };
}

function gitlabRepository(repository: GitLabRepository, hostname: string): ForgeRepository {
  const avatar = repository.namespace.avatar_url;

  return {
    name: repository.name,
    fullName: repository.path_with_namespace,
    url: repository.web_url,
    owner: repository.namespace.full_path,
    avatarUrl: avatar ? new URL(avatar, `https://${hostname}`).href : null,
  };
}

export function listForgeRepositories(query: ForgeQuery): Promise<ForgePage> {
  if (query.provider === "gitea" || query.provider === "forgejo")
    return runPromise(listGiteaRepositories(query.provider, query));

  const { provider, hostname, page } = query;
  const listing =
    provider === "github"
      ? Effect.all(
          [
            forgeApi(Schema.Struct({ login: Schema.String }), provider, hostname, "user"),
            forgeApi(
              Schema.Array(GitHubRepository),
              provider,
              hostname,
              `user/repos?affiliation=owner,collaborator,organization_member&sort=updated&per_page=100&page=${page}`,
            ),
          ],
          { concurrency: "unbounded" },
        ).pipe(
          Effect.map(([user, rows]) => ({
            account: user.login,
            repositories: rows.map(githubRepository),
          })),
        )
      : Effect.all(
          [
            forgeApi(Schema.Struct({ username: Schema.String }), provider, hostname, "user"),
            forgeApi(
              Schema.Array(GitLabRepository),
              provider,
              hostname,
              `projects?membership=true&simple=true&order_by=last_activity_at&per_page=100&page=${page}`,
            ),
          ],
          { concurrency: "unbounded" },
        ).pipe(
          Effect.map(([user, rows]) => ({
            account: user.username,
            repositories: rows.map((row) => gitlabRepository(row, hostname)),
          })),
        );

  return runPromise(
    listing.pipe(
      Effect.map(({ account, repositories }) => ({
        account,
        repositories,
        nextPage: repositories.length === 100 ? page + 1 : null,
      })),
    ),
  );
}

export function repositoryFromForge(provider: ForgeProvider, url: URL): Promise<ForgeRepository> {
  if (provider === "gitea" || provider === "forgejo")
    return runPromise(repositoryFromGitea(provider, url));

  const fullName = url.pathname
    .replace(/^\//, "")
    .replace(/\.git\/?$/, "")
    .replace(/\/$/, "");

  return runPromise(
    provider === "github"
      ? forgeApi(GitHubRepository, provider, url.hostname, `repos/${fullName}`, 1500).pipe(
          Effect.map(githubRepository),
        )
      : forgeApi(
          GitLabRepository,
          provider,
          url.hostname,
          `projects/${encodeURIComponent(fullName)}`,
          1500,
        ).pipe(Effect.map((repository) => gitlabRepository(repository, url.hostname))),
  );
}

const isHostname = Schema.is(ForgeHostname);

const CliOutput = Schema.Struct({ stdout: Schema.String, stderr: Schema.String });

const cliOutput = Schema.decodeUnknownOption(CliOutput);

type AuthStatus =
  | { type: "missing" }
  | { type: "unavailable" }
  | { type: "output"; stdout: string; stderr: string };

const timedOut = Schema.is(Schema.Struct({ killed: Schema.Literal(true) }));

function authStatus(
  cli: "gh" | "glab" | "tea" | "fj",
  args: ReadonlyArray<string>,
  timeout: number,
): Effect.Effect<AuthStatus> {
  return attempt(() =>
    execute(cli, args, {
      encoding: "utf8",
      timeout,
      maxBuffer: 1024 * 1024,
      cwd: tmpdir(),
      env: { ...process.env, GH_PROMPT_DISABLED: "1", GLAB_CHECK_UPDATE: "false", NO_COLOR: "1" },
    }),
  ).pipe(
    Effect.map(({ stdout, stderr }): AuthStatus => ({ type: "output", stdout, stderr })),
    Effect.catch((cause) =>
      Effect.succeed<AuthStatus>(
        hasErrorCode(cause, "ENOENT")
          ? { type: "missing" }
          : timedOut(cause)
            ? { type: "unavailable" }
            : Option.match(cliOutput(cause), {
                onNone: () => ({ type: "unavailable" }),
                onSome: (output) => ({ type: "output", ...output }),
              }),
      ),
    ),
  );
}

const GitHubAuthStatus = Schema.fromJsonString(
  Schema.Struct({
    hosts: Schema.Record(
      Schema.String,
      Schema.Array(
        Schema.Struct({
          state: Schema.String,
          active: Schema.Boolean,
          login: Schema.optional(Schema.String),
        }),
      ),
    ),
  }),
);

function githubSignIns(stdout: string): Option.Option<ReadonlyArray<ForgeSignIn>> {
  return Schema.decodeUnknownOption(GitHubAuthStatus)(stdout).pipe(
    Option.map(({ hosts }) =>
      Object.entries(hosts).flatMap(([host, accounts]): ReadonlyArray<ForgeSignIn> => {
        const hostname = host.toLowerCase();
        const account = accounts.find((item) => item.active) ?? accounts[0];

        return account && isHostname(hostname)
          ? [{ hostname, login: account.state === "success" ? (account.login ?? null) : null }]
          : [];
      }),
    ),
  );
}

const ansiEscape = new RegExp(String.raw`\u001b\[[0-9;]*m`, "g");

function gitlabSignIns(output: string): Option.Option<ReadonlyArray<ForgeSignIn>> {
  const text = output.replace(ansiEscape, "");
  const hosts: Array<{ hostname: string; login: string | null; token: boolean }> = [];
  let current: (typeof hosts)[number] | undefined;

  for (const line of text.split("\n")) {
    if (!/^\s/.test(line)) {
      const hostname = line.trim().toLowerCase();
      current = isHostname(hostname) ? { hostname, login: null, token: true } : undefined;

      if (current) hosts.push(current);
    } else if (current) {
      const login = / Logged in to (\S+) as (\S+) \(/.exec(line);

      if (login?.[1] === current.hostname) current.login = login[2] ?? null;
      if (line.includes("No token found")) current.token = false;
    }
  }

  if (hosts.length === 0 && !text.includes("no GitLab instances have been authenticated"))
    return Option.none();

  return Option.some(
    hosts.filter((host) => host.token).map(({ hostname, login }) => ({ hostname, login })),
  );
}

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

function forgeStatusFrom(
  provider: ForgeProvider,
  status: AuthStatus,
  read: (output: { stdout: string; stderr: string }) => Option.Option<ReadonlyArray<ForgeSignIn>>,
): ForgeStatus {
  if (status.type !== "output") return { provider, cli: status.type, signIns: [] };

  return Option.match(read(status), {
    onNone: () => ({ provider, cli: "unavailable", signIns: [] }),
    onSome: (signIns) => ({ provider, cli: "installed", signIns }),
  });
}

export function forgeStatus(provider: ForgeProvider): Promise<ForgeStatus> {
  if (provider === "gitea" || provider === "forgejo") return runPromise(giteaStatus(provider));

  if (provider === "github")
    return runPromise(
      authStatus("gh", ["auth", "status", "--json", "hosts"], 15000).pipe(
        Effect.map((status) =>
          forgeStatusFrom(provider, status, ({ stdout }) => githubSignIns(stdout)),
        ),
      ),
    );

  const glabStatus = (args: ReadonlyArray<string>) => authStatus("glab", args, 45000);

  return runPromise(
    glabStatus(["auth", "status", "--all"]).pipe(
      Effect.flatMap((status) =>
        status.type === "output" && status.stderr.includes("unknown flag: --all")
          ? glabStatus(["auth", "status"])
          : Effect.succeed(status),
      ),
      Effect.map((status) =>
        forgeStatusFrom(provider, status, ({ stdout, stderr }) =>
          gitlabSignIns(`${stdout}\n${stderr}`),
        ),
      ),
    ),
  );
}

type GiteaProvider = "gitea" | "forgejo";

type GiteaLogin = {
  cli: "tea" | "fj";
  selector: string;
  url: URL;
  hostname: string;
  login: string | null;
  default: boolean;
};

const TeaLogins = Schema.fromJsonString(
  Schema.Array(
    Schema.Struct({
      name: Schema.String,
      url: Schema.String,
      user: Schema.String,
      default: Schema.String,
    }),
  ),
);

const parseGiteaUrl = Option.liftThrowable((input: string) => new URL(input));

function giteaUrl(input: string): Option.Option<URL> {
  return parseGiteaUrl(input).pipe(
    Option.filter(
      (url) =>
        ["http:", "https:"].includes(url.protocol) &&
        isHostname(url.hostname) &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash,
    ),
  );
}

function teaLogins(stdout: string): Option.Option<ReadonlyArray<GiteaLogin>> {
  return Schema.decodeUnknownOption(TeaLogins)(stdout).pipe(
    Option.map((rows) =>
      rows.flatMap((row) =>
        Option.match(giteaUrl(row.url), {
          onNone: () => [],
          onSome: (url): GiteaLogin[] => [
            {
              cli: "tea",
              selector: row.name,
              url,
              hostname: url.hostname,
              login: row.user || null,
              default: row.default === "true",
            },
          ],
        }),
      ),
    ),
  );
}

function fjLogins(stdout: string, stderr: string): Option.Option<ReadonlyArray<GiteaLogin>> {
  const rows = stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && line !== "Could not find keys file. Creating a new file.");

  const logins: GiteaLogin[] = [];

  if (rows.length === 0 && !`${stdout}\n${stderr}`.includes("No logins.")) return Option.none();

  for (const selector of rows) {
    const parsed = giteaUrl(`https://${selector}`);

    if (Option.isNone(parsed) || parsed.value.pathname !== "/") return Option.none();
    const url = parsed.value;
    logins.push({
      cli: "fj",
      selector,
      url,
      hostname: url.hostname,
      login: null,
      default: false,
    });
  }

  return Option.some(logins);
}

function giteaLogins(provider: GiteaProvider, timeout = 15000) {
  const cli = provider === "gitea" ? "tea" : "fj";
  const args = provider === "gitea" ? ["logins", "list", "--output", "json"] : ["auth", "list"];

  return authStatus(cli, args, timeout).pipe(
    Effect.map((report): { cli: ForgeStatus["cli"]; logins: ReadonlyArray<GiteaLogin> } => {
      if (report.type !== "output") return { cli: report.type, logins: [] };

      const parsed =
        provider === "gitea" ? teaLogins(report.stdout) : fjLogins(report.stdout, report.stderr);

      if (Option.isNone(parsed)) return { cli: "unavailable", logins: [] };

      const selected = new Map<string, GiteaLogin>();

      for (const login of parsed.value) {
        const current = selected.get(login.hostname);

        if (!current || (login.default && !current.default)) selected.set(login.hostname, login);
      }

      return { cli: "installed", logins: [...selected.values()] };
    }),
  );
}

function selectedGiteaLogin(provider: GiteaProvider, hostname: string, timeout = 15000) {
  return giteaLogins(provider, timeout).pipe(
    Effect.flatMap(({ logins }) => {
      const login = logins.find((item) => item.hostname === hostname);

      return login
        ? Effect.succeed(login)
        : Effect.fail(
            new ToolError(
              `Sign in to ${hostname} with ${provider === "gitea" ? "tea login add" : `fj --host ${hostname} auth login`}, then refresh Forges.`,
            ),
          );
    }),
  );
}

function giteaCommand(login: GiteaLogin, args: ReadonlyArray<string>, timeout = 25000) {
  return Effect.tryPromise({
    try: () =>
      execute(login.cli, args, {
        cwd: tmpdir(),
        encoding: "utf8",
        timeout,
        maxBuffer: 8 * 1024 * 1024,
        env: { ...process.env, NO_COLOR: "1", GH_PROMPT_DISABLED: "1", GIT_TERMINAL_PROMPT: "0" },
      }),
    catch: () =>
      new ToolError(
        `Couldn't read ${login.hostname}. Check your connection and sign in with ${
          login.cli === "tea" ? "tea login add" : "fj auth login"
        }.`,
      ),
  }).pipe(Effect.map(({ stdout }) => stdout));
}

function teaApi<A, I>(
  schema: Schema.Codec<A, I>,
  login: GiteaLogin,
  endpoint: string,
  timeout = 25000,
) {
  return giteaCommand(
    login,
    ["api", "--login", login.selector, "--method", "GET", "--output", "-", endpoint],
    timeout,
  ).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(schema))),
    Effect.mapError(
      () =>
        new ToolError(
          `Couldn't read ${login.hostname}. Update tea and check its sign-in with tea login add.`,
        ),
    ),
  );
}

const withoutFluentIsolation = (output: string) => output.replace(/[\u2068\u2069]/g, "");

function fjAccount(login: GiteaLogin) {
  return giteaCommand(
    login,
    ["--style", "minimal", "--host", login.selector, "whoami"],
    15000,
  ).pipe(
    Effect.flatMap((stdout) => {
      const account = /^currently signed into ([^\s@]+)@/m.exec(
        withoutFluentIsolation(stdout),
      )?.[1];

      return account
        ? Effect.succeed(account)
        : Effect.fail(new ToolError(`Couldn't verify your fj sign-in on ${login.hostname}.`));
    }),
  );
}

function giteaStatus(provider: GiteaProvider): Effect.Effect<ForgeStatus> {
  return giteaLogins(provider).pipe(
    Effect.flatMap(({ cli, logins }) =>
      Effect.forEach(
        logins,
        (login) =>
          (login.cli === "tea"
            ? Effect.succeed(login.login)
            : fjAccount(login).pipe(Effect.option, Effect.map(Option.getOrNull))
          ).pipe(Effect.map((account) => ({ hostname: login.hostname, login: account }))),
        { concurrency: "unbounded" },
      ).pipe(Effect.map((signIns) => ({ provider, cli, signIns }))),
    ),
  );
}

function listGiteaRepositories(provider: GiteaProvider, { hostname, page }: ForgeQuery) {
  return selectedGiteaLogin(provider, hostname).pipe(
    Effect.flatMap((login) =>
      login.cli === "tea"
        ? Effect.all(
            [
              teaApi(Schema.Struct({ login: Schema.String }), login, "user"),
              teaApi(Schema.Array(GitHubRepository), login, `user/repos?page=${page}&limit=100`),
            ],
            { concurrency: "unbounded" },
          ).pipe(
            Effect.map(([user, rows]): ForgePage => ({
              account: user.login,
              repositories: rows.map(githubRepository),
              nextPage: rows.length === 100 ? page + 1 : null,
            })),
          )
        : Effect.all(
            [
              fjAccount(login),
              giteaCommand(login, [
                "--style",
                "minimal",
                "--host",
                login.selector,
                "user",
                "repos",
                "--page",
                String(page),
              ]),
            ],
            { concurrency: "unbounded" },
          ).pipe(
            Effect.flatMap(([account, stdout]) => {
              const output = withoutFluentIsolation(stdout);
              const names = [...output.matchAll(/^- ([^/\s]+\/[^/\s]+)\r?$/gm)].map(
                (row) => row[1]!,
              );

              if (names.length === 0 && !output.includes("You do not own any repos"))
                return Effect.fail(
                  new ToolError(`Couldn't read fj repositories on ${hostname}. Update fj.`),
                );

              return Effect.succeed<ForgePage>({
                account,
                repositories: names.map((fullName) => {
                  const [owner, name] = fullName.split("/");

                  return {
                    fullName,
                    owner: owner!,
                    name: name!,
                    url: new URL(fullName.split("/").map(encodeURIComponent).join("/"), login.url)
                      .href,
                    avatarUrl: null,
                  };
                }),
                nextPage: names.length === 50 ? page + 1 : null,
              });
            }),
          ),
    ),
  );
}

function giteaSlug(login: GiteaLogin, url: URL) {
  const basePath = login.url.pathname.replace(/\/$/, "");
  const path = url.pathname
    .slice(basePath.length)
    .replace(/^\//, "")
    .replace(/\.git\/?$/, "")
    .replace(/\/$/, "");

  const parts = path.split("/").map(decodeURIComponent);

  if (
    url.origin !== login.url.origin ||
    !url.pathname.startsWith(`${basePath}/`) ||
    parts.length !== 2 ||
    parts.some((part) => !part || /[\s/]/.test(part))
  )
    throw new ToolError("Select a repository from the signed-in Gitea or Forgejo instance.");

  return parts.join("/");
}

function repositoryFromGitea(provider: GiteaProvider, url: URL) {
  return selectedGiteaLogin(provider, url.hostname, 1500).pipe(
    Effect.flatMap((login) =>
      Effect.try({
        try: () => giteaSlug(login, url),
        catch: () => new ToolError("Couldn't read this Gitea or Forgejo repository."),
      }).pipe(
        Effect.flatMap((fullName) =>
          login.cli === "tea"
            ? teaApi(
                GitHubRepository,
                login,
                `repos/${fullName.split("/").map(encodeURIComponent).join("/")}`,
                1500,
              ).pipe(Effect.map(githubRepository))
            : giteaCommand(login, ["--host", login.selector, "repo", "view", fullName], 1500).pipe(
                Effect.map((): ForgeRepository => ({
                  fullName,
                  name: fullName.split("/")[1]!,
                  owner: fullName.split("/")[0]!,
                  url: url.href,
                  avatarUrl: null,
                })),
              ),
        ),
      ),
    ),
  );
}

export function giteaCloneCommand(provider: GiteaProvider, url: URL, destination: string) {
  return runPromise(
    selectedGiteaLogin(provider, url.hostname).pipe(
      Effect.flatMap((login) =>
        Effect.try({
          try: () => ({
            cli: login.cli,
            args:
              login.cli === "tea"
                ? ["clone", "--login", login.selector, "--", giteaSlug(login, url), destination]
                : [
                    "--host",
                    login.selector,
                    "repo",
                    "clone",
                    "--",
                    giteaSlug(login, url),
                    destination,
                  ],
          }),
          catch: () =>
            new ToolError("Select a repository from the signed-in Gitea or Forgejo instance."),
        }),
      ),
    ),
  );
}
