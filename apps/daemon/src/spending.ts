import type { GenerationUsage } from "@chef/database";
import type { GenerationKind, RunUsage, Spending } from "@chef/domain";

const kinds = {
  response: "reply",
  metadata: "title",
  delegation: "delegation",
} as const satisfies Record<GenerationUsage["threadUsage"][number]["phase"], GenerationKind>;

const tokenFields = ["inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens"] as const;

type Tokens = Record<(typeof tokenFields)[number], number>;

type Session = {
  kind: GenerationKind;
  threadId: string | null;
  costUsd: number;
  models: Map<string, { costUsd: number } & Tokens>;
};

function keepCumulativeMaximum(session: Session, report: RunUsage) {
  session.costUsd = Math.max(session.costUsd, report.costUsd ?? 0);

  for (const usage of report.models) {
    const model = session.models.get(usage.model) ?? {
      costUsd: 0,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    };

    model.costUsd = Math.max(model.costUsd, usage.costUsd ?? 0);

    for (const field of tokenFields) model[field] = Math.max(model[field], usage[field] ?? 0);
    session.models.set(usage.model, model);
  }
}

export function spending(
  usage: GenerationUsage,
  threadNames: ReadonlyMap<string, string>,
): Spending {
  const sessions = new Map<string, Session>();
  const generations = new Map<GenerationKind, Set<string>>();
  let since: string | null = null;

  function count(kind: GenerationKind, generation: string) {
    const seen = generations.get(kind) ?? new Set();
    seen.add(generation);
    generations.set(kind, seen);
  }

  for (const event of usage.threadUsage) {
    const kind = kinds[event.phase];
    const query = `${event.threadId}:${event.runId}:${event.phase}`;
    count(kind, query);

    if (!event.report) continue;
    if (since === null || event.createdAt < since) since = event.createdAt;
    const key = event.sessionId ? `${event.threadId}:${event.sessionId}` : query;
    const session = sessions.get(key) ?? {
      kind,
      threadId: event.threadId,
      costUsd: 0,
      models: new Map(),
    };

    keepCumulativeMaximum(session, event.report);
    sessions.set(key, session);
  }

  usage.rephrases.forEach((rephrase, index) => {
    count("rephrase", String(index));

    if (since === null || rephrase.createdAt < since) since = rephrase.createdAt;
    const session: Session = { kind: "rephrase", threadId: null, costUsd: 0, models: new Map() };

    keepCumulativeMaximum(session, rephrase.report);
    sessions.set(`rephrase:${index}`, session);
  });

  const kindCosts = new Map<GenerationKind, number>();
  const threadCosts = new Map<string, number>();
  const modelCosts = new Map<string, number>();
  const tokens: Tokens = {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  };

  let costUsd = 0;

  for (const session of sessions.values()) {
    costUsd += session.costUsd;
    kindCosts.set(session.kind, (kindCosts.get(session.kind) ?? 0) + session.costUsd);

    if (session.threadId)
      threadCosts.set(session.threadId, (threadCosts.get(session.threadId) ?? 0) + session.costUsd);

    for (const [model, values] of session.models) {
      modelCosts.set(model, (modelCosts.get(model) ?? 0) + values.costUsd);

      for (const field of tokenFields) tokens[field] += values[field];
    }
  }

  const [priciest] = [...threadCosts]
    .filter(([threadId, cost]) => cost > 0 && threadNames.has(threadId))
    .sort((left, right) => right[1] - left[1]);

  return {
    costUsd,
    since,
    generations: (["reply", "title", "delegation", "rephrase"] as const).map((kind) => ({
      kind,
      costUsd: kindCosts.get(kind) ?? 0,
      count: generations.get(kind)?.size ?? 0,
    })),
    threads: {
      count: threadCosts.size,
      priciest: priciest
        ? { threadId: priciest[0], name: threadNames.get(priciest[0]) ?? "", costUsd: priciest[1] }
        : null,
    },
    models: [...modelCosts]
      .map(([model, cost]) => ({ model, costUsd: cost }))
      .sort((left, right) => right.costUsd - left.costUsd),
    tokens,
  };
}
