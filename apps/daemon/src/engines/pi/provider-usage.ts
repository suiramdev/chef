import { limitStatus, type ProviderUsageWindow } from "@chef/domain";
import type { Credential } from "@earendil-works/pi-ai";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { Effect, Option, Schema } from "effect";
import { log } from "evlog";

import { attempt, runPromise } from "../../shared/errors";
import {
  type ProviderAccounts,
  type StoredProviderAccount,
  withProviderAccount,
} from "./provider-accounts";

const timeoutMs = 10_000;

type CredentialReader = (providerId: string) => Promise<Credential | undefined>;

const AnthropicWindow = Schema.Struct({
  utilization: Schema.Number,
  resets_at: Schema.NullOr(Schema.String),
});

const AnthropicUsage = Schema.Struct({
  five_hour: Schema.optional(Schema.NullOr(AnthropicWindow)),
  seven_day: Schema.optional(Schema.NullOr(AnthropicWindow)),
  seven_day_opus: Schema.optional(Schema.NullOr(AnthropicWindow)),
  seven_day_sonnet: Schema.optional(Schema.NullOr(AnthropicWindow)),
});

const AnthropicProfile = Schema.Struct({
  account: Schema.optional(Schema.Struct({ email: Schema.optional(Schema.NullOr(Schema.String)) })),
  organization: Schema.optional(
    Schema.Struct({ organization_type: Schema.optional(Schema.NullOr(Schema.String)) }),
  ),
});

const CodexWindow = Schema.Struct({
  used_percent: Schema.Number,
  limit_window_seconds: Schema.Number,
  reset_at: Schema.optional(Schema.NullOr(Schema.Number)),
});

const CodexUsage = Schema.Struct({
  email: Schema.optional(Schema.NullOr(Schema.String)),
  plan_type: Schema.optional(Schema.NullOr(Schema.String)),
  rate_limit: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        primary_window: Schema.optional(Schema.NullOr(CodexWindow)),
        secondary_window: Schema.optional(Schema.NullOr(CodexWindow)),
      }),
    ),
  ),
});

interface Report {
  readonly windows: ReadonlyArray<ProviderUsageWindow>;
  readonly plan?: string;
  readonly hint?: string;
}

async function read<S extends Schema.Top & { readonly DecodingServices: never }>(
  url: string,
  headers: Record<string, string>,
  schema: S,
): Promise<S["Type"] | undefined> {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });

  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  return Option.getOrUndefined(Schema.decodeUnknownOption(schema)(await response.json()));
}

const planName = (type: string | null | undefined): string | undefined => {
  const name = type?.replace(/^claude_/, "").replaceAll("_", " ");

  return name ? name.charAt(0).toUpperCase() + name.slice(1) : undefined;
};

async function anthropic(token: string): Promise<Report> {
  const headers = { Authorization: `Bearer ${token}`, "anthropic-beta": "oauth-2025-04-20" };
  const [usage, profile] = await Promise.all([
    read("https://api.anthropic.com/api/oauth/usage", headers, AnthropicUsage),
    read("https://api.anthropic.com/api/oauth/profile", headers, AnthropicProfile).catch(
      () => undefined,
    ),
  ]);

  const window = (
    label: string,
    value: typeof AnthropicWindow.Type | null | undefined,
    modelFamily?: string,
  ) =>
    value
      ? [
          {
            label,
            ...(modelFamily ? { modelFamily } : undefined),
            usedPercent: Math.round(value.utilization),
            resetsAt: value.resets_at === null ? null : Date.parse(value.resets_at) || null,
          },
        ]
      : [];

  return {
    windows: [
      ...window("5-hour", usage?.five_hour),
      ...window("Weekly", usage?.seven_day),
      ...window("Weekly (Opus)", usage?.seven_day_opus, "opus"),
      ...window("Weekly (Sonnet)", usage?.seven_day_sonnet, "sonnet"),
    ],
    plan: planName(profile?.organization?.organization_type),
    hint: profile?.account?.email ?? undefined,
  };
}

async function codex(token: string, accountId: string | undefined): Promise<Report> {
  const usage = await read(
    "https://chatgpt.com/backend-api/wham/usage",
    {
      Authorization: `Bearer ${token}`,
      ...(accountId ? { "chatgpt-account-id": accountId } : undefined),
    },
    CodexUsage,
  );

  const window = (value: typeof CodexWindow.Type | null | undefined) =>
    value
      ? [
          {
            label:
              value.limit_window_seconds >= 6 * 86_400
                ? "Weekly"
                : `${Math.max(1, Math.round(value.limit_window_seconds / 3_600))}-hour`,
            usedPercent: Math.round(value.used_percent),
            resetsAt: value.reset_at ? value.reset_at * 1000 : null,
          },
        ]
      : [];

  return {
    windows: [
      ...window(usage?.rate_limit?.primary_window),
      ...window(usage?.rate_limit?.secondary_window),
    ],
    plan: planName(usage?.plan_type),
    hint: usage?.email ?? undefined,
  };
}

const codexCredential = Schema.decodeUnknownOption(
  Schema.Struct({ accountId: Schema.optional(Schema.String) }),
);

async function report(
  runtime: ModelRuntime,
  account: StoredProviderAccount,
  credential: Credential | undefined,
): Promise<Report | null> {
  const token = (await runtime.getAuth(account.providerId))?.auth.apiKey;

  if (!token) return null;

  return account.providerId === "anthropic"
    ? anthropic(token)
    : codex(token, Option.getOrUndefined(codexCredential(credential))?.accountId);
}

async function refreshAccount(
  runtime: ModelRuntime,
  accounts: ProviderAccounts,
  account: StoredProviderAccount,
  credentialOf: CredentialReader,
): Promise<void> {
  const found = await withProviderAccount(
    { providerId: account.providerId, accountId: account.id },
    async () => report(runtime, account, await credentialOf(account.providerId)),
  );

  if (!found) return;

  await accounts.measured(account, found.windows);
  await accounts.save(account, {
    ...(found.plan ? { plan: found.plan } : undefined),
    ...(found.hint ? { hint: found.hint } : undefined),
    ...(account.limited &&
    found.windows.length > 0 &&
    found.windows.every((window) => limitStatus(window) !== "reached")
      ? { limited: false, limitedUntil: null }
      : undefined),
  });
}

const reporting: ReadonlySet<string> = new Set(["anthropic", "openai-codex"]);

export async function refreshProviderUsage(
  runtime: ModelRuntime,
  accounts: ProviderAccounts,
  credentialOf: CredentialReader,
): Promise<void> {
  await Promise.all(
    (await accounts.all())
      .filter(
        (account) =>
          account.type === "oauth" &&
          !account.paused &&
          !account.signedOut &&
          reporting.has(account.providerId),
      )
      .map((account) =>
        runPromise(
          attempt(() => refreshAccount(runtime, accounts, account, credentialOf)).pipe(
            Effect.catch((cause) =>
              Effect.sync(() =>
                log.warn({
                  action: "provider_usage_unavailable",
                  providerId: account.providerId,
                  accountId: account.id,
                  error: cause instanceof Error ? cause.message : "unknown",
                }),
              ),
            ),
          ),
        ),
      ),
  );
}
