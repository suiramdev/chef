import type { EffortLevel, RunUsage, ThreadEvent } from "@chef/domain";
import { log } from "evlog";

import type { EngineEvent, TurnEffortControl } from "../engines/Engine";
import { runPromise } from "../errors";
import { isLowSignal, unresolved, type ResolvedEffort, type TurnProgress } from "./EffortResolver";

const failureStreak = 3;

const maxReevaluations = 3;

type Trigger =
  | { readonly reason: "steer"; readonly steer: string; readonly failures: number }
  | { readonly reason: "tool-failures"; readonly failures: number };

export type EffortChange = Pick<
  Extract<ThreadEvent, { type: "effort-changed" }>,
  "effort" | "previous" | "reason"
>;

export interface AutoEffortMonitorOptions {
  readonly control: TurnEffortControl | undefined;
  readonly initial: EffortLevel | null;
  readonly resolve: (progress: TurnProgress, signal: AbortSignal) => Promise<ResolvedEffort>;
  readonly usage: (report: RunUsage) => Promise<void>;
  readonly changed: (change: EffortChange) => Promise<void>;
  readonly signal: AbortSignal;
}

export interface AutoEffortMonitor {
  readonly observe: (event: EngineEvent) => void;
  readonly steered: (text: string) => void;
  readonly close: () => Promise<void>;
}

export function autoEffortMonitor(options: AutoEffortMonitorOptions): AutoEffortMonitor {
  const closing = new AbortController();
  const signal = AbortSignal.any([options.signal, closing.signal]);

  let current = options.initial;
  let evaluations = 0;
  let deferred = false;
  let streak = 0;
  const failedToolNames: string[] = [];
  const finished = new Set<string>();
  let next: Trigger | undefined;
  let busy = false;
  let work: Promise<void> = Promise.resolve();

  const inert = () => deferred || signal.aborted || evaluations >= maxReevaluations;

  const evaluate = async (trigger: Trigger) => {
    const control = options.control;

    if (!control || !(await runPromise(control.keepsPromptCache).catch(() => false))) {
      deferred = true;
      log.info({ action: "auto_effort_deferred", reason: trigger.reason, effort: current });

      return;
    }

    evaluations++;

    const progress: TurnProgress = {
      reason: trigger.reason,
      steer: trigger.reason === "steer" ? trigger.steer : null,
      toolCalls: finished.size,
      consecutiveFailures: trigger.failures,
      failedToolNames: [...failedToolNames],
      current,
    };

    const resolved = await options.resolve(progress, signal).catch(() => unresolved);

    if (resolved.usage) await options.usage(resolved.usage);

    const level = resolved.level;

    if (level === undefined || level === current || signal.aborted) return;

    const applied = await runPromise(control.applyToRunningTurn(level)).catch(() => false);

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
    await options.changed({ effort: level, previous, reason: trigger.reason });
  };

  const drain = async () => {
    busy = true;

    try {
      while (next && !inert()) {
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

  const trigger = (incoming: Trigger) => {
    if (inert()) return;

    const pendingSteer = next?.reason === "steer" && incoming.reason !== "steer";

    next = pendingSteer ? next : incoming;

    if (!busy) work = drain();
  };

  return {
    observe: (event) => {
      if (event.type !== "tool.updated" || inert()) return;

      const { callId, status, toolName } = event.activity;

      if ((status !== "completed" && status !== "failed") || finished.has(callId)) return;

      finished.add(callId);

      if (status === "completed") {
        streak = 0;

        return;
      }

      streak++;
      failedToolNames.push(toolName);

      if (failedToolNames.length > failureStreak) failedToolNames.shift();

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
      closing.abort();
      await work;
    },
  };
}
