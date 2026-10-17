/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import type { AgentAccount, AgentAccountUsage } from "@chef/domain";

import {
  formatReset,
  headlineWindows,
  measuredSubscriptions,
  tightestWindow,
} from "../src/renderer/widgets/subscription-quota/model/quota";

function account(id: string, name: string): AgentAccount {
  return { id, harnessId: "claude", name, enabled: true, configDirectory: null };
}

function usage(
  agentAccountId: string,
  windows: Array<[id: string, utilization: number | null]>,
  status: AgentAccountUsage["status"] = "available",
): AgentAccountUsage {
  return {
    agentAccountId,
    status,
    subscriptionType: "max",
    windows: windows.map(([id, utilization]) => ({
      id,
      label: id,
      utilization,
      resetsAt: null,
    })),
    message: null,
  };
}

const work = account("00000000-0000-4000-8000-000000000001", "Work");
const personal = account("00000000-0000-4000-8000-000000000002", "Personal");
const codex = account("00000000-0000-4000-8000-000000000003", "Codex");

describe("subscription quota", () => {
  test("headlines the session and weekly limits ahead of model-scoped ones", () => {
    const windows = headlineWindows(
      usage(work.id, [
        ["model_0", 90],
        ["seven_day", 40],
        ["five_hour", 10],
      ]),
    );

    expect(windows.map((window) => window.id)).toEqual(["five_hour", "seven_day"]);
  });

  test("falls back to measured windows when the usual limits are missing", () => {
    const windows = headlineWindows(
      usage(work.id, [
        ["five_hour", null],
        ["seven_day_opus", 30],
      ]),
    );

    expect(windows.map((window) => window.id)).toEqual(["seven_day_opus"]);
  });

  test("rotates only through subscriptions that report a quota", () => {
    const quotas = [
      { account: work, usage: usage(work.id, [["five_hour", 20]]), error: undefined },
      { account: codex, usage: usage(codex.id, [], "not-applicable"), error: undefined },
      { account: personal, usage: undefined, error: "The request failed." },
    ];

    expect(measuredSubscriptions(quotas).map(({ account }) => account.name)).toEqual(["Work"]);
  });

  test("finds the window closest to its limit across subscriptions", () => {
    const tightest = tightestWindow([
      {
        account: work,
        usage: usage(work.id, [
          ["five_hour", 20],
          ["seven_day", 55],
        ]),
        error: undefined,
      },
      { account: personal, usage: usage(personal.id, [["five_hour", 81]]), error: undefined },
    ]);

    expect(tightest?.account.name).toBe("Personal");
    expect(tightest?.window.utilization).toBe(81);
  });

  test("describes reset times relative to now", () => {
    const now = Date.parse("2026-10-17T10:00:00Z");

    expect(formatReset(null, now)).toBeNull();
    expect(formatReset("2026-10-17T09:59:00Z", now)).toBe("Resetting now");
    expect(formatReset("2026-10-17T10:00:20Z", now)).toBe("Resets in 1m");
    expect(formatReset("2026-10-17T12:14:00Z", now)).toBe("Resets in 2h 14m");
    expect(formatReset("2026-10-17T13:00:00Z", now)).toBe("Resets in 3h");
    expect(formatReset("2026-10-20T10:00:00Z", now)).toMatch(/^Resets [A-Z][a-z]{2} /);
  });
});
