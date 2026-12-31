import type { GenerationUsage, GenerationUsageKind } from "@chef/database";
import { GenerationKind, type RunUsage, type Spending } from "@chef/domain";

const kinds = {
  response: "reply",
  metadata: "title",
  delegation: "delegation",
} as const satisfies Record<GenerationUsage["missionUsage"][number]["phase"], GenerationKind>;

const standaloneKinds = {
  rephrase: "rephrase",
  draft: "draft",
  "commit-message": "commit-message",
  "cook-assistant": "cook-assistant",
  "prompt-suggestion": "prompt-suggestion",
  "ai-review": "ai-review",
  "reading-guide": "reading-guide",
} as const satisfies Record<GenerationUsageKind, GenerationKind>;

const tokenFields = ["inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens"] as const;

type Tokens = Record<(typeof tokenFields)[number], number>;

type Session = {
  kind: GenerationKind;
  missionId: string | null;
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
  missionNames: ReadonlyMap<string, string>,
): Spending {
  const sessions = new Map<string, Session>();
  const generations = new Map<GenerationKind, Set<string>>();
  let since: string | null = null;

  function count(kind: GenerationKind, generation: string) {
    const seen = generations.get(kind) ?? new Set();
    seen.add(generation);
    generations.set(kind, seen);
  }

  for (const event of usage.missionUsage) {
    const kind = kinds[event.phase];
    const query = `${event.missionId}:${event.runId}:${event.phase}`;
    count(kind, query);

    if (!event.report) continue;
    if (since === null || event.createdAt < since) since = event.createdAt;
    const key = event.sessionId ? `${event.missionId}:${event.sessionId}` : query;
    const session = sessions.get(key) ?? {
      kind,
      missionId: event.missionId,
      costUsd: 0,
      models: new Map(),
    };

    keepCumulativeMaximum(session, event.report);
    sessions.set(key, session);
  }

  usage.standalone.forEach((generation, index) => {
    const kind = standaloneKinds[generation.kind];
    count(kind, String(index));

    if (since === null || generation.createdAt < since) since = generation.createdAt;
    const session: Session = { kind, missionId: null, costUsd: 0, models: new Map() };

    keepCumulativeMaximum(session, generation.report);
    sessions.set(`standalone:${index}`, session);
  });

  const kindCosts = new Map<GenerationKind, number>();
  const missionCosts = new Map<string, number>();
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

    if (session.missionId)
      missionCosts.set(
        session.missionId,
        (missionCosts.get(session.missionId) ?? 0) + session.costUsd,
      );

    for (const [model, values] of session.models) {
      modelCosts.set(model, (modelCosts.get(model) ?? 0) + values.costUsd);

      for (const field of tokenFields) tokens[field] += values[field];
    }
  }

  const [priciest] = [...missionCosts]
    .filter(([missionId, cost]) => cost > 0 && missionNames.has(missionId))
    .sort((left, right) => right[1] - left[1]);

  return {
    costUsd,
    since,
    generations: GenerationKind.literals.map((kind) => ({
      kind,
      costUsd: kindCosts.get(kind) ?? 0,
      count: generations.get(kind)?.size ?? 0,
    })),
    missions: {
      count: missionCosts.size,
      priciest: priciest
        ? {
            missionId: priciest[0],
            name: missionNames.get(priciest[0]) ?? "",
            costUsd: priciest[1],
          }
        : null,
    },
    models: [...modelCosts]
      .map(([model, cost]) => ({ model, costUsd: cost }))
      .sort((left, right) => right.costUsd - left.costUsd),
    tokens,
  };
}
