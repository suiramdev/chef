/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";
import { realpath } from "node:fs/promises";
import path from "node:path";

import type { AgentAccount } from "@chef/domain";
import { Cause, Effect, Exit, Option, Schema, Stream } from "effect";

import { runAgent } from "../src/agents";
import {
  EngineProtocolError,
  EngineTurnFailed,
  EngineUnavailable,
  type EngineEvent,
  type OpenSessionInput,
} from "../src/engines/Engine";
import { clearDetectionCache } from "../src/engines/EngineDetect";
import {
  EngineOptionUnsupported,
  unsupportedEngineOption,
  type RequestedEngineOptions,
} from "../src/engines/EngineOptions";
import { EngineCrashed } from "../src/engines/EngineProcess";
import { EngineRegistry } from "../src/engines/EngineRegistry";
import { piDriver } from "../src/engines/pi/PiDriver";
import { piAuthStatus, piModelList } from "../src/engines/pi/PiProbe";
import { openPiSession, type PiSession } from "../src/engines/pi/PiSession";
import { runPromise } from "../src/errors";
import { processTable } from "../src/processes";
import {
  assistantEnd,
  assistantStart,
  piSessionInput,
  prompt,
  textDelta,
  thinkingDelta,
  toolCall,
  toolEnd,
  toolStart,
  withControlledPi,
  type ControlledPi,
  type PiScenario,
} from "./controlled-pi";

const piAccount: AgentAccount = {
  id: "5b0d3c1e-8f7a-4e2b-9c6d-1a2b3c4d5e6f",
  harnessId: "pi",
  name: "Pi default",
  enabled: true,
  configDirectory: null,
};

type During = (session: PiSession, event: EngineEvent) => Effect.Effect<void, unknown>;

const decodePid = Schema.decodeUnknownOption(Schema.Number);

const consume = (session: PiSession, scenario: PiScenario, during?: During) =>
  Effect.gen(function* () {
    const events: EngineEvent[] = [];

    yield* session.startTurn({ prompt: prompt(scenario) });

    const exit = yield* session.events.pipe(
      Stream.tap((event) =>
        Effect.andThen(
          Effect.sync(() => events.push(event)),
          during ? during(session, event) : Effect.void,
        ),
      ),
      Stream.runDrain,
      Effect.exit,
    );

    return {
      events,
      failure: Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined,
    };
  });

const turn = (input: OpenSessionInput, scenario: PiScenario, during?: During) =>
  runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const session = yield* openPiSession(input);
        const result = yield* consume(session, scenario, during);

        return { ...result, resumeToken: yield* session.resumeToken };
      }),
    ),
  );

const opening = (input: OpenSessionInput) =>
  runPromise(Effect.scoped(Effect.flip(openPiSession(input))));

const sessionFile = (pi: ControlledPi) => path.join(pi.directory, "controlled-pi-session.jsonl");

const opened = (pi: ControlledPi): EngineEvent[] => [
  { type: "turn.started" },
  { type: "generation.started", sessionId: "controlled-session" },
  { type: "session.ready", resumeToken: { engine: "pi", value: sessionFile(pi) } },
];

const usage = (complete: boolean, tokens = [0, 0, 0, 0], cost = 0): EngineEvent => ({
  type: "usage.reported",
  report: {
    complete,
    costUsd: cost,
    durationMs: expect.any(Number),
    apiDurationMs: null,
    models: [
      {
        model: "controlled/model",
        costUsd: cost,
        inputTokens: tokens[0]!,
        outputTokens: tokens[1]!,
        cacheReadTokens: tokens[2]!,
        cacheWriteTokens: tokens[3]!,
      },
    ],
  },
  sessionId: "controlled-session",
  cumulative: true,
});

