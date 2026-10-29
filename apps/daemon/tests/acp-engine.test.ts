/// <reference types="bun-types" />

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmod, copyFile, mkdtemp, readFile, realpath, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { ToolActivity } from "@chef/domain";
import { Cause, Duration, Effect, Exit, Option, Schema, Stream } from "effect";

import { runAgent, type AgentApprovalDecision, type AgentApprovalRequest } from "../src/agents";
import { acpDriver, ompDriver } from "../src/engines/acp/AcpDriver";
import { acpPresets } from "../src/engines/acp/AcpPresets";
import { cancelGrace } from "../src/engines/acp/AcpSession";
import {
  EngineProtocolError,
  EngineTurnFailed,
  type EngineEvent,
  type EngineSession,
  type OpenSessionInput,
  type ResumeToken,
} from "../src/engines/Engine";
import { clearDetectionCache } from "../src/engines/EngineDetect";
import { EngineCrashed } from "../src/engines/EngineProcess";
import { EngineRegistry } from "../src/engines/EngineRegistry";
import { processTable } from "../src/processes";

const agent = fileURLToPath(new URL("./fixtures/fake-acp-agent.mjs", import.meta.url));

type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json };

type Step = { readonly [key: string]: Json };

let directory: string;
let logPath: string;

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "chef-acp-"));
  logPath = path.join(directory, "agent.jsonl");
});

afterEach(() => rm(directory, { recursive: true, force: true }));

function sessionInput(
  flags: readonly string[] = [],
  overrides: Partial<OpenSessionInput> = {},
): OpenSessionInput {
  return {
    executable: agent,
    environment: { ...process.env, CHEF_TEST_ACP_LOG: logPath },
    launchArguments: flags,
    workspace: { cwd: directory, additionalDirectories: [] },
    options: { model: null, effort: null, fastMode: false, autoCompactWindow: null },
    resume: Option.none(),
    ...overrides,
  };
}

const LogEntry = Schema.Struct({
  pid: Schema.optional(Schema.Number),
  argv: Schema.optional(Schema.Unknown),
  id: Schema.optional(Schema.Unknown),
  method: Schema.optional(Schema.String),
  params: Schema.optional(Schema.Unknown),
  result: Schema.optional(Schema.Unknown),
});

const decodeLogEntry = Schema.decodeUnknownSync(Schema.fromJsonString(LogEntry));

async function agentLog() {
  return (await readFile(logPath, "utf8"))
    .trim()
    .split("\n")
    .map((line) => decodeLogEntry(line));
}

async function alive(pids: readonly number[]) {
  const table = await processTable();

  return pids.filter((pid) =>
    table.some((entry) => entry.pid === pid && !entry.state.startsWith("Z")),
  );
}

const run = (
  steps: readonly Step[],
  options: {
    readonly input?: OpenSessionInput;
    readonly onEvent?: (session: EngineSession, event: EngineEvent) => Effect.Effect<void>;
  } = {},
) =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const session = yield* ompDriver.openSession(options.input ?? sessionInput());
        const events: EngineEvent[] = [];

        yield* session.startTurn({ prompt: JSON.stringify(steps) });

        const exit = yield* session.events.pipe(
          Stream.tap((event) => {
            events.push(event);

            return options.onEvent?.(session, event) ?? Effect.void;
          }),
          Stream.runDrain,
          Effect.exit,
        );

        return { events, exit, resumeToken: yield* session.resumeToken };
      }),
    ),
  );

const answering =
  (decide: (request: AgentApprovalRequest) => AgentApprovalDecision) =>
  (session: EngineSession, event: EngineEvent) =>
    event.type === "approval.requested"
      ? session.respond(
          event.requestId,
          Effect.sync(() => decide(event.request)),
        )
      : Effect.void;

function failure(exit: Exit.Exit<void, unknown>) {
  if (Exit.isSuccess(exit)) throw new Error("The turn succeeded.");

  const error = Cause.squash(exit.cause);

  if (!(error instanceof EngineTurnFailed)) throw error;

  return error.cause;
}

const texts = (events: readonly EngineEvent[]) =>
  events.flatMap((event) => (event.type === "message.delta" ? [event.text] : []));

