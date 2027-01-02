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
import { windowLabel } from "./quota";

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

const CopilotUsage = Schema.Struct({
  login: Schema.optional(Schema.NullOr(Schema.String)),
  copilot_plan: Schema.optional(Schema.NullOr(Schema.String)),
  quota_reset_date: Schema.optional(Schema.NullOr(Schema.String)),
  quota_snapshots: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        premium_interactions: Schema.optional(
          Schema.NullOr(
            Schema.Struct({
              percent_remaining: Schema.optional(Schema.Number),
              unlimited: Schema.optional(Schema.Boolean),
              overage_permitted: Schema.optional(Schema.Boolean),
            }),
          ),
        ),
      }),
    ),
  ),
});

const KimiCount = Schema.optional(Schema.Union([Schema.Finite, Schema.FiniteFromString]));

const KimiDetail = Schema.Struct({
  limit: KimiCount,
  used: KimiCount,
  remaining: KimiCount,
  resetTime: Schema.optional(Schema.NullOr(Schema.String)),
});

const KimiUsage = Schema.Struct({
  usage: Schema.optional(Schema.NullOr(KimiDetail)),
  limits: Schema.optional(
    Schema.NullOr(
      Schema.Array(
        Schema.Struct({
          window: Schema.Struct({ duration: Schema.Finite, timeUnit: Schema.String }),
          detail: KimiDetail,
        }),
      ),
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

const time = (value: string | null | undefined): number | null =>
  value ? Date.parse(value) || null : null;

export function copilotReport(usage: typeof CopilotUsage.Type | undefined): Report {
  const premium = usage?.quota_snapshots?.premium_interactions;
  const left = premium?.unlimited ? undefined : premium?.percent_remaining;

  return {
    windows:
      left === undefined
        ? []
        : [
            {
              label: "Monthly",
              usedPercent: Math.round(100 - left),
              resetsAt: time(usage?.quota_reset_date),
              ...(left <= 0 && premium?.overage_permitted
                ? { status: "warning" as const }
                : undefined),
            },
          ],
    plan: planName(usage?.copilot_plan),
    hint: usage?.login ?? undefined,
  };
}

const kimiMinutes: Readonly<Record<string, number>> = {
  TIME_UNIT_MINUTE: 1,
  TIME_UNIT_HOUR: 60,
  TIME_UNIT_DAY: 1_440,
};

export function kimiReport(usage: typeof KimiUsage.Type | undefined): Report {
  const window = (label: string, detail: typeof KimiDetail.Type | null | undefined) => {
    const limit = detail?.limit ?? 0;
    const used =
      detail?.used ?? (detail?.remaining === undefined ? undefined : limit - detail.remaining);

    return limit > 0 && used !== undefined
      ? [
          {
            label,
            usedPercent: Math.round((used / limit) * 100),
            resetsAt: time(detail?.resetTime),
          },
        ]
      : [];
  };

  return {
    windows: [
      ...(usage?.limits ?? []).flatMap(({ window: { duration, timeUnit }, detail }) => {
        const unit = kimiMinutes[timeUnit];

        return unit === undefined ? [] : window(windowLabel(duration * unit, ""), detail);
      }),
      ...window("Weekly", usage?.usage),
    ],
  };
}

export const decodeCopilotUsage = Schema.decodeUnknownOption(CopilotUsage);

export const decodeKimiUsage = Schema.decodeUnknownOption(KimiUsage);

const copilotCredential = Schema.decodeUnknownOption(
  Schema.Struct({ refresh: Schema.String, enterpriseUrl: Schema.optional(Schema.String) }),
);

async function copilot(credential: Credential | undefined): Promise<Report | null> {
  const stored = Option.getOrUndefined(copilotCredential(credential));

  if (!stored) return null;

  const { refresh, enterpriseUrl } = stored;
  const host = enterpriseUrl
    ? new URL(enterpriseUrl.includes("://") ? enterpriseUrl : `https://${enterpriseUrl}`).hostname
    : "github.com";

  return copilotReport(
    await read(
      `https://api.${host}/copilot_internal/user`,
      { Authorization: `token ${refresh}`, Accept: "application/json" },
      CopilotUsage,
    ),
  );
}

const codexCredential = Schema.decodeUnknownOption(
  Schema.Struct({ accountId: Schema.optional(Schema.String) }),
);

async function report(
  runtime: ModelRuntime,
  account: StoredProviderAccount,
  credential: Credential | undefined,
): Promise<Report | null> {
  if (account.providerId === "github-copilot") return copilot(credential);

  const auth = (await runtime.getAuth(account.providerId))?.auth;
  const token = auth?.apiKey;

  if (account.providerId === "kimi-coding") {
    const authorization = token ? `Bearer ${token}` : auth?.headers?.Authorization;

    return authorization
      ? kimiReport(
          await read(
            "https://api.kimi.com/coding/v1/usages",
            { Authorization: authorization },
            KimiUsage,
          ),
        )
      : null;
  }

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

  await accounts.save(account, {
    ...(found.windows.length > 0
      ? { usage: { windows: found.windows, readAt: Date.now() } }
      : undefined),
    ...(found.plan ? { plan: found.plan } : undefined),
    ...(found.hint ? { hint: found.hint } : undefined),
    ...(account.limited &&
    found.windows.length > 0 &&
    found.windows.every((window) => limitStatus(window) !== "reached")
      ? { limited: false, limitedUntil: null }
      : undefined),
  });
}

const reporting: ReadonlySet<string> = new Set([
  "anthropic",
  "openai-codex",
  "github-copilot",
  "kimi-coding",
]);

const reports = ({ type, providerId, paused, signedOut }: StoredProviderAccount): boolean =>
  (type === "oauth" || providerId === "kimi-coding") &&
  !paused &&
  !signedOut &&
  reporting.has(providerId);

export async function refreshAccountUsage(
  runtime: ModelRuntime,
  accounts: ProviderAccounts,
  account: StoredProviderAccount,
  credentialOf: CredentialReader,
): Promise<void> {
  if (!reports(account)) return;

  await runPromise(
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
  );
}

export async function refreshProviderUsage(
  runtime: ModelRuntime,
  accounts: ProviderAccounts,
  credentialOf: CredentialReader,
): Promise<void> {
  await Promise.all(
    (await accounts.all()).map((account) =>
      refreshAccountUsage(runtime, accounts, account, credentialOf),
    ),
  );
}
