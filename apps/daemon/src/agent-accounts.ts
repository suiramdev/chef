import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, realpath, rmdir, stat } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { promisify } from "node:util";

import type { Database } from "@chef/database";
import { AgentAccount, type AgentAccountStatus } from "@chef/domain";
import { Effect, Either, Match, Option, Schema } from "effect";

import { probeCodex } from "./codex";
import { attempt, hasErrorCode, runPromise } from "./errors";
import { discoverHarnesses, installationDirectories, type DiscoveredHarness } from "./harnesses";

const execute = promisify(execFile);

const profileSelectors = [
  "CLAUDE_CONFIG_DIR",
  "ANTHROPIC_CONFIG_DIR",
  "CLAUDE_SECURESTORAGE_CONFIG_DIR",
] as const;

const providerSelectors = [
  "CLAUDE_CODE_USE_BEDROCK",
  "CLAUDE_CODE_USE_VERTEX",
  "CLAUDE_CODE_USE_FOUNDRY",
  "CLAUDE_CODE_USE_ANTHROPIC_AWS",
  "CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD",
  "CLAUDE_CODE_USE_MANTLE",
  "CLAUDE_CODE_USE_GATEWAY",
] as const;

const inheritedClaudeSources = [
  "CLAUDE_SECURESTORAGE_CONFIG_DIR",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "CLAUDE_CODE_OAUTH_TOKEN",
  "CLAUDE_CODE_OAUTH_REFRESH_TOKEN",
  "CLAUDE_CODE_OAUTH_SCOPES",
  "CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR",
  "CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR",
  "CLAUDE_CODE_GATEWAY_TOKEN_FILE_DESCRIPTOR",
  "CCR_OAUTH_TOKEN_FILE",
  "CLAUDE_BG_AUTH_SNAPSHOT_PATH",
  "CLAUDE_CODE_HOST_CREDS_FILE",
  "CLAUDE_CODE_HOST_AUTH_ENV_VAR",
  "CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST",
  "CLAUDE_CODE_SIMPLE",
  "ANTHROPIC_CUSTOM_HEADERS",
  "ANTHROPIC_AWS_API_KEY",
  "ANTHROPIC_FOUNDRY_API_KEY",
  "ANTHROPIC_FOUNDRY_AUTH_TOKEN",
  "AWS_BEARER_TOKEN_BEDROCK",
  "ANTHROPIC_BASE_URL",
  "ANTHROPIC_UNIX_SOCKET",
  "ANTHROPIC_AWS_BASE_URL",
  "ANTHROPIC_BEDROCK_BASE_URL",
  "ANTHROPIC_BEDROCK_MANTLE_BASE_URL",
  "ANTHROPIC_VERTEX_BASE_URL",
  "ANTHROPIC_FOUNDRY_BASE_URL",
  "ANTHROPIC_FOUNDRY_RESOURCE",
  "ANTHROPIC_GOOGLE_CLOUD_BASE_URL",
  ...providerSelectors,
  "ANTHROPIC_PROFILE",
  "ANTHROPIC_FEDERATION_RULE_ID",
  "ANTHROPIC_ORGANIZATION_ID",
  "ANTHROPIC_SERVICE_ACCOUNT_ID",
  "ANTHROPIC_WORKSPACE_ID",
  "ANTHROPIC_IDENTITY_TOKEN",
  "ANTHROPIC_IDENTITY_TOKEN_FILE",
  "CLAUDE_CODE_FEDERATION_CACHE_DIR",
] as const;

const nativeSourceKeys = new Set<string>([...profileSelectors, ...inheritedClaudeSources]);
const extraProfileSelectors = [...nativeSourceKeys];
const codexProfileSelectors = ["CODEX_HOME"] as const;
const codexSourceKeys = new Set<string>(codexProfileSelectors);
const nativeLoginArguments = { claude: ["auth", "login"], codex: ["login"] } as const;

function nativeSources(
  environment: NodeJS.ProcessEnv,
  keys: ReadonlySet<string> = nativeSourceKeys,
): NodeJS.ProcessEnv {
  if (process.platform !== "win32") return environment;

  const sources: NodeJS.ProcessEnv = {};

  // Match node:child_process: the lexicographically first case-insensitive entry wins.
  for (const key of Object.keys(environment).sort()) {
    const name = key.toUpperCase();

    if (keys.has(name) && !Object.hasOwn(sources, name)) sources[name] = environment[key];
  }

  return sources;
}

const missingProfileMessage =
  "This account's configuration directory is missing or was redirected. Restore it before continuing.";

const subscriptionRequiredMessage =
  "This profile uses a different authentication method. Sign in with a Claude subscription to use it.";

