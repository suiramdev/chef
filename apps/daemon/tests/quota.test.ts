/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import { Option } from "effect";

import {
  copilotReport,
  decodeCopilotUsage,
  decodeKimiUsage,
  kimiReport,
} from "../src/engines/pi/provider-usage";
import { accountFailure, usageFromHeaders } from "../src/engines/pi/quota";

const now = 1_800_000_000_000;

const failure = (
  message: string,
  status?: number,
  headers: Readonly<Record<string, string>> = {},
) => accountFailure({ message, status, headers }, now);

describe("reading a provider's refusal", () => {
  test("a Claude plan limit gives the reset time from its headers", () => {
    expect(
      failure("429 rate_limit_error", 429, {
        "anthropic-ratelimit-unified-status": "rejected",
        "anthropic-ratelimit-unified-reset": "1800003600",
      }),
    ).toEqual({ kind: "limited", until: 1_800_003_600_000 });
  });

  test("a short throttle isn't a used-up quota", () => {
    expect(failure("429 rate limit", 429, { "retry-after": "20" })).toBeNull();
    expect(failure("529 overloaded_error", 529)).toBeNull();
  });

  test("a ChatGPT limit reads the wait from its message", () => {
    expect(
      failure("You have hit your ChatGPT usage limit (plus plan). Try again in ~90 min."),
    ).toEqual({ kind: "limited", until: now + 90 * 60_000 });
  });

  test("an exhausted API key has no reset time", () => {
    expect(failure("429 insufficient_quota: check your billing details", 429)).toEqual({
      kind: "limited",
      until: null,
    });
  });

  test("a revoked sign-in is told apart from a quota", () => {
    expect(failure("401 invalid x-api-key", 401)).toEqual({ kind: "rejected" });
  });
});

test("usage windows come from Claude and Codex response headers", () => {
  expect(
    usageFromHeaders({
      "anthropic-ratelimit-unified-5h-utilization": "0.35",
      "anthropic-ratelimit-unified-5h-reset": "1800003600",
      "x-codex-secondary-used-percent": "85",
      "x-codex-secondary-window-minutes": "10080",
    }),
  ).toEqual([
    { label: "5-hour", usedPercent: 35, resetsAt: 1_800_003_600_000 },
    { label: "Weekly", usedPercent: 85, resetsAt: null },
  ]);
});

test("a window without a utilization keeps its status, and an unknown window or status is ignored", () => {
  expect(
    usageFromHeaders({
      "anthropic-ratelimit-unified-7d_opus-status": "allowed_warning",
      "anthropic-ratelimit-unified-7d_opus-reset": "1800003600",
      "anthropic-ratelimit-unified-5h-status": "paused",
      "anthropic-ratelimit-unified-9y-status": "rejected",
      "anthropic-ratelimit-unified-9y-utilization": "1",
      "anthropic-ratelimit-unified-overage-status": "rejected",
    }),
  ).toEqual([
    {
      label: "Weekly (Opus)",
      modelFamily: "opus",
      usedPercent: null,
      resetsAt: 1_800_003_600_000,
      status: "warning",
    },
  ]);
});

const reset = "2027-01-01T00:00:00Z";
const resetsAt = Date.parse(reset);

test("a Copilot plan reports its monthly allowance, except when it is unlimited", () => {
  const copilot = (premium: Record<string, number | boolean>) =>
    copilotReport(
      Option.getOrUndefined(
        decodeCopilotUsage({
          copilot_plan: "individual_pro",
          quota_reset_date: reset,
          quota_snapshots: { premium_interactions: premium },
        }),
      ),
    );

  expect(copilot({ percent_remaining: 12.4, unlimited: false })).toMatchObject({
    windows: [{ label: "Monthly", usedPercent: 88, resetsAt }],
    plan: "Individual pro",
  });

  expect(copilot({ percent_remaining: 0, overage_permitted: true }).windows).toMatchObject([
    { usedPercent: 100, status: "warning" },
  ]);

  expect(copilot({ percent_remaining: 100, unlimited: true }).windows).toEqual([]);
  expect(copilotReport(undefined).windows).toEqual([]);
});

test("a Kimi plan reports its windows from counts sent as text, and an unknown window is ignored", () => {
  const detail = { limit: "200", remaining: "50", resetTime: reset };

  expect(
    kimiReport(
      Option.getOrUndefined(
        decodeKimiUsage({
          usage: { limit: "2048", used: "1024", resetTime: reset },
          limits: [
            { window: { duration: 300, timeUnit: "TIME_UNIT_MINUTE" }, detail },
            { window: { duration: 2, timeUnit: "TIME_UNIT_MOON" }, detail },
          ],
        }),
      ),
    ).windows,
  ).toEqual([
    { label: "5-hour", usedPercent: 75, resetsAt },
    { label: "Weekly", usedPercent: 50, resetsAt },
  ]);
});
