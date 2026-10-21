/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";
import { realpath } from "node:fs/promises";
import path from "node:path";

import { Cause, Effect, Exit, Option, Stream } from "effect";

import { runAgent } from "../src/agents";
import {
  EngineOptionUnsupported,
  EngineProtocolError,
  EngineTurnFailed,
  type EngineEvent,
  type OpenSessionInput,
} from "../src/engines/Engine";
import { EngineCrashed } from "../src/engines/EngineProcess";
import { EngineRegistry } from "../src/engines/EngineRegistry";
import { piDriver } from "../src/engines/pi/PiDriver";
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

type During = (session: PiSession, event: EngineEvent) => Effect.Effect<void, unknown>;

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
      const file = path.join(pi.directory, "thread-7.jsonl");
      const { events, resumeToken } = await turn(piSessionInput(pi, { resume: file }), {
        steps: [assistantStart(), textDelta("Back."), assistantEnd()],
      });

      expect(resumeToken).toEqual(Option.some({ engine: "pi", value: file }));
      expect(events.slice(0, 3)).toEqual([
        { type: "turn.started" },
        { type: "generation.started", sessionId: "resumed-thread-7.jsonl" },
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

  test("refuses ask approvals, plan mode and structured output before starting Pi", () =>
    withControlledPi(async (pi) => {
      const base = piSessionInput(pi);
      const refusals = await Promise.all([
        opening(piSessionInput(pi, { approvalMode: "ask" })),
        opening({ ...base, options: { ...base.options, approvalMode: undefined } }),
        opening(piSessionInput(pi, { planMode: true })),
        opening({ ...base, schema: { type: "object" } }),
      ]);

      expect(
        refusals.map((error) => error instanceof EngineOptionUnsupported && error.option),
      ).toEqual(["approvalMode", "approvalMode", "mode", "structuredOutput"]);

      expect(await pi.log()).toEqual([]);
    }));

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
                { approvalMode: "ask" as const },
                { planMode: true },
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
        "Pi runs tools without asking for approval, so Chef runs it in auto mode only.",
        "Pi has no plan mode.",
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
      expect(respond).toBeInstanceOf(EngineOptionUnsupported);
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

  test("detects Pi, checks the RPC contract and reads providers and models", () =>
    withControlledPi(async (pi) => {
      const input = { environment: process.env, binaryPath: pi.executable };
      const installation = await runPromise(piDriver.detect(input));
      const [auth, models] = await Promise.all([
        runPromise(piDriver.authStatus(installation, input)),
        runPromise(piDriver.models(installation, input)),
      ]);

      expect(installation).toEqual({ executable: await realpath(pi.executable), version: "1.3.0" });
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

  test("rejects a Pi release outside the supported range", () =>
    withControlledPi(async (pi) => {
      const error = await runPromise(
        Effect.flip(
          piDriver.detect({
            environment: { ...process.env, CHEF_PI_VERSION: "0.9.2" },
            binaryPath: pi.executable,
          }),
        ),
      );

      expect(error.message).toBe("Pi 0.9.2 is not supported; Chef supports Pi >=1.3.0 <2.0.0.");
    }));

  test("runAgent drives Pi through the registry only in auto approval mode", () =>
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

      const refused = await runAgent(request).catch((cause: unknown) => cause);

      await runAgent({ ...request, approvalMode: "auto" });

      expect(refused).toBeInstanceOf(EngineOptionUnsupported);
      expect(texts).toEqual(["Hello from Pi."]);
      expect(sessions).toEqual([sessionFile(pi)]);
    }));
});
