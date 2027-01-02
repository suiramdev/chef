import {
  autoEffortFloor,
  EffortLevel,
  effortRank,
  type EffortChangeReason,
  type EffortDirection,
  type RunUsage,
} from "@chef/domain";
import { Schema } from "effect";
import { log } from "evlog";

import type { Judgement, JudgeQuestion } from "../engines/adapter/judge";

const isEffortLevel = Schema.is(EffortLevel);

// SAFETY: the judge scores how open-ended the problem is, not how large or hard-sounding it is; wording mirrors the ladder Chef applies. off and minimal are never offered to Auto (the floor is low), so their text only completes the record.
const effortCriteria: Record<EffortLevel, string> = {
  off: "No reasoning at all: a greeting or acknowledgement.",
  minimal: "Almost no reasoning: a one-line fact lookup.",
  low: "One obvious solution, applied mechanically: the target, mapping, or fix is already given.",
  medium:
    "A few candidates in a localized area, or one small trap: which line breaks a test, one boundary case.",
  high: "Several viable designs or candidate causes: an API shape, a policy choice, or a known cause whose fix needs a design decision.",
  xhigh:
    "An open cause of flaky, concurrent, or stale behaviour, or a change easy to get subtly wrong (races, invariants, cross-version compatibility).",
  max: "An open, high-stakes problem with no reproduction, an irreversible operation, or a live cutover that must stay correct while running. Difficulty alone is not enough.",
};

const instructions =
  "The state is a user's request to a coding assistant. Judge how open-ended the problem is — whether the fix or design is already given, or which causes or designs are still open — not how large or hard it sounds. The volume of work never raises the level (converting many files by a known rule is still low). Judge the task on its own words. If you are torn between two levels, choose the lower one. Answer with one of the offered levels.";

const progressInstructions =
  " The task is already under way: progress reports how it is going. A steer is the user's latest message to the running task and may narrow or widen the problem. Repeated tool failures mean the cause or design is more open than it first looked. An agent request is the working agent's own judgement after seeing the work, with its reason: weigh it, but judge the problem itself. Judge the problem as it now stands.";

export interface TurnProgress {
  readonly reason: Exclude<EffortChangeReason, "initial">;
  readonly steer: string | null;
  readonly agentRequest: { readonly direction: EffortDirection; readonly reason: string } | null;
  readonly toolCalls: number;
  readonly consecutiveFailures: number;
  readonly failedToolNames: readonly string[];
  readonly current: EffortLevel | null;
}

export interface ResolvedEffort {
  // SAFETY: undefined means the classifier model could not decide (unavailable, errored, low-signal, or no eligible levels); the caller then falls back to the provider default, and only then to the engine default.
  readonly level: EffortLevel | undefined;
  readonly usage: RunUsage | null;
}

export interface EffortJudge {
  readonly modelEffortLevels: (model: string) => Promise<readonly EffortLevel[]>;
  readonly judge: (question: JudgeQuestion, signal: AbortSignal) => Promise<Judgement>;
}

export const unresolved: ResolvedEffort = { level: undefined, usage: null };

// SAFETY: a pure acknowledgement carries no task to score, so it never justifies a classification call; anything longer or substantive is classified.
const acknowledgement =
  /^(?:ok(?:ay)?|k|kk|ty|thanks?|thank you|thx|great|nice|cool|perfect|awesome|done|yep|yeah|yes|no|nope|sure|got it)[\s!.…]*$/i;

export function isLowSignal(prompt: string): boolean {
  const text = prompt.trim();

  return text.length === 0 || (text.length <= 24 && acknowledgement.test(text));
}

// SAFETY: Auto may offer only the band [autoEffortFloor, ceiling] of the tiers a model exposes, ascending. Flooring is skipped when it would empty the set (every tier is below the floor), so a model without low still has something to pick.
function offeredLevels(advertised: readonly EffortLevel[], ceiling: EffortLevel): EffortLevel[] {
  const floor = effortRank(autoEffortFloor);
  const cap = effortRank(ceiling);
  const atOrAboveFloor = advertised.filter((level) => effortRank(level) >= floor);
  const floored = atOrAboveFloor.length > 0 ? atOrAboveFloor : advertised;

  return floored
    .filter((level) => effortRank(level) <= cap)
    .toSorted((left, right) => effortRank(left) - effortRank(right));
}

// SAFETY: clamp the judge's pick down into the offered band — the highest offered tier at or below it, or the lowest offered tier when it lands under all of them — so a stray answer never bills above the ceiling.
function clampToOffered(offered: readonly EffortLevel[], chosen: EffortLevel): EffortLevel {
  const target = effortRank(chosen);
  let pick = offered[0]!;

  for (const level of offered) {
    if (effortRank(level) > target) break;
    pick = level;
  }

  return pick;
}

export async function autoEffortBand(options: {
  runtime: Pick<EffortJudge, "modelEffortLevels">;
  model: string | null;
  ceiling: EffortLevel;
}): Promise<EffortLevel[]> {
  if (options.model === null) return [];

  const advertised = await options.runtime.modelEffortLevels(options.model);

  return offeredLevels(advertised, options.ceiling);
}

// SAFETY: resolves an Auto effort selection to a concrete level by asking a small model of the same agent to score the task, within the provider's ceiling and Auto's floor. It never throws: a missing model, no eligible levels, a low-signal prompt, no small model, or a failed judgement all resolve to `level: undefined` so the caller can fall back. It skips the call when one or zero tiers are eligible, and reports classifier usage whenever a call runs so the internal cost stays auditable.
const progressState = (progress: TurnProgress) => ({
  reason: progress.reason,
  steer: progress.steer?.slice(0, 2000) ?? null,
  agentRequest: progress.agentRequest && {
    direction: progress.agentRequest.direction,
    reason: progress.agentRequest.reason.slice(0, 2000),
  },
  toolCalls: progress.toolCalls,
  consecutiveFailures: progress.consecutiveFailures,
  failedTools: progress.failedToolNames,
  currentEffort: progress.current,
});

export async function resolveAutoEffort(options: {
  runtime: EffortJudge;
  model: string | null;
  prompt: string;
  ceiling: EffortLevel;
  signal: AbortSignal;
  progress?: TurnProgress;
  offered?: readonly EffortLevel[];
}): Promise<ResolvedEffort> {
  const { runtime, model, prompt, ceiling, signal, progress } = options;

  if (model === null || (progress === undefined && isLowSignal(prompt))) return unresolved;

  const offered = options.offered ?? (await autoEffortBand({ runtime, model, ceiling }));

  if (offered.length === 0) return unresolved;
  if (offered.length === 1) return { level: offered[0], usage: null };

  const question: JudgeQuestion = {
    model,
    instructions: progress ? `${instructions}${progressInstructions}` : instructions,
    criteria: Object.fromEntries(offered.map((level) => [level, effortCriteria[level]])),
    state: {
      task: prompt.slice(0, 4000),
      model,
      ...(progress ? { progress: progressState(progress) } : undefined),
    },
  };

  const { choice, usage } = await runtime
    .judge(question, signal)
    .catch((cause: unknown): Judgement => {
      log.warn({ action: "auto_effort_unresolved", model, error: String(cause) });

      return { choice: undefined, usage: null };
    });

  const level = isEffortLevel(choice) ? clampToOffered(offered, choice) : undefined;

  log.info({
    action: "auto_effort_resolved",
    model,
    ceiling,
    offered,
    effort: level ?? null,
    trigger: progress?.reason ?? "initial",
    previous: progress?.current ?? null,
  });

  return { level, usage };
}
