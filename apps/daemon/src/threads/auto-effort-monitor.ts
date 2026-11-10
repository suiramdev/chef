import {
  effortRank,
  type EffortDirection,
  type EffortLevel,
  type RunUsage,
  type ThreadEvent,
} from "@chef/domain";
import { Effect, Stream } from "effect";
import { log } from "evlog";

import type { AgentEffortControl } from "../agents/request";
import type { EngineEvent, EngineSession, TurnEffortControl } from "../engines/engine";
import { runPromise } from "../shared/errors";
import { isLowSignal, unresolved, type ResolvedEffort, type TurnProgress } from "./effort-resolver";
import type { EventBody } from "./event-projector";

const failureStreak = 3;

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

export interface AutoEffortMonitor {
  readonly observe: (event: EngineEvent) => void;
  readonly steered: (text: string) => void;
  readonly requested: AgentEffortControl["request"];
  readonly current: () => EffortLevel | null;
  readonly close: () => Promise<void>;
}

const movesToward = (direction: EffortDirection, from: EffortLevel | null, to: EffortLevel) =>
  from === null ||
  (direction === "raise" ? effortRank(to) > effortRank(from) : effortRank(to) < effortRank(from));

export function autoEffortMonitor(options: AutoEffortMonitorOptions): AutoEffortMonitor {
  const closing = new AbortController();
  const signal = AbortSignal.any([options.signal, closing.signal]);

  let current = options.initial;
  let deferred = false;
  let streak = 0;
  const failedToolNames: string[] = [];
  const finished = new Set<string>();
  let next: Trigger | undefined;
  let busy = false;
  let decisions: Promise<unknown> = Promise.resolve();

  const inert = () => deferred || signal.aborted;

  const oneAtATime = <T>(decide: () => Promise<T>): Promise<T> => {
    const decision = decisions.then(decide, decide);

    decisions = decision.catch(() => undefined);

    return decision;
  };

  const keepsPromptCache = async (control: TurnEffortControl | undefined) =>
    control !== undefined && (await runPromise(control.keepsPromptCache).catch(() => false));

  const judge = async (
    progress: Omit<TurnProgress, "toolCalls" | "failedToolNames" | "current">,
  ) => {
    const resolved = await options
      .resolve(
        { ...progress, toolCalls: finished.size, failedToolNames: [...failedToolNames], current },
        signal,
      )
      .catch(() => unresolved);

    if (resolved.usage) await options.usage(resolved.usage);

    return resolved.level;
  };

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
    await options.changed(
      note === undefined
        ? { effort: level, previous, reason }
        : { effort: level, previous, reason, note },
    );

    return true;
  };

  const evaluate = async (trigger: Trigger) => {
    const control = options.control;

    if (!control || !(await keepsPromptCache(control))) {
      deferred = true;
      log.info({ action: "auto_effort_deferred", reason: trigger.reason, effort: current });

      return;
    }

    const level = await judge({
      reason: trigger.reason,
      steer: trigger.reason === "steer" ? trigger.steer : null,
      agentRequest: null,
      consecutiveFailures: trigger.failures,
    });

    if (level === undefined || level === current || signal.aborted) return;

    await apply(control, level, trigger.reason);
  };

  const drain = async () => {
    busy = true;

    while (next && !inert()) {
      const trigger = next;
      next = undefined;

      await oneAtATime(() => evaluate(trigger)).catch((cause: unknown) =>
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

    if (!busy) void drain();
  };

  const requested: AgentEffortControl["request"] = (direction, reason) =>
    oneAtATime(async () => {
      const control = options.control;
      const stays = `effort stays at ${current ?? "the default"}`;

      if (signal.aborted || !control || !(await keepsPromptCache(control)))
        return { text: `This turn can't change its effort now; ${stays}.`, isError: true };

      const level = await judge({
        reason: "agent",
        steer: null,
        agentRequest: { direction, reason },
        consecutiveFailures: streak,
      });

      if (level === undefined)
        return { text: `Auto couldn't re-judge the work right now; ${stays}.`, isError: false };

      if (signal.aborted || !movesToward(direction, current, level))
        return {
          text: `Auto re-judged the work with your reason and kept it: ${stays}.`,
          isError: false,
        };

      return (await apply(control, level, "agent", reason))
        ? { text: `Auto set effort to ${level} from your next step.`, isError: false }
        : { text: `Chef couldn't change effort for this turn; ${stays}.`, isError: true };
    }).catch(() => ({ text: "Auto couldn't re-judge the work right now.", isError: true }));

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
      await decisions;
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

export const classifierUsage = (report: RunUsage): EventBody => ({
  type: "run-usage",
  phase: "metadata",
  sessionId: null,
  report,
});

export interface AutoEffortTurn {
  readonly control: AgentEffortControl | undefined;
  readonly current: () => EffortLevel | null;
  readonly start: (session: EngineSession) => AutoEffortMonitor;
}

export function autoEffortTurn(options: {
  readonly offersControl: boolean;
  readonly startsAt: EffortLevel | null;
  readonly notStarted: string;
  readonly resolve: AutoEffortMonitorOptions["resolve"];
  readonly emit: (events: readonly EventBody[]) => Promise<void>;
  readonly signal: AbortSignal;
}): AutoEffortTurn {
  let monitor: AutoEffortMonitor | undefined;

  return {
    control: options.offersControl
      ? {
          startsAt: options.startsAt,
          request: (direction, reason) =>
            monitor
              ? monitor.requested(direction, reason)
              : Promise.resolve({ text: options.notStarted, isError: true }),
        }
      : undefined,
    current: () => monitor?.current() ?? options.startsAt,
    start: (session) => {
      monitor = autoEffortMonitor({
        control: session.turnEffort,
        initial: options.startsAt,
        resolve: options.resolve,
        usage: (report) => options.emit([classifierUsage(report)]),
        changed: (change) => options.emit([{ type: "effort-changed", ...change }]),
        signal: options.signal,
      });

      return monitor;
    },
  };
}
