import { tmpdir } from "node:os";

import { ForgeRepository, type ForgeStatus } from "@chef/domain";
import type { ForgePage, ForgeQuery } from "@chef/protocol";
import { Effect, Option, Schema } from "effect";

import { runPromise } from "../shared/errors";
import { GitHubRepository, githubRepository } from "./api";
import { isHostname, authStatus, ToolError, execute } from "./cli-tools";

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

export function giteaStatus(provider: GiteaProvider): Effect.Effect<ForgeStatus> {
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

export function listGiteaRepositories(provider: GiteaProvider, { hostname, page }: ForgeQuery) {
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

export function repositoryFromGitea(provider: GiteaProvider, url: URL) {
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