const chunk = (text: string) => ({
  update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } },
});

const permissionOptions = [
  { optionId: "allow", name: "Allow", kind: "allow_once" },
  { optionId: "always", name: "Always allow", kind: "allow_always" },
  { optionId: "reject", name: "Reject", kind: "reject_once" },
];

describe("ACP engine", () => {
  test("is registered for the OMP and OpenCode ACP presets", () => {
    expect(EngineRegistry.driver("omp")).toBe(ompDriver);
    expect(EngineRegistry.driver("opencode-acp").displayName).toBe("OpenCode (ACP fallback)");
  });

  test("routes omp and opencode-acp accounts to the ACP drivers and native OpenCode to its own driver", () => {
    expect(EngineRegistry.find("omp")).toBe(ompDriver);
    expect(EngineRegistry.find("opencode-acp")).toBe(EngineRegistry.driver("opencode-acp"));
    expect(EngineRegistry.find("opencode")).toBe(EngineRegistry.driver("opencode"));
  });

  test("streams reasoning, text, a tool call and usage, then completes the turn", async () => {
    const { events, exit, resumeToken } = await run([
      { update: { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Hmm." } } },
      {
        update: {
          sessionUpdate: "tool_call",
          toolCallId: "call-1",
          title: "Run ls",
          kind: "execute",
          status: "pending",
          rawInput: { command: "ls -la" },
        },
      },
      {
        update: { sessionUpdate: "tool_call_update", toolCallId: "call-1", status: "in_progress" },
      },
      { update: { sessionUpdate: "tool_call_update", toolCallId: "call-1", status: "completed" } },
      { update: { sessionUpdate: "plan", entries: [] } },
      { update: { sessionUpdate: "brand_new_update", anything: true } },
      chunk("Hello "),
      chunk("world"),
      {
        update: {
          sessionUpdate: "usage_update",
          used: 10,
          size: 100,
          cost: { amount: 0.25, currency: "USD" },
        },
      },
    ]);

    const token: ResumeToken = { engine: "omp", value: "fake-session-1", cwd: directory };
    const tool = (status: ToolActivity["status"]): EngineEvent => ({
      type: "tool.updated",
      activity: { callId: "call-1", toolName: "Run ls", status, operation: { command: "ls -la" } },
    });

    expect(Exit.isSuccess(exit)).toBe(true);
    expect(events).toEqual([
      { type: "turn.started" },
      { type: "generation.started", sessionId: "fake-session-1" },
      { type: "session.ready", resumeToken: token },
      { type: "reasoning.delta", text: "Hmm." },
      tool("pending"),
      tool("running"),
      tool("completed"),
      { type: "message.delta", text: "Hello " },
      { type: "message.delta", text: "world" },
      {
        type: "usage.reported",
        report: {
          complete: false,
          costUsd: 0.25,
          durationMs: null,
          apiDurationMs: null,
          models: [],
        },
        sessionId: "fake-session-1",
      },
      { type: "turn.completed", structuredOutput: undefined },
    ]);

    expect(resumeToken).toEqual(Option.some(token));

    const log = await agentLog();

    expect(log[0]?.argv).toEqual(["acp"]);
    expect(log.find((entry) => entry.method === "initialize")?.params).toEqual({
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
    });

    expect(log.find((entry) => entry.method === "session/new")?.params).toEqual({
      cwd: directory,
      mcpServers: [],
    });
  });

  test("keeps every update ahead of the prompt response that arrives in the same chunk", async () => {
    const { events, exit } = await run([{ burst: 300 }]);

    expect(Exit.isSuccess(exit)).toBe(true);
    expect(texts(events)).toEqual(Array.from({ length: 300 }, (_, index) => `${index},`));
    expect(events.at(-1)?.type).toBe("turn.completed");
  });

  test("asks Chef before a tool runs and answers with the chosen one-time option", async () => {
    const edited = path.join(directory, "src", "app.ts");
    const requests: AgentApprovalRequest[] = [];

    const { events, exit } = await run(
      [
        {
          update: {
            sessionUpdate: "tool_call",
            toolCallId: "edit-1",
            title: "Edit src/app.ts",
            kind: "edit",
            status: "pending",
            locations: [{ path: edited }],
          },
        },
        {
          permission: {
            toolCall: { toolCallId: "edit-1", rawInput: { path: edited, content: "x" } },
            options: permissionOptions,
          },
        },
        {
          permission: {
            toolCall: {
              toolCallId: "bash-1",
              title: "rm -rf build",
              kind: "execute",
              rawInput: { command: "rm -rf build" },
            },
            options: permissionOptions,
          },
        },
      ],
      {
        onEvent: answering((request) => {
          requests.push(request);

          return request.action?.kind === "command"
            ? { decision: "deny", message: "No." }
            : { decision: "allow" };
        }),
      },
    );

    expect(Exit.isSuccess(exit)).toBe(true);
    expect(requests.map(({ signal: _signal, ...request }) => request)).toEqual([
      {
        toolName: "Edit src/app.ts",
        input: JSON.stringify({ path: edited, content: "x" }),
        callId: "edit-1",
        action: { kind: "file-edit", path: edited },
      },
      {
        toolName: "rm -rf build",
        input: JSON.stringify({ command: "rm -rf build" }),
        callId: "bash-1",
        action: { kind: "command", command: "rm -rf build" },
      },
    ]);

    expect(texts(events)).toEqual(["permission:allow", "permission:reject"]);
    expect(events.filter((event) => event.type === "tool.updated")).toHaveLength(2);
  });

  test("never turns a relative or ambiguous edit into a rememberable file-edit action", async () => {
    const requests: AgentApprovalRequest[] = [];

    await run(
      [
        {
          permission: {
            toolCall: {
              toolCallId: "e1",
              title: "Edit",
              kind: "edit",
              rawInput: { path: "rel.ts" },
            },
            options: permissionOptions,
          },
        },
        {
          permission: {
            toolCall: {
              toolCallId: "e2",
              title: "Move",
              kind: "edit",
              locations: [{ path: "/a" }, { path: "/b" }],
            },
            options: permissionOptions,
          },
        },
      ],
      {
        onEvent: answering((request) => {
          requests.push(request);

          return { decision: "allow" };
        }),
      },
    );

    expect(requests.map((request) => request.action)).toEqual([undefined, undefined]);
  });

  test("cancels the turn with session/cancel and answers a pending approval as cancelled", async () => {
    const { events, exit } = await run(
      [
        {
          permission: {
            toolCall: { toolCallId: "bash-1", title: "make", kind: "execute" },
            options: permissionOptions,
          },
        },
        { waitForCancel: true },
      ],
      {
        onEvent: (session, event) =>
          event.type === "approval.requested"
            ? session.interrupt(new Error("Run stopped by you."))
            : Effect.void,
      },
    );

    expect(failure(exit)).toMatchObject({ message: "Run stopped by you." });
    expect(events.some((event) => event.type === "turn.completed")).toBe(false);

    const log = await agentLog();

    expect(log.find((entry) => entry.id === "agent-1" && entry.result)?.result).toEqual({
      outcome: { outcome: "cancelled" },
    });

    expect(log.some((entry) => entry.method === "session/cancel")).toBe(true);
    expect(await alive([log[0]?.pid ?? 0])).toEqual([]);
  });

  test(
    "kills an agent that ignores session/cancel once the grace period ends",
    async () => {
      const started = Date.now();
      const { exit } = await run([chunk("working"), { ignoreCancel: true }], {
        onEvent: (session, event) =>
          event.type === "message.delta" ? session.interrupt(new Error("Stopped.")) : Effect.void,
      });

      expect(failure(exit)).toMatchObject({ message: "Stopped." });
      expect(Date.now() - started).toBeGreaterThanOrEqual(Duration.toMillis(cancelGrace) - 100);
      expect(await alive([(await agentLog())[0]?.pid ?? 0])).toEqual([]);
    },
    Duration.toMillis(cancelGrace) + 10_000,
  );

  // SAFETY: on bun 1.3.x a young collection after Stop can free AbortSignal.reason of a tenured controller; whether a turn hits it depends on the heap, hence several turns.
  test("keeps Stop's reason when a collection runs between the interrupt and the end of the turn", async () => {
    const stop = () =>
      Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const session = yield* ompDriver.openSession(sessionInput());

            Bun.gc(true);
            yield* session.startTurn({
              prompt: JSON.stringify([chunk("working"), { waitForCancel: true }]),
            });

            return yield* session.events.pipe(
              Stream.tap((event) =>
                event.type === "message.delta"
                  ? Effect.sync(() => {
                      setTimeout(() => {
                        Effect.runSync(session.interrupt(new Error("Stopped.")));
                        Bun.gc(false);
                      }, 0);
                    })
                  : Effect.void,
              ),
              Stream.runDrain,
              Effect.exit,
            );
          }),
        ),
      );

    const messages: unknown[] = [];

    for (let turn = 0; turn < 20; turn++) messages.push(failure(await stop()));

    expect(messages).toEqual(Array.from({ length: 20 }, () => new Error("Stopped.")));
  });

  test("reports an agent that crashes mid-turn with its exit code and stderr", async () => {
    const { events, exit } = await run([
      chunk("partial"),
      { crash: { code: 3, stderr: "fatal: model exploded\n" } },
    ]);

    const cause = failure(exit);

    expect(texts(events)).toEqual(["partial"]);
    expect(cause).toBeInstanceOf(EngineCrashed);
    expect(cause).toMatchObject({ exitCode: 3, stderrTail: "fatal: model exploded\n" });
  });

  test("surfaces the agent's JSON-RPC error and failing stop reasons", async () => {
    const errored = await run([
      {
        error: { code: -32603, message: "Internal error", data: { details: "No model selected." } },
      },
    ]);

    const refused = await run([{ stop: "refusal" }]);

    expect(failure(errored.exit)).toMatchObject({
      message: "OMP: Internal error: No model selected.",
    });

    expect(failure(refused.exit)).toMatchObject({ message: "OMP refused to continue." });
  });

  test("resumes through session/load and drops the replayed history", async () => {
    const resume: ResumeToken = { engine: "omp", value: "fake-session-1", cwd: directory };
    const { events, exit } = await run([chunk("again")], {
      input: sessionInput(["--load-session"], { resume: Option.some(resume) }),
    });

    expect(Exit.isSuccess(exit)).toBe(true);
    expect(texts(events)).toEqual(["again"]);
    expect((await agentLog()).find((entry) => entry.method === "session/load")?.params).toEqual({
      cwd: directory,
      mcpServers: [],
      sessionId: "fake-session-1",
    });
  });

  test("refuses to resume when the agent doesn't advertise session/load", async () => {
    const resume: ResumeToken = { engine: "omp", value: "fake-session-1" };
    const exit = await Effect.runPromiseExit(
      Effect.scoped(ompDriver.openSession(sessionInput([], { resume: Option.some(resume) }))),
    );

    expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBeInstanceOf(EngineProtocolError);
  });

  test("fails an opening the agent never answers within the session timeout and stops it", async () => {
    const silent = acpDriver(acpPresets.omp, { sessionTimeout: Duration.millis(300) });
    const resume: ResumeToken = { engine: "omp", value: "fake-session-1" };
    const open = async (input: OpenSessionInput) => {
      const exit = await Effect.runPromiseExit(Effect.scoped(silent.openSession(input)));

      return Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined;
    };

    expect(await open(sessionInput(["--silent-session"]))).toEqual(
      new EngineProtocolError({ message: "OMP didn't open a session within 300ms." }),
    );

    expect(
      await open(
        sessionInput(["--silent-session", "--load-session"], { resume: Option.some(resume) }),
      ),
    ).toEqual(new EngineProtocolError({ message: "OMP didn't resume a session within 300ms." }));

    const pids = (await agentLog()).flatMap((entry) => (entry.pid ? [entry.pid] : []));

    expect(pids).toHaveLength(2);
    expect(await alive(pids)).toEqual([]);
  });

  test("a Stop while the agent is still opening a session ends runAgent with the reason", async () => {
    const controller = new AbortController();
    const reason = new Error("Run stopped by you.");
    const running = runAgent({
      harnessId: "omp",
      executable: agent,
      environment: { ...process.env, CHEF_TEST_ACP_LOG: logPath },
      model: null,
      effort: null,
      fastMode: false,
      launchArguments: ["--silent-session"],
      autoCompactWindow: null,
      prompt: "[]",
      cwd: directory,
      directories: [],
      resume: null,
      signal: controller.signal,
      onApproval: async () => ({ decision: "deny" as const }),
    }).catch((cause: unknown) => cause);

    while (!(await agentLog().catch(() => [])).some((entry) => entry.method === "session/new"))
      await Bun.sleep(20);

    controller.abort(reason);

    expect(await running).toBe(reason);
    expect(await alive([(await agentLog())[0]?.pid ?? 0])).toEqual([]);
  });

  test("refuses options the adapter can't honour before starting the agent", async () => {
    const exit = await Effect.runPromiseExit(
      Effect.scoped(ompDriver.openSession(sessionInput([], { schema: { type: "object" } }))),
    );

    expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBeInstanceOf(EngineProtocolError);
    expect(await readFile(logPath, "utf8").catch(() => null)).toBeNull();
  });

  test("sends images only to an agent that advertises them", async () => {
    const image = { mediaType: "image/png" as const, base64: "iVBORw0KGgo=" };
    const turn = (flags: readonly string[]) =>
      Effect.runPromiseExit(
        Effect.scoped(
          Effect.gen(function* () {
            const session = yield* ompDriver.openSession(sessionInput(flags));
            yield* session.startTurn({ prompt: "[]", images: [image] });

            return texts(yield* Stream.runCollect(session.events));
          }),
        ),
      );

    expect(await turn(["--images"])).toEqual(Exit.succeed(["images:1"]));
    expect(Exit.isFailure(await turn([]))).toBe(true);
  });
});

