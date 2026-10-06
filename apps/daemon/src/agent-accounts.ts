import { execFile } from "node:child_process";
import { delimiter } from "node:path";
import { promisify } from "node:util";

import type { Database } from "@chef/database";
import type { AgentAccount, AgentAccountStatus } from "@chef/domain";
import { Effect, Match, Option, Schema } from "effect";

import { attempt, runPromise } from "./errors";
import { discoverHarnesses, installationDirectories } from "./harnesses";

const execute = promisify(execFile);

const Authentication = Schema.Struct({
  loggedIn: Schema.Boolean,
  authMethod: Schema.optional(Schema.NullOr(Schema.String)),
  email: Schema.optional(Schema.NullOr(Schema.String)),
});

const AuthFailureOutput = Schema.Struct({ stdout: Schema.String });

export class AgentAccountError extends Error {
  readonly field = "account";
}

export interface ResolvedAgentAccount {
  account: AgentAccount;
  executable: string;
  environment: Readonly<Record<string, string | undefined>>;
}

function loginCommand(
  executable: string,
  environment: Readonly<Record<string, string | undefined>>,
): string {
  const selectors = [
    "CLAUDE_CONFIG_DIR",
    "ANTHROPIC_CONFIG_DIR",
    "CLAUDE_SECURESTORAGE_CONFIG_DIR",
  ] as const;

  if (process.platform === "win32") {
    const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;
    const script = [
      ...selectors.map((key) =>
        environment[key] === undefined
          ? `Remove-Item -LiteralPath ${quote(`Env:${key}`)} -ErrorAction SilentlyContinue`
          : `$env:${key} = ${quote(environment[key])}`,
      ),
      `& ${quote(executable)} ${quote("auth")} ${quote("login")}`,
      "exit $LASTEXITCODE",
    ].join("; ");

    return `& ${["powershell.exe", "-NoProfile", "-Command", script].map(quote).join(" ")}`;
  }

  const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;
  const args = [
    "/usr/bin/env",
    ...selectors.flatMap((key) => (environment[key] === undefined ? ["-u", key] : [])),
    ...selectors.flatMap((key) =>
      environment[key] === undefined ? [] : [`${key}=${environment[key]}`],
    ),
    executable,
    "auth",
    "login",
  ];

  return args.map(quote).join(" ");
}

/** Native overrides win over any unrelated OAuth identity reported by the CLI. */
function environmentAuthKind(
  environment: Readonly<Record<string, string | undefined>>,
): AgentAccountStatus["authKind"] | undefined {
  if (
    ["CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY"].some(
      (key) => environment[key] === "1" || environment[key] === "true",
    ) ||
    Boolean(environment.ANTHROPIC_AUTH_TOKEN)
  )
    return "other";

  if (environment.ANTHROPIC_API_KEY) return "api-key";

  return undefined;
}

/** Resolves only persisted native defaults; an account is never silently substituted. */
export class AgentAccountManager {
  constructor(private readonly database: Database) {}

  private async account(id: string): Promise<AgentAccount> {
    const account = (await this.database.snapshot()).agentAccounts.find((item) => item.id === id);

    if (!account) throw new AgentAccountError("This agent account no longer exists.");
    if (account.configDirectory !== null)
      throw new AgentAccountError("This build supports native default agent accounts only.");

    return account;
  }

  async resolve(id: string): Promise<ResolvedAgentAccount> {
    const environment = { ...process.env };
    const account = await this.account(id);
    const harness = (await discoverHarnesses([account.harnessId], environment))[0];

    if (!harness?.available || !harness.executable)
      throw new AgentAccountError(harness?.message ?? "This agent account is unavailable.");

    // Inherit native selectors exactly: absent stays absent and empty stays empty. No credential
    // files or default directories are read, copied, invented or changed by Chef.
    return { account, executable: harness.executable, environment };
  }

  async status(id: string): Promise<AgentAccountStatus> {
    const environment = { ...process.env };
    const account = await this.account(id);
    const harness = (await discoverHarnesses([account.harnessId], environment))[0];
    let authentication: AgentAccountStatus["authentication"] = "unknown";
    let authKind: AgentAccountStatus["authKind"] = "unknown";
    let identity: string | null = null;
    let message: AgentAccountStatus["message"] =
      harness?.message ?? "This agent account is unavailable.";

    const command =
      account.harnessId === "claude" && harness?.executable
        ? loginCommand(harness.executable, environment)
        : null;

    if (account.harnessId === "claude" && harness?.executable) {
      const override = environmentAuthKind(environment);
      const output = await runPromise(
        attempt(() =>
          execute(harness.executable!, ["auth", "status"], {
            env: {
              ...environment,
              PATH: installationDirectories(environment.PATH).join(delimiter),
              NO_COLOR: "1",
            },
            timeout: 10000,
            maxBuffer: 64 * 1024,
          }),
        ).pipe(
          Effect.map((result) => result.stdout),
          Effect.catchAll((cause) => {
            const failure = Schema.decodeUnknownOption(AuthFailureOutput)(cause);

            return Effect.succeed(Option.isSome(failure) ? failure.value.stdout : "");
          }),
        ),
      );

      const result = Schema.decodeUnknownOption(Schema.parseJson(Authentication))(output);

      if (Option.isSome(result)) {
        authentication = result.value.loggedIn ? "ready" : "required";
        authKind =
          result.value.loggedIn && result.value.authMethod === "claude.ai"
            ? "subscription"
            : result.value.loggedIn && result.value.authMethod === "api_key"
              ? "api-key"
              : "unknown";
      }

      authKind = override ?? authKind;

      if (authKind === "subscription" && Option.isSome(result))
        identity = result.value.email ?? null;

      message = Match.value(authentication).pipe(
        Match.when(
          "required",
          () =>
            "Native authentication is required. Use the login command or check native settings, then refresh accounts.",
        ),
        Match.when(
          "unknown",
          () => "Native authentication could not be verified. Billing unverified.",
        ),
        Match.orElse(() =>
          Match.value(authKind).pipe(
            Match.when("api-key", () => "API key authentication; API billing applies."),
            Match.when("subscription", () => null),
            Match.orElse(() => "Billing unverified."),
          ),
        ),
      );
    }

    return {
      agentAccountId: account.id,
      available: harness?.available ?? false,
      authentication,
      authKind,
      identity,
      version: harness?.version ?? null,
      message,
      loginCommand: command,
    };
  }
}
