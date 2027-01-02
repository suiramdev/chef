import { limitStatus, type ProviderLimitStatus, type ProviderUsageWindow } from "@chef/domain";
import { Option, Schema } from "effect";

export type ResponseHeaders = Readonly<Record<string, string>>;

export interface ProviderFailure {
  readonly status: number | undefined;
  readonly headers: ResponseHeaders;
  readonly message: string;
}

export type AccountFailure =
  | { readonly kind: "limited"; readonly until: number | null }
  | { readonly kind: "rejected" };

const longWaitMs = 60_000;

const limitPattern =
  /usage.?limit|limit reached|insufficient_quota|quota exceeded|exceeded your (?:current )?quota|out of (?:budget|extra usage)|credit balance|insufficient (?:credits|balance|funds)|allowance reached|reached (?:your monthly|today's)/i;

const rejectedPattern =
  /OAuth refresh failed|invalid_grant|authentication_error|invalid (?:x-)?api.?key|incorrect api key|token (?:has )?(?:expired|been revoked)/i;

const number = (value: string | undefined): number | undefined => {
  const parsed = value === undefined || value.trim() === "" ? Number.NaN : Number(value);

  return Number.isFinite(parsed) ? parsed : undefined;
};

const epoch = (value: string | undefined): number | null => {
  const seconds = number(value);

  return seconds === undefined ? null : seconds * 1000;
};

export function windowLabel(minutes: number | undefined, fallback: string): string {
  if (minutes === undefined) return fallback;
  if (minutes >= 40_000) return "Monthly";
  if (minutes >= 10_000 && minutes <= 10_100) return "Weekly";
  if (minutes >= 1_440) return `${Math.round(minutes / 1_440)}-day`;

  return `${Math.max(1, Math.round(minutes / 60))}-hour`;
}

const decodeStatus = Schema.decodeUnknownOption(
  Schema.Literals(["allowed", "allowed_warning", "rejected"]),
);

const limitStatuses = {
  allowed: "allowed",
  allowed_warning: "warning",
  rejected: "reached",
} as const satisfies Record<string, ProviderLimitStatus>;

const claudeWindows = [
  { name: "5h", label: "5-hour" },
  { name: "7d", label: "Weekly" },
  { name: "7d_opus", label: "Weekly (Opus)", modelFamily: "opus" },
  { name: "7d_sonnet", label: "Weekly (Sonnet)", modelFamily: "sonnet" },
];

export function usageFromHeaders(headers: ResponseHeaders): ProviderUsageWindow[] {
  const windows: ProviderUsageWindow[] = [];

  for (const { name, ...window } of claudeWindows) {
    const used = number(headers[`anthropic-ratelimit-unified-${name}-utilization`]);
    const status = Option.getOrUndefined(
      decodeStatus(headers[`anthropic-ratelimit-unified-${name}-status`]),
    );

    if (used !== undefined || status)
      windows.push({
        ...window,
        usedPercent: used === undefined ? null : Math.round(used * 100),
        resetsAt: epoch(headers[`anthropic-ratelimit-unified-${name}-reset`]),
        ...(status ? { status: limitStatuses[status] } : undefined),
      });
  }

  for (const [name, label] of [
    ["primary", "5-hour"],
    ["secondary", "Weekly"],
  ] as const) {
    const used = number(headers[`x-codex-${name}-used-percent`]);

    if (used !== undefined)
      windows.push({
        label: windowLabel(number(headers[`x-codex-${name}-window-minutes`]), label),
        usedPercent: Math.round(used),
        resetsAt: epoch(headers[`x-codex-${name}-reset-at`]),
      });
  }

  return windows;
}

function retryAfter(headers: ResponseHeaders, now: number): number | null {
  const value = headers["retry-after"];

  if (!value) return null;
  const seconds = number(value);
  const at = seconds === undefined ? Date.parse(value) : now + seconds * 1000;

  return Number.isFinite(at) ? at : null;
}

function resetFrom({ headers, message }: ProviderFailure, now: number): number | null {
  const unified = epoch(headers["anthropic-ratelimit-unified-reset"]);

  if (unified !== null) return unified;

  const spent = usageFromHeaders(headers).filter((window) => limitStatus(window) === "reached");
  const resets = spent.flatMap(({ resetsAt }) => resetsAt ?? []);

  if (resets.length > 0) return Math.max(...resets);

  const wait =
    /(?:retry|try again|resets?) (?:in|after) ~?(\d+(?:\.\d+)?) ?(s|m|h)/i.exec(message) ??
    /requested (\d+)(s) retry delay/i.exec(message);

  if (wait) {
    const unit = { s: 1_000, m: 60_000, h: 3_600_000 }[wait[2]!.toLowerCase()] ?? 1_000;

    return now + Number(wait[1]) * unit;
  }

  return retryAfter(headers, now);
}

export function accountFailure(failure: ProviderFailure, now = Date.now()): AccountFailure | null {
  const { status, headers, message } = failure;
  const until = resetFrom(failure, now);
  const throttled = status === 429 || /\b429\b|rate.?limit/i.test(message);

  if (
    status === 402 ||
    limitPattern.test(message) ||
    (throttled &&
      (headers["anthropic-ratelimit-unified-status"] === "rejected" ||
        (until !== null && until - now > longWaitMs)))
  )
    return { kind: "limited", until: until !== null && until > now ? until : null };

  if (status === 401 || rejectedPattern.test(message)) return { kind: "rejected" };

  return null;
}
