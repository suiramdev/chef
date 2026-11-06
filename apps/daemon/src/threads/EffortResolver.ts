import { EffortLevel, type RunUsage } from "@chef/domain";
import type { ClassifierContext, Usage } from "@earendil-works/pi-ai";
import { Schema } from "effect";
import { log } from "evlog";

import { piAgentModel } from "../engines/pi/PiAccounts";
import type { PiAccountRuntime } from "../engines/pi/PiRuntime";

const isEffortLevel = Schema.is(EffortLevel);

// SAFETY: one description per level so the system one-model scores the task against the same ladder Chef applies; only the levels a model actually exposes are offered as choices.
const effortCriteria: Record<EffortLevel, string> = {
  off: "No reasoning is needed: a greeting, an acknowledgement, or a trivial restatement.",
  minimal: "Almost no reasoning: a one-line fact lookup or a direct, obvious answer.",
  low: "Light reasoning: a small, well-scoped edit or a simple question.",
  medium:
    "Moderate reasoning: a multi-step edit, routine debugging, or an explanation that needs some thought.",
  high: "Heavy reasoning: cross-file changes, a tricky bug, or a careful design decision.",
  xhigh: "Very heavy reasoning: a large refactor, a subtle algorithm, or deep multi-step planning.",
  max: "Maximum reasoning: a research-level problem that needs the most deliberation.",
};

export interface ResolvedEffort {
  // SAFETY: undefined means the system one-model could not decide (unavailable, errored, or no levels); the caller then falls back to the provider default, and only then to the engine default.
  readonly level: EffortLevel | undefined;
  readonly usage: RunUsage | null;
}

const unresolved: ResolvedEffort = { level: undefined, usage: null };

// SAFETY: Pi addresses a chat model as `<provider>/<model>`; the provider is the first segment and the id is the rest, which may itself contain slashes.
function splitModel(id: string): { provider: string; model: string } | null {
  const slash = id.indexOf("/");

  if (slash <= 0 || slash >= id.length - 1) return null;

  return { provider: id.slice(0, slash), model: id.slice(slash + 1) };
}

function toRunUsage(model: string, usage: Usage | undefined): RunUsage | null {
  if (!usage) return null;

  return {
    complete: true,
    costUsd: usage.cost.total,
    durationMs: 0,
    apiDurationMs: 0,
    models: [
      {
        model,
        costUsd: usage.cost.total,
        inputTokens: usage.input,
        outputTokens: usage.output,
        cacheReadTokens: usage.cacheRead,
        cacheWriteTokens: usage.cacheWrite,
      },
    ],
  };
}

// SAFETY: resolves an Auto effort selection to one of the chat model's advertised levels by asking the account's system one-model to score the task. It never throws: a missing model, no advertised levels, no system one-model, or a failed classification all resolve to `level: undefined` so the caller can fall back. Classifier usage is always reported, so the internal call stays visible and auditable even when it cannot decide.
export async function resolveAutoEffort(options: {
  pi: PiAccountRuntime;
  model: string | null;
  prompt: string;
  signal: AbortSignal;
}): Promise<ResolvedEffort> {
  const { pi, model, prompt, signal } = options;

  if (model === null) return unresolved;
  const parts = splitModel(model);

  if (!parts) return unresolved;

  const native = await pi.availableModel(parts.provider, parts.model);
  const levels = (native ? (piAgentModel(native)?.effortLevels ?? []) : []).filter(isEffortLevel);

  if (levels.length === 0) return unresolved;

  const classifier = await pi.systemOneClassifier();

  if (!classifier) return unresolved;
  const classifierId = `${classifier.provider}/${classifier.id}`;

  const context: ClassifierContext = {
    state: { task: prompt.slice(0, 4000), model, provider: parts.provider },
    questions: {
      effort: {
        type: "choice",
        instructions:
          "An AI coding assistant is about to answer this task. Pick the reasoning effort it should spend. Prefer the lowest effort that still answers the task well.",
        criteria: Object.fromEntries(levels.map((level) => [level, effortCriteria[level]])),
      },
    },
  };

  const runtime = await pi.models();
  const result = await runtime.classify(classifier, context, { signal });
  const usage = toRunUsage(classifierId, result.usage);

  if (result.stopReason !== "stop") {
    log.warn({
      action: "auto_effort_unresolved",
      model,
      classifier: classifierId,
      reason: result.stopReason,
      message: result.errorMessage,
    });

    return { level: undefined, usage };
  }

  const answer = result.answers.effort;
  const level =
    answer?.type === "choice" && isEffortLevel(answer.choice) && levels.includes(answer.choice)
      ? answer.choice
      : undefined;

  log.info({
    action: "auto_effort_resolved",
    model,
    classifier: classifierId,
    effort: level ?? null,
  });

  return { level, usage };
}
