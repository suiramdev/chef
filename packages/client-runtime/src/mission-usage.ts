import type { ThreadEvent, ThreadStatus, RunUsage } from "@chef/domain";

type UsageEvent = Extract<ThreadEvent, { type: "run-usage" }>;

type ModelUsage = RunUsage["models"][number];

const tokenFields = ["inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens"] as const;

type TokenField = (typeof tokenFields)[number];

export type MissionUsageSummary = {
  costUsd: number | null;
  partial: boolean;
  tokens: Record<TokenField, number | null> | null;
  tokensPartial: boolean;
  durationMs: number | null;
  apiDurationMs: number | null;
  modelCosts: Array<{ model: string; costUsd: number | null; partial: boolean }>;
  runCount: number;
  reportedQueries: number;
  queryCount: number;
};

export function projectMissionUsage(events: ReadonlyArray<ThreadEvent>): MissionUsageSummary {
  const runs = new Map<string, ThreadStatus>();
  const queries = new Map<string, UsageEvent>();
  const measuredRuns = new Set<string>();

  for (const event of events) {
    if (!runs.has(event.runId)) runs.set(event.runId, "preparing");
    if (event.type === "run-status") runs.set(event.runId, event.status);
    if (event.type === "run-usage") {
      queries.set(`${event.runId}:${event.phase}`, event);
      measuredRuns.add(event.runId);
    }
  }

  let partial = [...runs.values()].some(
    (status) => !["completed", "failed", "cancelled", "interrupted"].includes(status),
  );

  const unmeasuredRuns = runs.size - measuredRuns.size;
  partial ||= unmeasuredRuns > 0;
  let reportedQueries = 0;
  let durationMs: number | null = null;
  let apiDurationMs: number | null = null;
  let durationsComplete = true;
  let apiDurationsComplete = true;
  const sessions = new Map<
    string,
    { costUsd: number | null; models: Map<string, ModelUsage & { partial: boolean }> }
  >();

  let modelCostsPartial = false;
  let tokensPartial = false;

  for (const [queryId, event] of queries) {
    const report = event.report;

    if (!report) {
      partial = true;

      continue;
    }

    reportedQueries++;
    partial ||= !report.complete || report.costUsd === null || !event.sessionId;
    durationsComplete &&= report.durationMs !== null;
    apiDurationsComplete &&= report.apiDurationMs !== null;

    if (report.durationMs !== null) durationMs = (durationMs ?? 0) + report.durationMs;
    if (report.apiDurationMs !== null) apiDurationMs = (apiDurationMs ?? 0) + report.apiDurationMs;
    const key = event.sessionId ?? queryId;
    let session = sessions.get(key);

    if (!session) {
      session = { costUsd: null, models: new Map() };
      sessions.set(key, session);
    }

    if (report.costUsd !== null) {
      if (session.costUsd !== null && report.costUsd < session.costUsd) partial = true;
      session.costUsd = Math.max(session.costUsd ?? 0, report.costUsd);
    }

    tokensPartial ||= report.models.length === 0 || !report.complete;
    modelCostsPartial ||= report.models.length === 0;

    for (const model of report.models) {
      const previous = session.models.get(model.model);
      const merged = {
        ...model,
        partial: !!previous?.partial || model.costUsd === null,
      };

      if (previous?.costUsd != null) {
        if (model.costUsd !== null && model.costUsd < previous.costUsd) {
          merged.partial = true;
          partial = true;
        }

        merged.costUsd =
          model.costUsd === null ? previous.costUsd : Math.max(previous.costUsd, model.costUsd);
      }

      for (const field of tokenFields) {
        const value = model[field];
        const before = previous?.[field];

        if (value === null) tokensPartial = true;
        if (before != null) {
          if (value !== null && value < before) tokensPartial = true;
          merged[field] = value === null ? before : Math.max(before, value);
        }
      }

      session.models.set(model.model, merged);
    }
  }

  let costUsd: number | null = null;
  let tokens: Record<TokenField, number | null> | null = null;
  const modelCosts = new Map<string, MissionUsageSummary["modelCosts"][number]>();

  for (const session of sessions.values()) {
    if (session.costUsd !== null) costUsd = (costUsd ?? 0) + session.costUsd;
    for (const model of session.models.values()) {
      let cost = modelCosts.get(model.model);

      if (!cost) {
        cost = { model: model.model, costUsd: null, partial: partial || modelCostsPartial };
        modelCosts.set(model.model, cost);
      }

      cost.partial ||= model.partial;

      if (model.costUsd !== null) cost.costUsd = (cost.costUsd ?? 0) + model.costUsd;

      for (const field of tokenFields) {
        const value = model[field];

        if (value === null) continue;
        tokens ??= {
          inputTokens: null,
          outputTokens: null,
          cacheReadTokens: null,
          cacheWriteTokens: null,
        };

        tokens[field] = (tokens[field] ?? 0) + value;
      }
    }
  }

  return {
    costUsd,
    partial,
    tokens,
    tokensPartial: tokensPartial || partial,
    durationMs: durationsComplete ? durationMs : null,
    apiDurationMs: apiDurationsComplete ? apiDurationMs : null,
    modelCosts: [...modelCosts.values()],
    runCount: runs.size,
    reportedQueries,
    queryCount: queries.size,
  };
}