describe("Pi engine session", () => {
  test("streams thinking, text and a tool call, then reports cumulative usage", () =>
    withControlledPi(async (pi) => {
      const { events, failure, resumeToken } = await turn(piSessionInput(pi), {
        steps: [
          assistantStart(),
          thinkingDelta("Plan the pantry."),
          textDelta("Checking the shelves."),
          toolCall("call-1", "bash"),
          assistantEnd("toolUse"),
          toolStart("call-1", "bash", { command: "ls -la" }),
          toolEnd("call-1", "bash"),
          assistantStart(),
          textDelta("Done."),
          assistantEnd("stop"),
        ],
        usage: { input: 120, output: 45, cacheRead: 30, cacheWrite: 5, cost: 0.0125 },
      });

      expect(failure).toBeUndefined();
      expect(resumeToken).toEqual(Option.some({ engine: "pi", value: sessionFile(pi) }));
      expect(events).toEqual([
        ...opened(pi),
        { type: "reasoning.delta", text: "Plan the pantry." },
        { type: "message.delta", text: "Checking the shelves." },
        {
          type: "tool.updated",
          kind: "execute",
          activity: { callId: "call-1", toolName: "bash", status: "pending", operation: {} },
        },
        {
          type: "tool.updated",
          kind: "execute",
          activity: {
            callId: "call-1",
            toolName: "bash",
            status: "running",
            operation: { command: "ls -la" },
          },
        },
        {
          type: "tool.updated",
          kind: "execute",
          activity: {
            callId: "call-1",
            toolName: "bash",
            status: "completed",
            operation: { command: "ls -la" },
          },
        },
        { type: "message.delta", text: "\n\n" },
        { type: "message.delta", text: "Done." },
        usage(true, [120, 45, 30, 5], 0.0125),
        { type: "turn.completed", structuredOutput: undefined, status: "completed" },
      ]);

      const [launch] = await pi.log();

      expect(launch?.argv).toEqual(["--mode", "rpc", "--no-approve"]);
    }));

  test("refuses to open on Pi 0.73.1 with an update message", () =>
    withControlledPi(async (pi) => {
      const refusal = await opening({
        ...piSessionInput(pi),
        environment: {
          ...piSessionInput(pi).environment,
          CHEF_PI_VERSION: "0.73.1",
        },
      });

      expect(refusal).toBeInstanceOf(EngineUnavailable);
      expect(String(refusal)).toContain("Pi 0.73.1 is not supported");
      expect(String(refusal)).toContain(">=0.79.0");
      expect(String(refusal)).toContain("Update Pi");
      expect(await pi.log()).toEqual([]);
    }));

  test("refuses to open on Pi 0.79.0-beta.1 (prerelease below 0.79.0)", () =>
    withControlledPi(async (pi) => {
      const refusal = await opening({
        ...piSessionInput(pi),
        environment: {
          ...piSessionInput(pi).environment,
          CHEF_PI_VERSION: "0.79.0-beta.1",
        },
      });

      expect(refusal).toBeInstanceOf(EngineUnavailable);
      expect(String(refusal)).toContain("Pi 0.79.0-beta.1 is not supported");
      expect(String(refusal)).toContain(">=0.79.0");
      expect(String(refusal)).toContain("Update Pi");
      expect(await pi.log()).toEqual([]);
    }));

  test("opens on Pi 0.79.0 with --no-approve and completes a turn", () =>
    withControlledPi(async (pi) => {
      const input = {
        ...piSessionInput(pi),
        environment: {
          ...piSessionInput(pi).environment,
          CHEF_PI_VERSION: "0.79.0",
        },
      };

      const { events, failure } = await turn(input, {
        steps: [assistantStart(), textDelta("Hello from 0.79."), assistantEnd()],
      });

      expect(failure).toBeUndefined();
      expect(events.at(-1)).toEqual({
        type: "turn.completed",
        structuredOutput: undefined,
        status: "completed",
      });

      const [launch] = await pi.log();

      expect(launch?.argv).toEqual(["--mode", "rpc", "--no-approve"]);
    }));

  test("opens on Pi 1.1.0 with --no-approve and completes a turn", () =>
    withControlledPi(async (pi) => {
      const input = {
        ...piSessionInput(pi),
        environment: {
          ...piSessionInput(pi).environment,
          CHEF_PI_VERSION: "1.1.0",
        },
      };

      const { events, failure } = await turn(input, {
        steps: [assistantStart(), textDelta("Hello from 1.1."), assistantEnd()],
      });

      expect(failure).toBeUndefined();
      expect(events.at(-1)).toEqual({
        type: "turn.completed",
        structuredOutput: undefined,
        status: "completed",
      });

      const [launch] = await pi.log();

      expect(launch?.argv).toEqual(["--mode", "rpc", "--no-approve"]);
    }));

  test("interrupt aborts Pi and ends the turn as interrupted with the caller's reason", () =>
    withControlledPi(async (pi) => {
      const reason = new Error("Run stopped by you.");
      const { events, failure } = await turn(
        piSessionInput(pi),
        { steps: [assistantStart(), textDelta("Working."), { await: "abort" }] },
        (session, event) =>
          event.type === "message.delta" ? session.interrupt(reason) : Effect.void,
      );

      expect(failure).toBeInstanceOf(EngineTurnFailed);
      expect(failure instanceof EngineTurnFailed && failure.cause).toBe(reason);
      expect(events.slice(-2)).toEqual([
        usage(false),
        { type: "turn.completed", structuredOutput: undefined, status: "interrupted" },
      ]);

      expect((await pi.log()).filter((entry) => entry.type === "abort")).toHaveLength(1);
    }));

  test("Stop still reports usage when get_session_stats answers after a slow window", () =>
    withControlledPi(async (pi) => {
      const reason = new Error("Run stopped by you.");
      const input = {
        ...piSessionInput(pi),
        environment: {
          ...piSessionInput(pi).environment,
          CHEF_PI_STATS_DELAY_MS: "2500",
        },
      };

      const started = Date.now();
      const { events, failure } = await turn(
        input,
        { steps: [assistantStart(), textDelta("Working."), { await: "abort" }] },
        (session, event) =>
          event.type === "message.delta" ? session.interrupt(reason) : Effect.void,
      );

      expect(failure).toBeInstanceOf(EngineTurnFailed);
      expect(failure instanceof EngineTurnFailed && failure.cause).toBe(reason);
      expect(events.slice(-2)).toEqual([
        usage(false),
        { type: "turn.completed", structuredOutput: undefined, status: "interrupted" },
      ]);

      expect(Date.now() - started).toBeGreaterThanOrEqual(2_400);
      expect(Date.now() - started).toBeLessThan(6_000);
    }));

  test("a Pi RPC that never answers fails within the request timeout and is killed", () =>
    withControlledPi(async (pi) => {
      const input = {
        ...piSessionInput(pi),
        environment: { ...piSessionInput(pi).environment, CHEF_PI_SILENT: "get_state" },
      };

      const started = Date.now();
      const error = await runPromise(
        Effect.scoped(Effect.flip(openPiSession(input, "300 millis"))),
      );

      expect(error).toBeInstanceOf(EngineUnavailable);
      expect(error instanceof EngineUnavailable && error.message).toContain("get_state");
      expect(Date.now() - started).toBeLessThan(5_000);

      const launches = (await pi.log()).filter((entry) => entry.argv !== undefined);
      const pid = launches[0]?.pid;

      expect(typeof pid).toBe("number");

      const table = await processTable();

      expect(table.some((entry) => entry.pid === pid)).toBe(false);
    }));

  test(
    "Stop while get_session_stats never answers still ends the turn",
    () =>
      withControlledPi(async (pi) => {
        const reason = new Error("Run stopped by you.");
        const input = {
          ...piSessionInput(pi),
          environment: {
            ...piSessionInput(pi).environment,
            CHEF_PI_SILENT: "get_session_stats",
          },
        };

        const started = Date.now();
        const { events, failure } = await turn(
          input,
          { steps: [assistantStart(), textDelta("Working."), { await: "abort" }] },
          (session, event) =>
            event.type === "message.delta" ? session.interrupt(reason) : Effect.void,
        );

        expect(failure).toBeInstanceOf(EngineTurnFailed);
        expect(failure instanceof EngineTurnFailed && failure.cause).toBe(reason);
        expect(events.at(-1)).toEqual({
          type: "turn.completed",
          structuredOutput: undefined,
          status: "interrupted",
        });

        expect(events.some((event) => event.type === "usage.reported")).toBe(false);
        expect(Date.now() - started).toBeGreaterThanOrEqual(4_500);
        expect(Date.now() - started).toBeLessThan(8_000);
      }),
    { timeout: 15_000 },
  );

  test("Stop kills a Pi that ignores abort around the 3s grace", () =>
    withControlledPi(async (pi) => {
      const reason = new Error("Run stopped by you.");
      const input = {
        ...piSessionInput(pi),
        environment: {
          ...piSessionInput(pi).environment,
          CHEF_PI_SILENT: "abort",
        },
      };

      const started = Date.now();
      const { events, failure } = await turn(
        input,
        { steps: [assistantStart(), textDelta("Working."), { await: "abort" }] },
        (session, event) =>
          event.type === "message.delta" ? session.interrupt(reason) : Effect.void,
      );

      const elapsed = Date.now() - started;

      expect(failure).toBeInstanceOf(EngineTurnFailed);
      expect(failure instanceof EngineTurnFailed && failure.cause).toBe(reason);
      expect(events.at(-1)).toEqual({
        type: "turn.completed",
        structuredOutput: undefined,
        status: "interrupted",
      });

      expect(elapsed).toBeGreaterThanOrEqual(2_500);
      expect(elapsed).toBeLessThan(5_000);

      const launches = (await pi.log()).filter((entry) => entry.argv !== undefined);
      const pid = Option.getOrThrow(decodePid(launches[0]?.pid));

      expect(
        (await processTable()).some((entry) => entry.pid === pid && !entry.state.startsWith("Z")),
      ).toBe(false);
    }));

  test("Stop does not kill a healthy Pi that finishes abort within ~1.5s", () =>
    withControlledPi(async (pi) => {
      const reason = new Error("Run stopped by you.");

      const result = await runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const session = yield* openPiSession(piSessionInput(pi));
            const events: EngineEvent[] = [];
            let failure: unknown;

            yield* session.startTurn({
              prompt: prompt({
                steps: [
                  assistantStart(),
                  textDelta("Working."),
                  { await: "abort", delayMs: 1_500 },
                ],
              }),
            });

            const started = Date.now();
            const exit = yield* session.events.pipe(
              Stream.tap((event) =>
                Effect.gen(function* () {
                  events.push(event);

                  if (event.type === "message.delta") yield* session.interrupt(reason);
                }),
              ),
              Stream.runDrain,
              Effect.exit,
            );

            const elapsed = Date.now() - started;

            if (Exit.isFailure(exit)) failure = Cause.squash(exit.cause);

            const launches = (yield* Effect.promise(() => pi.log())).filter(
              (entry) => entry.argv !== undefined,
            );

            const pid = Option.getOrThrow(decodePid(launches[0]?.pid));
            const msPastAbortGrace = 3_500 - (Date.now() - started);

            if (msPastAbortGrace > 0) yield* Effect.promise(() => Bun.sleep(msPastAbortGrace));

            const table = yield* Effect.promise(() => processTable());
            const survivedAbortGrace = table.some(
              (entry) => entry.pid === pid && !entry.state.startsWith("Z"),
            );

            return { events, failure, elapsed, survivedAbortGrace, pid };
          }),
        ),
      );

      expect(result.failure).toBeInstanceOf(EngineTurnFailed);
      expect(result.failure instanceof EngineTurnFailed && result.failure.cause).toBe(reason);
      expect(result.events.at(-1)).toEqual({
        type: "turn.completed",
        structuredOutput: undefined,
        status: "interrupted",
      });

      expect(result.elapsed).toBeGreaterThanOrEqual(1_200);
      expect(result.elapsed).toBeLessThan(2_800);
      expect(result.survivedAbortGrace).toBe(true);
      expect((await pi.log()).filter((entry) => entry.type === "abort")).toHaveLength(1);
    }));

  test("a Stop while Pi is still opening ends runAgent with the reason", () =>
    withControlledPi(async (pi) => {
      const controller = new AbortController();
      const reason = new Error("Run stopped by you.");

      const environment = {
        ...process.env,
        CHEF_PI_LOG: pi.logFile,
        CHEF_PI_SILENT: "get_state",
      };

      const running = runAgent({
        harnessId: "pi",
        executable: pi.executable,
        environment,
        model: null,
        effort: null,
        fastMode: false,
        launchArguments: [],
        autoCompactWindow: null,
        prompt: prompt({ steps: [assistantStart(), assistantEnd()] }),
        cwd: pi.directory,
        directories: [],
        resume: null,
        signal: controller.signal,
        onApproval: async () => ({ decision: "deny" as const }),
      }).catch((cause: unknown) => cause);

      while (!(await pi.log()).some((entry) => entry.type === "get_state")) await Bun.sleep(20);

      controller.abort(reason);

      expect(await running).toBe(reason);
    }));

  test("an assistant error ends the turn as failed with Pi's message", () =>
    withControlledPi(async (pi) => {
      const { events, failure } = await turn(piSessionInput(pi), {
        steps: [assistantStart(), textDelta("Trying."), assistantEnd("error", "429 rate limited")],
      });

      expect(failure instanceof EngineTurnFailed && failure.cause).toEqual(
        new Error("429 rate limited"),
      );

      expect(events.at(-1)).toEqual({
        type: "turn.completed",
        structuredOutput: undefined,
        status: "failed",
        error: "429 rate limited",
      });
    }));

  test("a prompt Pi rejects, such as a missing API key, fails the turn instead of hanging", () =>
    withControlledPi(async (pi) => {
      const { events, failure } = await turn(piSessionInput(pi), {
        promptError: "No API key found for the selected model.",
      });

      expect(failure instanceof EngineTurnFailed && failure.cause).toEqual(
        new Error("No API key found for the selected model."),
      );

      expect(events).toEqual([
        ...opened(pi),
        usage(false),
        {
          type: "turn.completed",
          structuredOutput: undefined,
          status: "failed",
          error: "No API key found for the selected model.",
        },
      ]);
    }));

  test("cancels extension dialogs, surfaces them and notifications as notices, ignores UI chrome", () =>
    withControlledPi(async (pi) => {
      const { events, failure } = await turn(piSessionInput(pi), {
        steps: [
          assistantStart(),
          {
            type: "extension_ui_request",
            id: "ui-1",
            method: "confirm",
            title: "Allow rm -rf?",
            message: "This deletes the pantry.",
          },
          { await: "extension_ui_response", id: "ui-1" },
          {
            type: "extension_ui_request",
            id: "ui-2",
            method: "notify",
            message: "Lint passed.",
            notifyType: "info",
          },
          {
            type: "extension_ui_request",
            id: "ui-3",
            method: "setStatus",
            statusKey: "lint",
            statusText: "busy",
          },
          assistantEnd(),
        ],
      });

      expect(failure).toBeUndefined();
      expect(events.slice(3, -2)).toEqual([
        {
          type: "notice",
          level: "warning",
          text: 'A Pi extension asked "Allow rm -rf?". Chef cancelled it because Pi runs in auto mode without dialogs.',
        },
        {
          type: "message.delta",
          text: 'extension answered {"type":"extension_ui_response","id":"ui-1","cancelled":true}',
        },
        { type: "notice", level: "info", text: "Lint passed." },
      ]);

      expect((await pi.log()).filter((entry) => entry.type === "extension_ui_response")).toEqual([
        { type: "extension_ui_response", id: "ui-1", cancelled: true },
      ]);
    }));

  test("resumes through switch_session with the session file path as the token", () =>
    withControlledPi(async (pi) => {
      const file = path.join(pi.directory, "mission-7.jsonl");
      const { events, resumeToken } = await turn(piSessionInput(pi, { resume: file }), {
        steps: [assistantStart(), textDelta("Back."), assistantEnd()],
      });

      expect(resumeToken).toEqual(Option.some({ engine: "pi", value: file }));
      expect(events.slice(0, 3)).toEqual([
        { type: "turn.started" },
        { type: "generation.started", sessionId: "resumed-mission-7.jsonl" },
        { type: "session.ready", resumeToken: { engine: "pi", value: file } },
      ]);

      expect((await pi.log()).find((entry) => entry.type === "switch_session")).toMatchObject({
        sessionPath: file,
      });
    }));

  test("a resume Pi refuses or an extension cancels fails the session with a typed error", () =>
    withControlledPi(async (pi) => {
      const missing = await opening(piSessionInput(pi, { resume: "/gone/missing.jsonl" }));
      const cancelled = await opening(piSessionInput(pi, { resume: "/kept/cancelled.jsonl" }));

      expect(missing).toBeInstanceOf(EngineProtocolError);
      expect(missing.message).toContain("Session cwd does not exist");
      expect(cancelled).toEqual(
        new EngineProtocolError({
          message: "A Pi extension cancelled resuming this conversation.",
        }),
      );
    }));

  test("refuses structured output before starting Pi", () =>
    withControlledPi(async (pi) => {
      const refusal = await opening({ ...piSessionInput(pi), schema: { type: "object" } });

      expect(refusal).toBeInstanceOf(EngineOptionUnsupported);
      expect(refusal instanceof EngineOptionUnsupported && refusal.option).toBe("structuredOutput");

      expect(await pi.log()).toEqual([]);
    }));

  test("refuses to open when Pi's version is empty or unreadable", () =>
    withControlledPi(async (pi) => {
      const empty = await opening({
        ...piSessionInput(pi),
        environment: { ...piSessionInput(pi).environment, CHEF_PI_VERSION: "" },
      });

      const garbage = await opening({
        ...piSessionInput(pi),
        environment: { ...piSessionInput(pi).environment, CHEF_PI_VERSION: "not-a-version" },
      });

      expect(empty).toBeInstanceOf(EngineUnavailable);
      expect(garbage).toBeInstanceOf(EngineUnavailable);
      expect(String(empty)).toContain("couldn't read this Pi's version");
      expect(String(garbage)).toContain("couldn't read this Pi's version");
      expect(await pi.log()).toEqual([]);
    }));

  test("the shared option check refuses ask approvals, plan mode and fast mode for Pi", () => {
    const requested: RequestedEngineOptions = {
      effort: "high",
      fastMode: false,
      planMode: false,
      approvalMode: "auto",
    };

    const refused = (options: Partial<RequestedEngineOptions>) =>
      unsupportedEngineOption(piDriver, { ...requested, ...options })?.option;

    expect(refused({})).toBeUndefined();
    expect(refused({ approvalMode: "ask" })).toBe("approvalMode");
    expect(refused({ planMode: true })).toBe("planMode");
    expect(refused({ fastMode: true })).toBe("fastMode");
  });

  test("selects the model and thinking level, and refuses options Pi can't honour", () =>
    withControlledPi(async (pi) => {
      const outcomes = await runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const session = yield* openPiSession(
              piSessionInput(pi, { model: "controlled/model", effort: "high" }),
            );

            return yield* Effect.forEach(
              [
                { model: "sonnet" },
                { model: "other/missing" },
                { model: "other/plain", effort: "low" },
              ],
              (options) =>
                session.setOptions(options).pipe(
                  Effect.as("applied"),
                  Effect.catch((error) => Effect.succeed(error.message)),
                ),
            );
          }),
        ),
      );

      expect(outcomes).toEqual([
        'Pi selects models as provider/model, so it can\'t use "sonnet".',
        "Model not found: other/missing",
        "applied",
      ]);

      expect(
        (await pi.log())
          .filter((entry) => entry.type === "set_model" || entry.type === "set_thinking_level")
          .map(({ id: _id, ...command }) => command),
      ).toEqual([
        { type: "set_model", provider: "controlled", modelId: "model" },
        { type: "set_thinking_level", level: "high" },
        { type: "set_model", provider: "other", modelId: "missing" },
        { type: "set_model", provider: "other", modelId: "plain" },
        { type: "set_thinking_level", level: "low" },
      ]);
    }));

  test("steers and queues follow-ups during a turn, and keeps one process across turns", () =>
    withControlledPi(async (pi) => {
      const { first, second, outside } = await runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const session = yield* openPiSession(piSessionInput(pi));
            const outside = yield* Effect.flip(session.steer({ prompt: "Too early." }));
            const first = yield* consume(
              session,
              { steps: [assistantStart(), textDelta("Working."), { await: "abort" }] },
              (current, event) =>
                event.type === "message.delta"
                  ? current
                      .steer({ prompt: "Use pnpm." })
                      .pipe(
                        Effect.andThen(current.followUp({ prompt: "Then summarize." })),
                        Effect.andThen(current.interrupt()),
                      )
                  : Effect.void,
            );

            const second = yield* consume(session, {
              steps: [assistantStart(), textDelta("Again."), assistantEnd()],
            });

            return { first, second, outside };
          }),
        ),
      );

      expect(outside).toEqual(new EngineProtocolError({ message: "Pi has no running turn." }));
      expect(first.failure instanceof EngineTurnFailed && first.failure.cause).toEqual(
        new Error("Pi stopped the turn."),
      );

      expect(second.failure).toBeUndefined();
      expect(second.events.slice(0, 3)).toEqual([
        { type: "turn.started" },
        { type: "generation.started", sessionId: "controlled-session" },
        { type: "message.delta", text: "Again." },
      ]);

      const log = await pi.log();

      expect(log.filter((entry) => entry.argv)).toHaveLength(1);
      expect(
        log
          .filter((entry) => entry.type === "steer" || entry.type === "follow_up")
          .map(({ type, message }) => ({ type, message })),
      ).toEqual([
        { type: "steer", message: "Use pnpm." },
        { type: "follow_up", message: "Then summarize." },
      ]);
    }));

  test("one turn at a time, and respond fails because Pi asks for no approvals", () =>
    withControlledPi(async (pi) => {
      const { second, respond } = await runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const session = yield* openPiSession(piSessionInput(pi));

            yield* session.startTurn({ prompt: prompt({ steps: [{ await: "abort" }] }) });

            return {
              second: yield* Effect.flip(session.startTurn({ prompt: prompt({}) })),
              respond: yield* Effect.flip(
                session.respond("1", Effect.succeed({ decision: "allow" })),
              ),
            };
          }),
        ),
      );

      expect(second).toBeInstanceOf(EngineProtocolError);
      expect(respond).toBeInstanceOf(EngineProtocolError);
    }));

  test("a crash fails the turn with Pi's stderr tail and the process is gone", () =>
    withControlledPi(async (pi) => {
      const { failure, afterwards } = await runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const session = yield* openPiSession(piSessionInput(pi));
            const result = yield* consume(session, {
              steps: [assistantStart(), textDelta("Half"), { exit: 3, stderr: "pi exploded" }],
            });

            return {
              ...result,
              afterwards: yield* Effect.flip(session.startTurn({ prompt: prompt({}) })),
            };
          }),
        ),
      );

      const crash = failure instanceof EngineTurnFailed ? failure.cause : undefined;

      expect(crash).toBeInstanceOf(EngineCrashed);
      expect(crash instanceof EngineCrashed && [crash.exitCode, crash.stderrTail]).toEqual([
        3,
        "pi exploded",
      ]);

      expect(afterwards).toBeInstanceOf(EngineProtocolError);
    }));

  test("closing the scope mid-turn stops the Pi process", () =>
    withControlledPi(async (pi) => {
      await runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const session = yield* openPiSession(piSessionInput(pi));

            yield* session.startTurn({
              prompt: prompt({ steps: [assistantStart(), textDelta("Hold."), { await: "abort" }] }),
            });

            yield* session.events.pipe(
              Stream.takeUntil((event) => event.type === "message.delta"),
              Stream.runDrain,
            );
          }),
        ),
      );

      const [launch] = await pi.log();
      const table = await processTable();

      expect(launch?.pid).toEqual(expect.any(Number));

      expect(table.some((entry) => entry.pid === launch?.pid && !entry.state.startsWith("Z"))).toBe(
        false,
      );
    }));
});

