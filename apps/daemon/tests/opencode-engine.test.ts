/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";
import { execFile, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import type { AgentAccount } from "@chef/domain";
import { Effect, Option, Stream } from "effect";

import {
  EngineTurnFailed,
  EngineUnavailable,
  type EngineEvent,
  type EngineSession,
} from "../src/engines/Engine";
import { attempt, runPromise } from "../src/errors";
import {
  assistant,
  collect,
  delta,
  idle,
  permission,
  reasoning,
  scenario,
  sessionError,
  silentScenario,
  stepStart,
  text,
  tool,
  withFakeOpenCode,
  type FakeOpenCode,
  type Turn,
} from "./fake-opencode";

const account: AgentAccount = {
  id: "00000000-0000-4000-8000-000000000012",
  harnessId: "opencode",
  name: "OpenCode",
  enabled: true,
  configDirectory: null,
};

const turn = (
  fake: FakeOpenCode,
  prompt: string,
  options: {
    readonly model?: string;
    readonly resume?: string;
    readonly onEvent?: (event: EngineEvent, session: EngineSession) => Effect.Effect<void>;
  } = {},
) =>
  runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const opened = yield* fake.driver.openSession(
          fake.input({
            options: {
              model: options.model ?? null,
              effort: null,
              fastMode: false,
              autoCompactWindow: null,
            },
            resume: Option.fromNullishOr(options.resume).pipe(
              Option.map((value) => ({ engine: "opencode" as const, value })),
            ),
          }),
        );

        yield* opened.startTurn({ prompt });

        const events: EngineEvent[] = [];

        return yield* collect(
          opened.events.pipe(
            Stream.tap((event) => options.onEvent?.(event, opened) ?? Effect.void),
          ),
          events,
        );
      }),
    ),
  );

const types = (result: Turn) => result.events.map((event) => event.type);

const sessionId = (result: Turn) => {
  const ready = result.events.find((event) => event.type === "session.ready");

  return ready?.type === "session.ready" ? ready.resumeToken.value : undefined;
};

const failure = (result: Turn) =>
  result.error instanceof EngineTurnFailed ? result.error.cause : result.error;

const execute = promisify(execFile);