const Authentication = Schema.Struct({
  loggedIn: Schema.Boolean,
  authMethod: Schema.optional(Schema.NullOr(Schema.String)),
  email: Schema.optional(Schema.NullOr(Schema.String)),
  apiProvider: Schema.optional(Schema.String),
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
  extraProfile: boolean,
  harnessId: AgentAccount["harnessId"],
): string {
  const selectors =
    harnessId === "codex"
      ? codexProfileSelectors
      : extraProfile
        ? extraProfileSelectors
        : profileSelectors;

  const loginArguments = nativeLoginArguments[harnessId];

  if (process.platform === "win32") {
    const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;
    const script = [
      ...selectors.map((key) =>
        environment[key] === undefined
          ? `Remove-Item -LiteralPath ${quote(`Env:${key}`)} -ErrorAction SilentlyContinue`
          : `$env:${key} = ${quote(environment[key])}`,
      ),
      `& ${quote(executable)} ${loginArguments.map(quote).join(" ")}`,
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
    ...loginArguments,
  ];

  return args.map(quote).join(" ");
}

/** Matches the pinned native CLI's boolean parser, including casing and surrounding space. */
function nativeBoolean(value: string | undefined): boolean {
  const normalized = value?.trim().toLowerCase();

  return normalized === "1" || normalized === "true" || normalized === "yes" || normalized === "on";
}

/** Native overrides win over any unrelated OAuth identity reported by the CLI. */
function environmentAuthKind(
  environment: Readonly<Record<string, string | undefined>>,
): AgentAccountStatus["authKind"] | undefined {
  if (
    providerSelectors.some((key) => nativeBoolean(environment[key])) ||
    nativeBoolean(environment.CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST) ||
    Boolean(environment.ANTHROPIC_AUTH_TOKEN) ||
    Boolean(environment.ANTHROPIC_UNIX_SOCKET) ||
    Boolean(environment.CLAUDE_CODE_GATEWAY_TOKEN_FILE_DESCRIPTOR) ||
    Boolean(environment.CLAUDE_CODE_HOST_CREDS_FILE) ||
    Boolean(environment.CLAUDE_CODE_HOST_AUTH_ENV_VAR) ||
    (environment.ANTHROPIC_CUSTOM_HEADERS ?? "")
      .split(/\r?\n/)
      .some((header) =>
        ["authorization", "x-api-key", "host", "anthropic-workspace-id"].includes(
          header.slice(0, header.indexOf(":")).trim().toLowerCase(),
        ),
      )
  )
    return "other";

  if (environment.ANTHROPIC_API_KEY || environment.CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR)
    return "api-key";

  if (environment.ANTHROPIC_CUSTOM_HEADERS) return "unknown";
  return undefined;
}

/** Owns account metadata and process-local native profile routing, never credentials. */
export class AgentAccountManager {
  constructor(
    private readonly database: Database,
    private readonly dataDirectory: string,
  ) {}

  async create(harnessId: AgentAccount["harnessId"], name: string): Promise<string> {
    if (harnessId !== "claude")
      throw new AgentAccountError("Additional accounts currently support Claude Code only.");

    const validatedName = Schema.decodeUnknownOption(AgentAccount.fields.name)(name.trim());

    if (Option.isNone(validatedName))
      throw new AgentAccountError("Use a nonblank account name of at most 64 characters.");

    const id = randomUUID();
    const acquired: string[] = [];

    const root = join(this.dataDirectory, "agent-accounts");
    const database = this.database;

    return runPromise(
      Effect.gen(function* () {
        yield* attempt(() => mkdir(root, { recursive: true, mode: 0o700 }));
        const directory = join(yield* attempt(() => realpath(root)), id);
        yield* attempt(() => mkdir(directory, { mode: 0o700 }));
        acquired.push(directory);
        const anthropicDirectory = join(directory, "anthropic");
        yield* attempt(() => mkdir(anthropicDirectory, { mode: 0o700 }));
        acquired.push(anthropicDirectory);
        const account = yield* Schema.decodeUnknown(AgentAccount)({
          id,
          harnessId,
          name: validatedName.value,
          configDirectory: yield* attempt(() => realpath(directory)),
        });

        if (!(yield* attempt(() => database.createAgentAccount(account))))
          return yield* Effect.fail(
            new AgentAccountError("An account with this name already exists for Claude Code."),
          );

        return id;
      }).pipe(
        Effect.catchAll((cause) =>
          Effect.gen(function* () {
            // These are exclusively acquired directories, not native data. Remove only empty ones.
            for (const directory of acquired.reverse())
              yield* attempt(() => rmdir(directory)).pipe(
                Effect.catchAll((cleanupCause) =>
                  hasErrorCode(cleanupCause, "ENOTEMPTY") || hasErrorCode(cleanupCause, "ENOENT")
                    ? Effect.void
                    : Effect.fail(
                        new AggregateError(
                          [cause, cleanupCause],
                          "Account creation failed and its empty directory could not be released.",
                        ),
                      ),
                ),
              );

            return yield* Effect.fail(cause);
          }),
        ),
      ),
    );
  }

  async rename(id: string, name: string): Promise<void> {
    if (!(await this.database.renameAgentAccount(id, name.trim())))
      throw new AgentAccountError("This account is missing or its name is already in use.");
  }

  async remove(id: string): Promise<void> {
    if (!(await this.database.removeAgentAccount(id)))
      throw new AgentAccountError(
        "This account is a default profile or is used by a Thread and cannot be removed.",
      );
    // Native files and sign-in intentionally outlive the Chef registry row.
  }

  private async account(id: string): Promise<AgentAccount> {
    const account = (await this.database.snapshot()).agentAccounts.find((item) => item.id === id);

    if (!account) throw new AgentAccountError("This agent account no longer exists.");
    if (account.configDirectory !== null && account.harnessId !== "claude")
      throw new AgentAccountError("Additional accounts currently support Claude Code only.");

    return account;
  }

  private async environment(
    account: AgentAccount,
    inherited: NodeJS.ProcessEnv,
  ): Promise<NodeJS.ProcessEnv> {
    for (const key of Object.keys(inherited))
      if ((process.platform === "win32" ? key.toUpperCase() : key).startsWith("GIT_"))
        delete inherited[key];

    if (account.configDirectory === null) return inherited;

    const directory = account.configDirectory;
    const anthropicDirectory = join(directory, "anthropic");
    const intact = await Promise.all([
      realpath(directory),
      realpath(anthropicDirectory),
      stat(directory),
      stat(anthropicDirectory),
    ]).catch(() => null);

    if (
      !intact ||
      intact[0] !== directory ||
      intact[1] !== anthropicDirectory ||
      !intact[2].isDirectory() ||
      !intact[3].isDirectory()
    )
      throw new AgentAccountError(missingProfileMessage);

    for (const key of Object.keys(inherited)) {
      const name = process.platform === "win32" ? key.toUpperCase() : key;

      if (nativeSourceKeys.has(name)) delete inherited[key];
    }

    inherited.CLAUDE_CONFIG_DIR = directory;
    inherited.ANTHROPIC_CONFIG_DIR = anthropicDirectory;

    return inherited;
  }

  async resolve(id: string): Promise<ResolvedAgentAccount> {
    const inherited = { ...process.env };
    const account = await this.account(id);
    const environment = await this.environment(account, inherited);
    const harness = (await discoverHarnesses([account.harnessId], environment))[0];

    if (!harness?.available || !harness.executable)
      throw new AgentAccountError(harness?.message ?? "This agent account is unavailable.");

    if (account.configDirectory !== null) {
      const status = await this.inspect(account, environment, harness);

      if (status.authentication !== "ready" || status.authKind !== "subscription")
        throw new AgentAccountError(status.message ?? subscriptionRequiredMessage);
    }

    // Defaults retain selectors exactly; extra profiles use the same isolated environment for
    // their native probe, preparation, response and delegated children.
    return { account, executable: harness.executable, environment };
  }

  async status(id: string): Promise<AgentAccountStatus> {
    const inherited = { ...process.env };
    const account = await this.account(id);
    const prepared = await runPromise(
      attempt(() => this.environment(account, inherited)).pipe(Effect.either),
    );

    if (Either.isLeft(prepared)) {
      const cause = prepared.left;

      if (!(cause instanceof AgentAccountError)) throw cause;

      return {
        agentAccountId: account.id,
        available: false,
        authentication: "unknown",
        authKind: "unknown",
        identity: null,
        version: null,
        message: cause.message,
        loginCommand: null,
      };
    }

    const environment = prepared.right;

    const harness = (await discoverHarnesses([account.harnessId], environment))[0];

    return this.inspect(account, environment, harness);
  }

  private async inspect(
    account: AgentAccount,
    environment: NodeJS.ProcessEnv,
    harness: DiscoveredHarness | undefined,
  ): Promise<AgentAccountStatus> {
    const sources = nativeSources(
      environment,
      account.harnessId === "codex" ? codexSourceKeys : nativeSourceKeys,
    );

    let authentication: AgentAccountStatus["authentication"] = "unknown";
    let authKind: AgentAccountStatus["authKind"] = "unknown";
    let identity: string | null = null;
    let message: AgentAccountStatus["message"] =
      harness?.message ?? "This agent account is unavailable.";

    const command = harness?.executable
      ? loginCommand(
          harness.executable,
          sources,
          account.configDirectory !== null,
          account.harnessId,
        )
      : null;

    if (account.harnessId === "claude" && harness?.executable) {
      const override = environmentAuthKind(sources);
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

      const otherProvider =
        Option.isSome(result) &&
        result.value.apiProvider !== undefined &&
        result.value.apiProvider !== "firstParty";

      authKind = otherProvider ? "other" : (override ?? authKind);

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

      if (
        account.configDirectory !== null &&
        authentication === "ready" &&
        authKind !== "subscription"
      )
        message = subscriptionRequiredMessage;
    } else if (account.harnessId === "codex" && harness?.executable) {
      const result = await runPromise(
        attempt(() =>
          probeCodex(harness.executable!, {
            ...environment,
            PATH: installationDirectories(environment.PATH).join(delimiter),
          }),
        ).pipe(Effect.either),
      );

      if (Either.isRight(result)) {
        authentication = result.right.authentication;
        authKind = result.right.authKind;
        identity = result.right.identity;
        message = result.right.message;
      } else {
        message =
          result.left instanceof Error
            ? result.left.message
            : "Codex native authentication could not be verified. Check the CLI and retry.";
      }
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