describe("ACP detection", () => {
  const detecting = acpDriver(acpPresets.omp, { handshakeTimeout: Duration.millis(500) });

  let installed: string;

  const detect = (binaryPath: string, flags: readonly string[] = []) =>
    detecting.accounts.detect(
      { ...process.env, CHEF_TEST_ACP_LOG: logPath, CHEF_TEST_ACP_FLAGS: flags.join(" ") },
      binaryPath,
    );

  const handshakes = async () =>
    (await agentLog().catch(() => [])).filter((entry) => entry.method === "initialize").length;

  beforeEach(async () => {
    clearDetectionCache();
    installed = path.join(await realpath(directory), "omp");
    await copyFile(agent, installed);
    await chmod(installed, 0o700);
  });

  afterEach(clearDetectionCache);

  test("accepts an agent that answers initialize with ACP version 1", async () => {
    expect(await detect(installed, ["--load-session", "--images"])).toEqual({
      id: "omp",
      name: "OMP",
      available: true,
      version: "fake-acp 1.0.0",
      message: null,
      executable: installed,
    });
  });

  test("reuses the handshake of an unchanged binary and repeats it once the binary changes", async () => {
    await detect(installed);
    await detect(installed);

    expect(await handshakes()).toBe(1);

    const later = new Date(Date.now() + 60_000);
    await utimes(installed, later, later);
    await detect(installed);

    expect(await handshakes()).toBe(2);
  });

  test("rejects a binary that isn't an ACP agent, a missing binary, a silent one and another ACP version", async () => {
    const rejected = async (binaryPath: string, flags: readonly string[] = []) => {
      const detected = await detect(binaryPath, flags);

      expect(detected.available).toBe(false);

      return detected.message;
    };

    expect(await rejected("node")).toMatch(
      /didn't answer the ACP handshake\. The engine process exited with code 1\. stderr: .*Cannot find module/s,
    );

    expect(await rejected(path.join(directory, "missing-omp"))).toMatch(/OMP was not found at /);

    expect(await rejected(installed, ["--silent"])).toMatch(
      /didn't answer the ACP handshake within/,
    );

    expect(await rejected(installed, ["--protocol-2"])).toMatch(
      /speaks ACP version 2; Chef supports version 1/,
    );
  });

  test("a failed handshake is not cached", async () => {
    await detect(installed, ["--protocol-2"]);

    expect((await detect(installed)).available).toBe(true);
    expect(await handshakes()).toBe(2);
  });
});
