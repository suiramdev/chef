import { effortLabels, effortRank, type EffortLevel, type RunUsage } from "@chef/domain";
import { log } from "evlog";

import type { EngineEvent, TurnEffortControl } from "../engines/Engine";
import { runPromise } from "../errors";
import { isLowSignal, type ResolvedEffort, type TurnProgress } from "./EffortResolver";

// SAFETY: three failed tool calls in a row, with no success between them, is the trouble signal; a single failure is routine (a missing file, a failing test the agent is fixing).
export const failureStreak = 3;

// SAFETY: bounds the classifier calls one turn may spend re-judging itself, whatever mix of steers and failure streaks triggers them.
export const maxReevaluations = 3;

type Trigger =
  | { readonly reason: "steer"; readonly steer: string; readonly failures: number }
  | { readonly reason: "tool-failures"; readonly failures: number };

export interface AutoEffortMonitorOptions {
  // SAFETY: undefined when the engine offers no mid-turn effort; the monitor then never classifies and leaves the level to the next turn.
  readonly control: TurnEffortControl | undefined;
  // SAFETY: the level the turn started with; null when Auto fell back to the engine default.
  readonly initial: EffortLevel | null;
  readonly resolve: (progress: TurnProgress, signal: AbortSignal) => Promise<ResolvedEffort>;
  readonly usage: (report: RunUsage) => Promise<void>;
  readonly notify: (text: string) => Promise<void>;
  readonly signal: AbortSignal;
}

export interface AutoEffortMonitor {
  readonly observe: (event: EngineEvent) => void;
  readonly steered: (text: string) => void;
  // SAFETY: ends the monitor with its turn: an unfinished classification is aborted, since the next turn resolves its own level, and close settles once nothing more can be emitted for this run.
  readonly close: () => Promise<void>;
}

export function initialEffortNotice(level: EffortLevel): string {
  return `Auto chose ${effortLabels[level]} effort.`;
}

export function changedEffortNotice(
  previous: EffortLevel | null,
  next: EffortLevel,
  reason: TurnProgress["reason"],
): string {
  const label = effortLabels[next];
  const cause = reason === "steer" ? "for your latest message" : "after repeated tool failures";

  if (previous === null) return `Auto set effort to ${label} ${cause}.`;

  return `Auto ${effortRank(next) > effortRank(previous) ? "raised" : "lowered"} effort to ${label} ${cause}.`;
}

const unresolved: ResolvedEffort = { level: undefined, usage: null };

// SAFETY: re-judges an Auto turn while it runs, through the same classifier decision as the turn's first level, and pushes a changed level into the running turn. It reacts to two signals only: a user steer, and a streak of failed tool calls. Decisions stay out of the transport: the engine's TurnEffortControl decides whether the running turn can take the change without losing its prompt cache, and when it can't, the monitor stops before spending a classifier call. It never throws and never fails the turn.
export function autoEffortMonitor(options: AutoEffortMonitorOptions): AutoEffortMonitor {
  const controller = new AbortController();
  const stop = () => controller.abort(options.signal.reason);

  if (options.signal.aborted) stop();
  else options.signal.addEventListener("abort", stop, { once: true });

  let current = options.initial;
  let evaluations = 0;
  let deferred = false;
  let streak = 0;
  let toolCalls = 0;
  const failedTools: string[] = [];
  const finished = new Set<string>();
  let next: Trigger | undefined;
  let busy = false;
  let work: Promise<void> = Promise.resolve();

  const supported = async (control: TurnEffortControl | undefined) =>
    control ? runPromise(control.supported).catch(() => false) : false;

  const evaluate = async (trigger: Trigger) => {
    const control = options.control;

    if (!control || !(await supported(control))) {
      deferred = true;
      log.info({ action: "auto_effort_deferred", reason: trigger.reason, effort: current });

      return;
    }

    evaluations++;

    const progress: TurnProgress = {
      reason: trigger.reason,
      steer: trigger.reason === "steer" ? trigger.steer : null,
      toolCalls,
      consecutiveFailures: trigger.failures,
      failedTools: [...failedTools],
      current,
    };

    const resolved = await options.resolve(progress, controller.signal).catch(() => unresolved);

    if (resolved.usage) await options.usage(resolved.usage);

    const level = resolved.level;

    if (level === undefined || level === current || controller.signal.aborted) return;

    const applied = await runPromise(control.apply(level)).catch(() => false);

    log.info({
      action: "auto_effort_changed",
      reason: trigger.reason,
      previous: current,
      effort: level,
      applied,
    });

    if (!applied) return;

    const previous = current;
    current = level;
    await options.notify(changedEffortNotice(previous, level, trigger.reason));
  };

  const drain = async () => {
    busy = true;

    try {
      while (next && !controller.signal.aborted && !deferred && evaluations < maxReevaluations) {
        const trigger = next;
        next = undefined;

        await evaluate(trigger).catch((cause: unknown) =>
          log.warn({
            action: "auto_effort_reevaluation_failed",
            reason: trigger.reason,
            message: cause instanceof Error ? cause.message : String(cause),
          }),
        );
      }
    } finally {
      next = undefined;
      busy = false;
    }
  };

  // SAFETY: one classification at a time; a trigger arriving meanwhile waits for it, and a pending steer is never replaced by a failure streak, since its text is the stronger signal.
  const trigger = (incoming: Trigger) => {
    if (deferred || controller.signal.aborted || evaluations >= maxReevaluations) return;

    next = next?.reason === "steer" && incoming.reason !== "steer" ? next : incoming;

    if (!busy) work = drain();
  };

  return {
    observe: (event) => {
      if (event.type !== "tool.updated") return;

      const { callId, status, toolName } = event.activity;

      if ((status !== "completed" && status !== "failed") || finished.has(callId)) return;

      finished.add(callId);
      toolCalls++;

      if (status === "completed") {
        streak = 0;

        return;
      }

      streak++;
      failedTools.push(toolName);

      if (failedTools.length > failureStreak) failedTools.shift();

      if (streak >= failureStreak) {
        const failures = streak;
        streak = 0;
        trigger({ reason: "tool-failures", failures });
      }
    },
    steered: (text) => {
      if (!isLowSignal(text)) trigger({ reason: "steer", steer: text, failures: streak });
    },
    close: async () => {
      options.signal.removeEventListener("abort", stop);
      controller.abort();
      await work;
    },
  };
}