const until = async (check: () => boolean | Promise<boolean>, what: string) => {
  const deadline = Date.now() + 10_000;

  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}.`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

const alive = (pid: number) =>
  Effect.runSync(
    Effect.try(() => process.kill(pid, 0)).pipe(
      Effect.as(true),
      Effect.orElseSucceed(() => false),
    ),
  );

describe("OpenCode native engine over a fake opencode serve", () => {
  test(
    "spawns one authenticated loopback server and streams a turn with text, reasoning, a tool and usage",
    () =>
      withFakeOpenCode(async (fake) => {
        const result = await turn(
          fake,
          scenario(
            assistant("msg_1"),
            stepStart("prt_s", "msg_1"),
            reasoning("prt_r", "msg_1", ""),
            delta("prt_r", "msg_1", "Thinking"),
            text("prt_t", "msg_1", ""),
            delta("prt_t", "msg_1", "Hel"),
            delta("prt_t", "msg_1", "lo"),
            text("prt_t", "msg_1", "Hello!"),
            tool("call_1", "msg_1", "bash", "pending"),
            tool("call_1", "msg_1", "bash", "running", { command: "ls -la" }),
            tool("call_1", "msg_1", "bash", "completed", { command: "ls -la" }),
            tool("call_2", "msg_1", "read", "running", { filePath: "/repo/a.ts" }),
            tool("call_2", "msg_1", "read", "error", { filePath: "/repo/a.ts" }),
            assistant("msg_1", {
              cost: 0.25,
              tokens: { input: 100, output: 20, reasoning: 5, cache: { read: 40, write: 2 } },
              finish: "stop",
            }),
            idle,
          ),
          { model: "opencode/big-pickle" },
        );

        expect(result.error).toBeNull();
        expect(types(result)).toEqual([
          "session.ready",
          "turn.started",
          "generation.started",
          "reasoning.delta",
          "message.delta",
          "message.delta",
          "message.delta",
          "tool.updated",
          "tool.updated",
          "tool.updated",
          "tool.updated",
          "tool.updated",
          "usage.reported",
          "turn.completed",
        ]);

        const deltas = result.events.flatMap((event) =>
          event.type === "message.delta" ? [event.text] : [],
        );

        expect(deltas.join("")).toBe("Hello!");
        expect(
          result.events.flatMap((event) => (event.type === "tool.updated" ? [event.activity] : [])),
        ).toEqual([
          { callId: "call_1", toolName: "bash", status: "pending", operation: {} },
          {
            callId: "call_1",
            toolName: "bash",
            status: "running",
            operation: { command: "ls -la" },
          },
          {
            callId: "call_1",
            toolName: "bash",
            status: "completed",
            operation: { command: "ls -la" },
          },
          {
            callId: "call_2",
            toolName: "read",
            status: "running",
            operation: { path: "/repo/a.ts" },
          },
          {
            callId: "call_2",
            toolName: "read",
            status: "failed",
            operation: { path: "/repo/a.ts" },
          },
        ]);

        expect(result.events.find((event) => event.type === "usage.reported")).toMatchObject({
          sessionId: sessionId(result),
          report: {
            complete: true,
            costUsd: 0.25,
            models: [
              {
                model: "opencode/big-pickle",
                costUsd: 0.25,
                inputTokens: 100,
                outputTokens: 25,
                cacheReadTokens: 40,
                cacheWriteTokens: 2,
              },
            ],
          },
        });

        const requests = await fake.requests();
        const listening = requests.filter((request) => request.event === "listening");

        expect(listening).toEqual([
          expect.objectContaining({
            args: ["serve", "--hostname", "127.0.0.1", "--port", "0"],
            password: true,
          }),
        ]);

        expect(requests.find((request) => request.path === "/session")).toMatchObject({
          method: "POST",
          directory: fake.workspace,
          body: {
            title: "Chef",
            permission: expect.arrayContaining([
              { permission: "bash", pattern: "*", action: "ask" },
              { permission: "edit", pattern: "*", action: "ask" },
              { permission: "mission", pattern: "*", action: "deny" },
            ]),
          },
        });

        expect(requests.find((request) => request.path?.endsWith("/prompt_async"))).toMatchObject({
          directory: fake.workspace,
          body: { model: { providerID: "opencode", modelID: "big-pickle" } },
        });
      }),
    20_000,
  );

  test(
    "relays a native permission request to Chef and replies with its decision",
    () =>
      withFakeOpenCode(async (fake) => {
        const ask = (id: string, command: string) =>
          permission({
            id,
            permission: "bash",
            patterns: [command],
            metadata: { command },
            tool: { messageID: "msg_1", callID: `call_${id}` },
          });

        const result = await turn(
          fake,
          scenario(
            assistant("msg_1"),
            tool("call_per_1", "msg_1", "bash", "running", { command: "rm -rf build" }),
            ask("per_1", "rm -rf build"),
            ask("per_2", "git push"),
            tool("call_per_1", "msg_1", "bash", "completed", { command: "rm -rf build" }),
            idle,
          ),
          {
            onEvent: (event, opened) =>
              event.type === "approval.requested"
                ? opened.respond(
                    event.requestId,
                    Effect.succeed(
                      event.requestId === "per_1"
                        ? { decision: "allow" as const }
                        : { decision: "deny" as const, message: "Not now." },
                    ),
                  )
                : Effect.void,
          },
        );

        expect(result.error).toBeNull();

        const approvals = result.events.flatMap((event) =>
          event.type === "approval.requested" ? [event] : [],
        );

        expect(approvals).toEqual([
          {
            type: "approval.requested",
            requestId: "per_1",
            request: {
              toolName: "bash",
              input: JSON.stringify({ command: "rm -rf build" }),
              callId: "call_per_1",
              action: { kind: "command", command: "rm -rf build" },
              signal: expect.any(AbortSignal),
            },
          },
          expect.objectContaining({ requestId: "per_2" }),
        ]);

        const replies = (await fake.requests()).filter((request) =>
          request.path?.startsWith("/permission/"),
        );

        expect(replies).toEqual([
          expect.objectContaining({ path: "/permission/per_1/reply", body: { reply: "once" } }),
          expect.objectContaining({
            path: "/permission/per_2/reply",
            body: { reply: "reject", message: "Not now." },
          }),
        ]);
      }),
    20_000,
  );

  test(
    "interrupt aborts the native turn and ends it as interrupted",
    () =>
      withFakeOpenCode(async (fake) => {
        const reason = new Error("Stopped by the user.");
        const result = await turn(
          fake,
          scenario(assistant("msg_1"), text("prt_t", "msg_1", "Working"), { awaitAbort: true }),
          {
            onEvent: (event, opened) =>
              event.type === "message.delta" ? opened.interrupt(reason) : Effect.void,
          },
        );

        expect(failure(result)).toBe(reason);
        expect(types(result)).toEqual([
          "session.ready",
          "turn.started",
          "generation.started",
          "message.delta",
          "usage.reported",
        ]);

        expect(result.events.find((event) => event.type === "usage.reported")).toMatchObject({
          report: { complete: false },
        });

        expect(
          (await fake.requests()).some(
            (request) => request.method === "POST" && request.path?.endsWith("/abort"),
          ),
        ).toBe(true);
      }),
    20_000,
  );

  test(
    "interrupting while an approval is pending cancels it and still ends the turn",
    () =>
      withFakeOpenCode(
        async (fake) => {
          const reason = new Error("Stopped while waiting.");
          const pending: AbortSignal[] = [];
          const result = await turn(
            fake,
            scenario(
              assistant("msg_1"),
              permission({
                id: "per_1",
                permission: "edit",
                patterns: ["src/a.ts"],
                metadata: { filepath: "/repo/src/a.ts", diff: "" },
              }),
            ),
            {
              onEvent: (event, opened) =>
                event.type === "approval.requested"
                  ? Effect.sync(() => pending.push(event.request.signal)).pipe(
                      Effect.andThen(opened.interrupt(reason)),
                    )
                  : Effect.void,
            },
          );

          expect(failure(result)).toBe(reason);
          expect(pending).toHaveLength(1);
          expect(pending[0]!.aborted).toBe(true);
        },
        { abortGrace: "200 millis" },
      ),
    20_000,
  );

  test(
    "a session error fails the turn with OpenCode's message",
    () =>
      withFakeOpenCode(async (fake) => {
        const result = await turn(
          fake,
          scenario(
            assistant("msg_1"),
            sessionError("APIError", "Rate limited by the provider."),
            idle,
          ),
        );

        expect(String(failure(result))).toBe("Error: Rate limited by the provider.");
        expect(types(result)).not.toContain("turn.completed");
      }),
    20_000,
  );

  test(
    "a prompt OpenCode rejects before starting fails without waiting for idle",
    () =>
      withFakeOpenCode(async (fake) => {
        const result = await turn(
          fake,
          silentScenario(sessionError("UnknownError", 'Agent not found: "nope".')),
        );

        expect(String(failure(result))).toBe('Error: Agent not found: "nope".');
      }),
    20_000,
  );

  test(
    "a recoverable error followed by a new step still completes",
    () =>
      withFakeOpenCode(async (fake) => {
        const result = await turn(
          fake,
          scenario(
            assistant("msg_1"),
            sessionError("ContextOverflowError", "Context overflow."),
            assistant("msg_2"),
            stepStart("prt_s", "msg_2"),
            text("prt_t", "msg_2", "Compacted and done."),
            idle,
          ),
        );

        expect(result.error).toBeNull();
        expect(types(result).at(-1)).toBe("turn.completed");
      }),
    20_000,
  );

  test(
    "resumes an OpenCode session by its id, even after the server was reaped",
    () =>
      withFakeOpenCode(
        async (fake) => {
          const first = await turn(
            fake,
            scenario(assistant("msg_1"), text("prt_1", "msg_1", "One"), idle),
          );

          const id = sessionId(first)!;

          await until(() => fake.servers.running() === 0, "the idle server to stop");

          const second = await turn(
            fake,
            scenario(assistant("msg_2"), text("prt_2", "msg_2", "Two"), idle),
            { resume: id },
          );

          expect(second.error).toBeNull();
          expect(sessionId(second)).toBe(id);

          const requests = await fake.requests();

          expect(requests.filter((request) => request.event === "listening")).toHaveLength(2);
          expect(requests.filter((request) => request.path === "/session")).toHaveLength(1);
          expect(requests).toContainEqual(
            expect.objectContaining({ method: "PATCH", path: `/session/${id}` }),
          );

          expect(
            requests.filter((request) => request.path === `/session/${id}/prompt_async`),
          ).toHaveLength(2);

          const missing = await runPromise(
            Effect.scoped(
              fake.driver
                .openSession(
                  fake.input({ resume: Option.some({ engine: "opencode", value: "ses_gone" }) }),
                )
                .pipe(Effect.flip),
            ),
          );

          expect(missing.message).toContain("ses_gone");
        },
        { idle: "50 millis" },
      ),
    20_000,
  );

  test(
    "two sessions of one account share a single server",
    () =>
      withFakeOpenCode(async (fake) => {
        const [first, second] = await Promise.all([
          turn(
            fake,
            scenario({ sleep: 100 }, assistant("msg_a"), text("prt_a", "msg_a", "A"), idle),
          ),
          turn(
            fake,
            scenario({ sleep: 100 }, assistant("msg_b"), text("prt_b", "msg_b", "B"), idle),
          ),
        ]);

        expect(first.error).toBeNull();
        expect(second.error).toBeNull();
        expect(sessionId(first)).not.toBe(sessionId(second));
        expect(
          first.events.flatMap((event) => (event.type === "message.delta" ? [event.text] : [])),
        ).toEqual(["A"]);

        expect(
          second.events.flatMap((event) => (event.type === "message.delta" ? [event.text] : [])),
        ).toEqual(["B"]);

        expect(
          (await fake.requests()).filter((request) => request.event === "listening"),
        ).toHaveLength(1);

        expect(fake.servers.running()).toBe(1);
      }),
    20_000,
  );

  test(
    "the idle reaper stops the server once no session uses it",
    () =>
      withFakeOpenCode(
        async (fake) => {
          await runPromise(
            Effect.scoped(
              Effect.gen(function* () {
                yield* fake.driver.openSession(fake.input());

                const pid = (yield* attempt(fake.requests)).find(
                  (request) => request.event === "listening",
                )!.pid;

                expect(alive(pid)).toBe(true);

                yield* Effect.sleep("150 millis");

                expect(alive(pid)).toBe(true);
              }),
            ),
          );

          const pid = (await fake.requests()).find((request) => request.event === "listening")!.pid;

          await until(() => !alive(pid), "the reaped server process to exit");

          expect(fake.servers.running()).toBe(0);
        },
        { idle: "100 millis" },
      ),
    20_000,
  );

  test(
    "a server that crashes mid-turn fails the turn and restarts for the next one",
    () =>
      withFakeOpenCode(async (fake) => {
        const crashed = await turn(
          fake,
          scenario(assistant("msg_1"), text("prt_1", "msg_1", "Hi"), { crash: 1 }),
        );

        expect(String(failure(crashed))).toContain("stopped");

        const next = await turn(
          fake,
          scenario(assistant("msg_2"), text("prt_2", "msg_2", "Back"), idle),
        );

        expect(next.error).toBeNull();
        expect(
          (await fake.requests()).filter((request) => request.event === "listening"),
        ).toHaveLength(2);
      }),
    20_000,
  );

  test(
    "a silent event stream fails the turn and invalidates the server",
    () =>
      withFakeOpenCode(
        async (fake) => {
          const result = await turn(fake, scenario(assistant("msg_1"), { silence: true }));
          const pid = (await fake.requests()).find((request) => request.event === "listening")!.pid;

          expect(String(failure(result))).toContain("stopped sending events");

          await until(() => !alive(pid), "the silent server to be stopped");
        },
        { silence: "600 millis" },
      ),
    20_000,
  );

  test(
    "a daemon that exits takes its idle shared server down",
    () =>
      withFakeOpenCode(async (fake) => {
        const script = fileURLToPath(
          new URL("./fixtures/opencode-daemon-exit.ts", import.meta.url),
        );

        await execute(process.execPath, [script, fake.executable], { env: fake.environment });

        const pid = (await fake.requests()).find((request) => request.event === "listening")!.pid;

        await until(() => !alive(pid), "the orphaned server to exit");
      }),
    20_000,
  );

  test(
    "a SIGKILLed daemon still takes its shared server down",
    () =>
      withFakeOpenCode(async (fake) => {
        const script = fileURLToPath(
          new URL("./fixtures/opencode-daemon-exit.ts", import.meta.url),
        );

        await runPromise(
          Effect.acquireUseRelease(
            Effect.sync(() =>
              spawn(process.execPath, [script, fake.executable, "hang"], {
                env: fake.environment,
                stdio: ["ignore", "pipe", "inherit"],
              }),
            ),
            (daemon) =>
              attempt(async () => {
                await new Promise<void>((resolve, reject) => {
                  daemon.stdout.on("data", (chunk: Buffer) => {
                    if (chunk.toString("utf8").includes("ready")) resolve();
                  });

                  daemon.once("exit", () => reject(new Error("the daemon stand-in exited early")));
                });

                const pid = (await fake.requests()).find(
                  (request) => request.event === "listening",
                )!.pid;

                daemon.kill("SIGKILL");

                await until(() => !alive(pid), "the orphaned server to exit");
              }),
            (daemon) => Effect.sync(() => daemon.kill("SIGKILL")),
          ),
        );
      }),
    20_000,
  );

  test("an unsupported OpenCode version is reported as unsupported-api", async () => {
    await withFakeOpenCode(
      async (fake) => {
        const detected = await fake.driver.accounts.detect(fake.environment, fake.executable);

        expect(detected).toMatchObject({ available: false, version: "1.18.2" });
        expect(detected.message).toContain("OpenCode (ACP)");
      },
      { environment: { FAKE_OPENCODE_VERSION: "1.18.2" } },
    );

    await withFakeOpenCode(
      async (fake) => {
        const error = await runPromise(
          Effect.scoped(fake.driver.openSession(fake.input()).pipe(Effect.flip)),
        );

        expect(error).toBeInstanceOf(EngineUnavailable);
        expect(error).toMatchObject({
          reason: "unsupported-api",
          found: "2.0.0",
          supported: ">=1.19.0 <1.20.0",
        });

        await until(() => fake.servers.running() === 0, "the rejected server to stop");
      },
      { environment: { FAKE_OPENCODE_SERVER_VERSION: "2.0.0" } },
    );
  }, 20_000);

  test(
    "a server that dies before announcing itself is unavailable with its stderr",
    () =>
      withFakeOpenCode(
        async (fake) => {
          const error = await runPromise(
            Effect.scoped(fake.driver.openSession(fake.input()).pipe(Effect.flip)),
          );

          expect(error).toBeInstanceOf(EngineUnavailable);
          expect(error.message).toContain("crashing on start");
        },
        { environment: { FAKE_OPENCODE_CRASH_ON_START: "1" } },
      ),
    20_000,
  );

  test("stopping the driver takes down its shared server, as the daemon does on shutdown", async () => {
    await withFakeOpenCode(async (fake) => {
      const detected = await fake.driver.accounts.detect(fake.environment, fake.executable);

      await fake.driver.accounts.models({
        executable: detected.executable!,
        environment: fake.environment,
        cwd: fake.workspace,
        signal: AbortSignal.timeout(10_000),
      });

      expect(fake.servers.running()).toBe(1);

      const [{ pid }] = (await fake.requests()).filter((request) => request.event === "listening");

      await runPromise(fake.driver.stop!);

      expect(fake.servers.running()).toBe(0);

      await until(() => !alive(pid), "the opencode serve process to exit");
    });
  });

  test("reports auth status and models from the providers endpoint", async () => {
    await withFakeOpenCode(async (fake) => {
      const detected = await fake.driver.accounts.detect(fake.environment, fake.executable);
      const status = await fake.driver.accounts.authStatus(account, fake.environment, detected);
      const catalog = await fake.driver.accounts.models({
        executable: detected.executable!,
        environment: fake.environment,
        cwd: fake.workspace,
        signal: AbortSignal.timeout(10_000),
      });

      expect(detected).toMatchObject({ available: true, version: "1.19.3", message: null });
      expect(status).toMatchObject({
        available: true,
        authentication: "ready",
        authKind: "other",
        version: "1.19.3",
        message: "Connected providers: OpenCode Zen. Billing depends on each provider.",
      });

      expect(catalog).toEqual({
        models: [
          {
            id: "opencode/big-pickle",
            name: "Big Pickle",
            description: "OpenCode Zen",
            fastMode: false,
            reasoning: true,
            effortLevels: [],
          },
        ],
        defaultModel: "opencode/big-pickle",
      });
    });

    await withFakeOpenCode(
      async (fake) => {
        const detected = await fake.driver.accounts.detect(fake.environment, fake.executable);

        expect(
          await fake.driver.accounts.authStatus(account, fake.environment, detected),
        ).toMatchObject({
          authentication: "required",
        });
      },
      { environment: { FAKE_OPENCODE_DISCONNECTED: "1" } },
    );
  }, 20_000);

  test(
    "generates structured output in a throwaway session",
    () =>
      withFakeOpenCode(async (fake) => {
        const progress: string[] = [];
        const result = await runPromise(
          fake.driver.generate({
            kind: "title",
            executable: fake.executable,
            environment: fake.environment,
            launchArguments: [],
            workspace: { cwd: fake.workspace, additionalDirectories: [] },
            options: { model: "opencode/big-pickle", effort: null, autoCompactWindow: null },
            prompt: scenario(
              assistant("msg_1", { structured: { title: "Fix login" }, finish: "stop" }),
              idle,
            ),
            schema: { type: "object" },
            tools: [],
            toolDenial: { message: "No tools." },
            progress: (event) => Effect.sync(() => void progress.push(event.type)),
          }),
        );

        expect(result).toMatchObject({ structuredOutput: { title: "Fix login" } });
        expect(progress).toEqual(["generation.started", "usage.reported"]);

        const requests = await fake.requests();

        expect(requests.find((request) => request.path === "/session")).toMatchObject({
          body: {
            title: "Chef generation",
            permission: expect.arrayContaining([
              { permission: "bash", pattern: "*", action: "deny" },
            ]),
          },
        });

        expect(requests.find((request) => request.path?.endsWith("/prompt_async"))).toMatchObject({
          body: { format: { type: "json_schema", schema: { type: "object" } } },
        });

        expect(requests).toContainEqual(
          expect.objectContaining({ method: "DELETE", path: `/session/${result.sessionId}` }),
        );
      }),
    20_000,
  );
});
