import type { ForgeProvider, ForgeSignIn, ForgeStatus } from "@chef/domain";
import { Effect, Option, Schema } from "effect";

import { runPromise } from "../shared/errors";
import { isHostname, ansiEscape, type AuthStatus, authStatus } from "./cli-tools";
import { giteaStatus } from "./gitea";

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
