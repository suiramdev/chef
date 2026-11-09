import type { EffortLevel, RunUsage, ThreadEvent } from "@chef/domain";
import { Effect, Stream } from "effect";
import { log } from "evlog";

import type { EngineEvent, EngineSession, TurnEffortControl } from "../engines/Engine";
import { runPromise } from "../errors";
import { isLowSignal, unresolved, type ResolvedEffort, type TurnProgress } from "./EffortResolver";

const failureStreak = 3;

const maxReevaluations = 3;

const maxChanges = 3;

type Trigger =
  | { readonly reason: "steer"; readonly steer: string; readonly failures: number }
  | { readonly reason: "tool-failures"; readonly failures: number };

export type EffortChange = Pick<
  Extract<ThreadEvent, { type: "effort-changed" }>,
  "effort" | "previous" | "reason" | "note"
>;

export interface AutoEffortMonitorOptions {
  readonly control: TurnEffortControl | undefined;
  readonly initial: EffortLevel | null;
  readonly resolve: (progress: TurnProgress, signal: AbortSignal) => Promise<ResolvedEffort>;
  readonly usage: (report: RunUsage) => Promise<void>;
  readonly changed: (change: EffortChange) => Promise<void>;
  readonly signal: AbortSignal;
}

export interface AgentEffortReply {
  readonly text: string;
  readonly isError: boolean;
}

export interface AutoEffortMonitor {
  readonly observe: (event: EngineEvent) => void;
  readonly steered: (text: string) => void;
  readonly requested: (level: EffortLevel, reason: string) => Promise<AgentEffortReply>;
  readonly current: () => EffortLevel | null;
  readonly close: () => Promise<void>;
}

export function autoEffortMonitor(options: AutoEffortMonitorOptions): AutoEffortMonitor {
  const closing = new AbortController();
  const signal = AbortSignal.any([options.signal, closing.signal]);

  let current = options.initial;
  let evaluations = 0;
  let changes = 0;
  let deferred = false;
  let streak = 0;
  const failedToolNames: string[] = [];
  const finished = new Set<string>();
  let next: Trigger | undefined;
  let busy = false;
  let work: Promise<void> = Promise.resolve();

  const inert = () =>
    deferred || signal.aborted || evaluations >= maxReevaluations || changes >= maxChanges;

  const apply = async (
    control: TurnEffortControl,
    level: EffortLevel,
    reason: EffortChange["reason"],
    note?: string,
  ) => {
    const applied = await runPromise(control.applyToRunningTurn(level)).catch(() => false);

    log.info({ action: "auto_effort_changed", reason, previous: current, effort: level, applied });

    if (!applied) return false;

    const previous = current;
    current = level;
    changes++;
    await options.changed(
      note === undefined
        ? { effort: level, previous, reason }
        : { effort: level, previous, reason, note },
    );

    return true;
  };

  const evaluate = async (trigger: Trigger) => {
    const control = options.control;

    if (!control || !(await runPromise(control.keepsPromptCache).catch(() => false))) {
      deferred = true;
      log.info({ action: "auto_effort_deferred", reason: trigger.reason, effort: current });

      return;
    }

    evaluations++;

    const changesBefore = changes;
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
    const overtaken = changes !== changesBefore;

    const budgetSpent = changes >= maxChanges;

    if (level === undefined || level === current || overtaken || budgetSpent || signal.aborted)
      return;

    await apply(control, level, trigger.reason);
  };

  const drain = async () => {
    busy = true;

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

    next = undefined;
    busy = false;
  };

  const trigger = (incoming: Trigger) => {
    if (inert()) return;

    const pendingSteer = next?.reason === "steer" && incoming.reason !== "steer";

    next = pendingSteer ? next : incoming;

    if (!busy) work = drain();
  };

  const requested = async (level: EffortLevel, reason: string): Promise<AgentEffortReply> => {
    const refuse = (text: string) => ({ text, isError: true });
    const control = options.control;

    if (signal.aborted || !control) return refuse("This turn can't change its effort now.");
    if (level === current) return { text: `Effort is already ${level}.`, isError: false };
    if (changes >= maxChanges)
      return refuse(
        `Effort has already changed ${maxChanges} times in this turn; it stays at ${current ?? "the default"}.`,
      );

    return (await apply(control, level, "agent", reason))
      ? { text: `Effort is now ${level} from your next step.`, isError: false }
      : refuse(
          `Chef couldn't change effort for this turn; it stays at ${current ?? "the default"}.`,
        );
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
    requested,
    current: () => current,
    close: async () => {
      closing.abort();
      await work;
    },
  };
}

export const watchTurn = <A, E, R>(
  monitor: AutoEffortMonitor,
  session: EngineSession,
  consume: (session: EngineSession) => Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
  consume({
    ...session,
    events: session.events.pipe(Stream.tap((event) => Effect.sync(() => monitor.observe(event)))),
  }).pipe(Effect.ensuring(Effect.promise(() => monitor.close())));
