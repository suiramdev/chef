/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import {
  defaultModelFallbacks,
  type AgentAccountProvider,
  type ProviderAccount,
  type ProviderUsageWindow,
} from "@chef/domain";

import { planLimit } from "../src/renderer/entities/agent-model";

const now = 1_800_000_000_000;
const later = now + 60 * 60_000;

const usage = (...windows: ProviderUsageWindow[]) => ({ windows, readAt: now });

const weekly = (change: Partial<ProviderUsageWindow> = {}): ProviderUsageWindow => ({
  label: "Weekly",
  usedPercent: 90,
  resetsAt: later,
  ...change,
});

const claude = (change: Partial<AgentAccountProvider>): AgentAccountProvider => ({
  id: "claude",
  name: "Claude",
  oauth: true,
  oauthLabel: null,
  apiKey: false,
  configured: true,
  authType: "oauth",
  source: null,
  signedIn: true,
  accounts: [],
  ...change,
});

const account = (change: Partial<ProviderAccount>): ProviderAccount => ({
  id: "00000000-0000-4000-8000-000000000001",
  name: "Personal",
  method: "oauth",
  plan: "Max",
  hint: null,
  state: "ready",
  usedUpUntil: null,
  billed: false,
  usage: null,
  ...change,
});

const limitOf = (change: Partial<AgentAccountProvider>, model = "claude/sonnet-5") =>
  planLimit(model, [claude(change)], defaultModelFallbacks, now);

test("a window close to its limit names the provider, the window and its reset time", () => {
  expect(limitOf({ usage: usage(weekly()) })).toEqual({
    reached: false,
    text: expect.stringMatching(/^Claude is close to its weekly limit\. Resets .*\d/),
  });
});

test("the provider's own status wins over the percentage", () => {
  expect(limitOf({ usage: usage(weekly({ status: "allowed" })) })).toBeUndefined();
  expect(limitOf({ usage: usage(weekly({ usedPercent: null, status: "reached" })) })?.reached).toBe(
    true,
  );
});

test("a reset window, another model's window and another provider give no notice", () => {
  expect(limitOf({ usage: usage(weekly({ resetsAt: now })) })).toBeUndefined();
  expect(limitOf({ usage: usage(weekly({ modelFamily: "opus" })) })).toBeUndefined();
  expect(limitOf({ usage: usage(weekly()) }, "openai/gpt")).toBeUndefined();
  expect(limitOf({})).toBeUndefined();
});

test("the notice is about the account Chef would use next", () => {
  const spent = account({ state: "used-up", usedUpUntil: later, usage: usage(weekly()) });
  const ready = account({ id: "00000000-0000-4000-8000-000000000002", name: "Work" });

  expect(limitOf({ accounts: [spent, ready] })).toBeUndefined();
  expect(limitOf({ accounts: [spent] })).toEqual({
    reached: true,
    text: expect.stringMatching(/^Claude reached its weekly limit\. Resets .*\d/),
  });
});
