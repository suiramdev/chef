/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import type { RunLimit } from "@chef/domain";

import { withControlledClaude } from "./controlled-claude";

describe("Claude usage limits through the official SDK and controlled CLI", () => {
  test("reports a reached native window and supplied reset without changing a successful terminal outcome", async () => {
    const reports: RunLimit[] = [];
    await withControlledClaude(async (run) => {
      await run(
        {
          steps: [
            {
              type: "rate_limit_event",
              rate_limit_info: {
                status: "rejected",
                rateLimitType: "five_hour",
                resetsAt: 1_700_000_000,
                overageStatus: "allowed",
              },
            },
          ],
        },
        {
          onLimit: async (report) => {
            reports.push(report);
          },
        },
      );
    });

    expect(reports).toEqual([
      {
        state: "reached",
        window: "five-hour",
        resetsAt: "2023-11-14T22:13:20.000Z",
        extraUsageState: "within-limit",
        extraUsageResetsAt: null,
      },
    ]);
  });

  test("warning and within-window updates do not become a reached limit or invent missing reset times", async () => {
    const reports: RunLimit[] = [];
    await withControlledClaude(async (run) => {
      await run(
        {
          steps: (["rejected", "allowed_warning", "allowed"] as const).map((status) => ({
            type: "rate_limit_event" as const,
            rate_limit_info: {
              status,
              rateLimitType: "seven_day" as const,
              utilization: 1,
            },
          })),
        },
        {
          onLimit: async (report) => {
            reports.push(report);
          },
        },
      );
    });

    expect(reports).toEqual([
      {
        state: "reached",
        window: "seven-day",
        resetsAt: null,
        extraUsageState: null,
        extraUsageResetsAt: null,
      },
      {
        state: "approaching",
        window: "seven-day",
        resetsAt: null,
        extraUsageState: null,
        extraUsageResetsAt: null,
      },
      {
        state: "within-limit",
        window: "seven-day",
        resetsAt: null,
        extraUsageState: null,
        extraUsageResetsAt: null,
      },
    ]);
  });

  test("an unrepresentable reset stays unknown while extra usage keeps its own supplied clock and native failure stays terminal", async () => {
    const reports: RunLimit[] = [];
    await withControlledClaude(async (run) => {
      const [outcome] = await Promise.allSettled([
        run(
          {
            steps: [
              {
                type: "rate_limit_event",
                rate_limit_info: {
                  status: "rejected",
                  rateLimitType: "five_hour",
                  resetsAt: 1e100,
                  overageStatus: "allowed_warning",
                  overageResetsAt: 1_700_003_600,
                },
              },
            ],
            failure: "Controlled native usage-window rejection.",
          },
          {
            onLimit: async (report) => {
              reports.push(report);
            },
          },
        ),
      ]);

      expect(outcome?.status).toBe("rejected");
    });

    expect(reports).toEqual([
      {
        state: "reached",
        window: "five-hour",
        resetsAt: null,
        extraUsageState: "approaching",
        extraUsageResetsAt: "2023-11-14T23:13:20.000Z",
      },
    ]);
  });

  test("a generic API rate-limit error does not invent a subscription window or reset", async () => {
    const reports: RunLimit[] = [];
    await withControlledClaude(async (run) => {
      const [outcome] = await Promise.allSettled([
        run(
          { steps: [], failure: "HTTP 429 rate_limit; retry delay 1000 ms." },
          {
            onLimit: async (report) => {
              reports.push(report);
            },
          },
        ),
      ]);

      expect(outcome?.status).toBe("rejected");
    });

    expect(reports).toEqual([]);
  });
});