describe("Pi driver", () => {
  test("is registered for the pi harness with auto-only capabilities", async () => {
    const driver = await runPromise(EngineRegistry.get("pi"));

    expect(driver).toBe(piDriver);
    expect(driver.kind).toBe("pi");
    expect(driver.capabilities.approvals).toEqual({
      enforcement: "none",
      command: false,
      fileEdit: false,
      questions: false,
      planMode: false,
    });
  });

  test("detects Pi through the shared detect, checks the RPC contract once and reads providers and models", () =>
    withControlledPi(async (pi) => {
      clearDetectionCache();

      const environment = { ...process.env, CHEF_PI_LOG: pi.logFile };
      const launches = async () =>
        (await pi.log()).filter((entry) => entry.argv !== undefined).length;

      const detected = await piDriver.accounts.detect(environment, pi.executable);
      const afterFirst = await launches();
      const again = await piDriver.accounts.detect(environment, pi.executable);

      expect(detected).toEqual({
        id: "pi",
        name: "Pi",
        available: true,
        version: "1.3.0",
        message: null,
        executable: await realpath(pi.executable),
      });

      expect(again).toEqual(detected);
      expect(afterFirst).toBe(1);
      expect(await launches()).toBe(1);

      clearDetectionCache();
      await piDriver.accounts.detect(environment, pi.executable);

      expect(await launches()).toBe(2);

      const probe = { executable: detected.executable!, environment, cwd: pi.directory };
      const [status, models] = await Promise.all([
        piDriver.accounts.authStatus(piAccount, environment, detected),
        piDriver.accounts.models({ ...probe, signal: new AbortController().signal }),
      ]);

      expect(status).toEqual({
        agentAccountId: piAccount.id,
        available: true,
        authentication: "ready",
        authKind: "other",
        identity: null,
        subscriptionType: null,
        version: "1.3.0",
        message:
          "Pi uses its own provider sign-ins (controlled, other). Billing depends on each provider.",
      });

      expect(models).toEqual({
        models: [
          {
            id: "controlled/model",
            name: "Controlled Model",
            description: "controlled",
            fastMode: false,
            reasoning: true,
            effortLevels: ["low", "medium", "high", "xhigh"],
          },
          {
            id: "other/plain",
            name: "plain",
            description: "other",
            fastMode: false,
            reasoning: false,
            effortLevels: [],
          },
        ],
        defaultModel: null,
      });
    }));

  test("reads Pi's raw providers and models over RPC", () =>
    withControlledPi(async (pi) => {
      const installation = { executable: pi.executable, version: "1.3.0" };
      const input = { environment: process.env };
      const [auth, models] = await Promise.all([
        runPromise(piAuthStatus(installation, input)),
        runPromise(piModelList(installation, input)),
      ]);

      expect(auth).toEqual({ state: "configured", providers: ["controlled", "other"] });
      expect(models).toEqual([
        {
          id: "controlled/model",
          name: "Controlled Model",
          provider: "controlled",
          effortLevels: ["off", "low", "medium", "high", "xhigh"],
          images: true,
        },
        { id: "other/plain", name: "plain", provider: "other", effortLevels: [], images: false },
      ]);
    }));

  test("marks Pi unavailable outside the supported range or when it refuses --mode rpc", () =>
    withControlledPi(async (pi) => {
      clearDetectionCache();

      const old = await piDriver.accounts.detect(
        { ...process.env, CHEF_PI_VERSION: "0.73.1" },
        pi.executable,
      );

      clearDetectionCache();

      const refusing = await piDriver.accounts.detect(
        { ...process.env, CHEF_PI_RPC: "refuse" },
        pi.executable,
      );

      const missing = await piDriver.accounts.detect(process.env, path.join(pi.directory, "nope"));

      expect(old).toMatchObject({
        available: false,
        version: "0.73.1",
        message:
          "Pi 0.73.1 is not supported; Chef needs Pi >=0.79.0 with --no-approve (project trust). Update Pi, then try again.",
      });

      expect(refusing).toMatchObject({ available: false, version: "1.3.0" });
      expect(refusing.message).toStartWith(
        "Pi 1.3.0 is installed but didn't answer in --mode rpc.",
      );

      expect(missing).toMatchObject({ available: false, executable: null });
      expect(await piDriver.accounts.detect(process.env, pi.executable)).toMatchObject({
        available: true,
      });
    }));

  test("has no profiles, no quota and no sign-in Chef can run", async () => {
    expect(piDriver.accounts.supportsProfiles).toBe(false);
    expect(piDriver.accounts.loginTarget).toBeNull();
    expect(
      await piDriver.accounts.usage({
        executable: "pi",
        environment: process.env,
        cwd: process.cwd(),
        signal: new AbortController().signal,
      }),
    ).toMatchObject({ status: "not-applicable", windows: [] });
  });

  test("runAgent runs Pi in auto mode when no approval mode is given and refuses ask before launching it", () =>
    withControlledPi(async (pi) => {
      const texts: string[] = [];
      const sessions: string[] = [];
      const request = {
        harnessId: "pi" as const,
        executable: pi.executable,
        environment: { ...process.env, CHEF_PI_LOG: pi.logFile },
        model: null,
        effort: null,
        fastMode: false,
        launchArguments: [],
        autoCompactWindow: null,
        prompt: prompt({ steps: [assistantStart(), textDelta("Hello from Pi."), assistantEnd()] }),
        cwd: pi.directory,
        directories: [],
        resume: null,
        signal: new AbortController().signal,
        onApproval: async () => ({ decision: "deny" as const }),
        onText: async (text: string) => {
          texts.push(text);
        },
        onSession: async (session: string) => {
          sessions.push(session);
        },
      };

      await runAgent(request);

      const launches = (await pi.log()).filter((entry) => entry.argv !== undefined).length;
      const refused = await runAgent({ ...request, approvalMode: "ask" }).catch(
        (cause: unknown) => cause,
      );

      expect(refused).toBeInstanceOf(EngineOptionUnsupported);
      expect(refused instanceof EngineOptionUnsupported && refused.option).toBe("approvalMode");
      expect((await pi.log()).filter((entry) => entry.argv !== undefined).length).toBe(launches);
      expect(texts).toEqual(["Hello from Pi."]);
      expect(sessions).toEqual([sessionFile(pi)]);
    }));
});
