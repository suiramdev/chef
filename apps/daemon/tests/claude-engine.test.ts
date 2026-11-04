/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";
import { chmod, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { Effect, Exit, Fiber, Option, Schedule, Stream } from "effect";

import { runAgent, type AgentApprovalDecision, type AgentRequest } from "../src/agents";
import { claudeCodeDriver } from "../src/engines/claude/ClaudeCodeDriver";
import {
  EngineTurnFailed,
  type GenerateInput,
  type GenerationProgress,
  type OpenSessionInput,
} from "../src/engines/Engine";
import { attempt, runPromise } from "../src/errors";
import { processTable } from "../src/processes";
import {
  progress,
  startMessage,
  stream,
  text,
  thinking,
  toolInput,
  toolResult,
  toolStart,
  withControlledExecutable,
  type ControlledScenario,
  type WireInput,
  type WireMessage,
} from "./controlled-claude";

function permission(callId: string, toolName: string, input: WireInput): WireMessage {
  return {
    type: "control_request",
    request_id: `permission-${callId}`,
    request: {
      subtype: "can_use_tool",
      tool_name: toolName,
      tool_use_id: callId,
      input,
      permission_suggestions: [],
      matched_ask_rule: { source: "flagSettings", tool_name: toolName },
    },
  };
}

function mcp(id: number, method: string, params: WireInput): WireMessage {
  return {
    type: "control_request",
    request_id: `mcp-${id}`,
    request: {
      subtype: "mcp_message",
      server_name: "chef",
      message: { jsonrpc: "2.0", id, method, params },
    },
  };
}

const initialize = mcp(0, "initialize", {
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name: "controlled-cli", version: "1.0.0" },
});

const delegateCall = mcp(1, "tools/call", {
  name: "delegate",
  arguments: { mission: "Probe the stream." },
});

function sessionInput(executable: string, cwd: string, pids?: string): OpenSessionInput {
  return {
    executable,
    environment: pids ? { ...process.env, CHEF_TEST_PIDS: pids } : process.env,
    launchArguments: [],
    workspace: { cwd, additionalDirectories: [] },
    options: { model: null, effort: null, fastMode: false, autoCompactWindow: null },
    resume: Option.none(),
  };
}

function agentRequest(executable: string, cwd: string): AgentRequest {
  return {
    harnessId: "claude",
    executable,
    environment: process.env,
    model: null,
    effort: null,
    fastMode: false,
    launchArguments: [],
    autoCompactWindow: null,
    prompt: "",
    cwd,
    directories: [],
    resume: null,
    signal: new AbortController().signal,
    onApproval: async () => ({ decision: "deny", message: "Unexpected permission request." }),
  };
}

const collect = (
  input: OpenSessionInput,
  scenario: ControlledScenario,
  answer?: () => AgentApprovalDecision,
) =>
  runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const session = yield* claudeCodeDriver.openSession(input);
        yield* session.startTurn({ prompt: JSON.stringify(scenario) });

        const events = yield* session.events.pipe(
          Stream.tap((event) =>
            event.type === "approval.requested" && answer
              ? session.respond(event.requestId, Effect.sync(answer))
              : Effect.void,
          ),
          Stream.runCollect,
        );

        return { events, resumeToken: yield* session.resumeToken };
      }),
    ),
  );

async function recordingPids(directory: string, executable: string) {
  const pids = path.join(directory, "pids");
  const wrapper = path.join(directory, "claude-recording-pid");
  await writeFile(wrapper, `#!/bin/sh\necho $$ >> "$CHEF_TEST_PIDS"\nexec "${executable}" "$@"\n`);
  await chmod(wrapper, 0o700);

  return {
    wrapper,
    pids,
    running: async () => {
      const recorded = (await readFile(pids, "utf8")).split("\n").filter(Boolean).map(Number);
      const table = await processTable();

      return recorded.filter((pid) =>
        table.some((entry) => entry.pid === pid && !entry.state.startsWith("Z")),
      );
    },
  };
}

describe("Claude Code engine driver", () => {
  test("streams a Claude turn as EngineEvents in wire order and keeps the resume token", () =>
    withControlledExecutable(async (executable, directory) => {
      const { events, resumeToken } = await collect(sessionInput(executable, directory), {
        steps: [
          startMessage("message"),
          thinking("Plan the shelves."),
          text("Shelving."),
          toolStart("read", "Read"),
          toolInput('{"file_path":"/workspace/shelf.md"}'),
          stream({ type: "content_block_stop", index: 0 }),
          toolResult("read"),
        ],
      });

      const token = Option.getOrThrow(resumeToken);

      expect(token).toEqual({ engine: "claude-code", value: token.value, cwd: directory });
      expect(events).toEqual([
        { type: "turn.started" },
        { type: "generation.started", sessionId: null },
        { type: "session.ready", resumeToken: token },
        { type: "reasoning.delta", text: "Plan the shelves." },
        { type: "message.delta", text: "Shelving." },
        {
          type: "tool.updated",
          activity: { callId: "read", toolName: "Read", status: "pending", operation: {} },
        },
        {
          type: "tool.updated",
          activity: {
            callId: "read",
            toolName: "Read",
            status: "running",
            operation: { path: "/workspace/shelf.md" },
          },
        },
        {
          type: "tool.updated",
          activity: {
            callId: "read",
            toolName: "Read",
            status: "completed",
            operation: { path: "/workspace/shelf.md" },
          },
        },
        { type: "session.checkpoint", sessionId: token.value, checkpoint: expect.any(String) },
        {
          type: "usage.reported",
          report: {
            complete: true,
            costUsd: 0,
            durationMs: 1,
            apiDurationMs: 0,
            models: [],
          },
          sessionId: token.value,
        },
        { type: "turn.completed", structuredOutput: undefined },
      ]);
    }));

  for (const decision of ["allow", "deny"] as const)
    test(`answers an approval through respond (${decision})`, () =>
      withControlledExecutable(async (executable, directory) => {
        const { events } = await collect(
          sessionInput(executable, directory),
          {
            decision,
            steps: [permission("bash", "Bash", { command: "npm test" }), text("Answered.")],
          },
          () => ({ decision }),
        );

        const approval = events.find((event) => event.type === "approval.requested");

        expect(approval?.type === "approval.requested" && approval.request).toMatchObject({
          toolName: "Bash",
          callId: "bash",
          input: JSON.stringify({ command: "npm test" }),
          action: { kind: "command", command: "npm test" },
        });

        expect(events.at(-1)).toEqual({ type: "turn.completed", structuredOutput: undefined });
      }));

  test("closing the session scope while an approval is pending stops the CLI", () =>
    withControlledExecutable(async (executable, directory) => {
      const cli = await recordingPids(directory, executable);
      const seen = await runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const session = yield* claudeCodeDriver.openSession(
              sessionInput(cli.wrapper, directory, cli.pids),
            );

            yield* session.startTurn({
              prompt: JSON.stringify({
                decision: "deny",
                holdOpen: true,
                steps: [permission("bake", "Bash", { command: "npm run bake" })],
              } satisfies ControlledScenario),
            });

            return yield* session.events.pipe(
              Stream.takeUntil((event) => event.type === "approval.requested"),
              Stream.map((event) => event.type),
              Stream.runCollect,
            );
          }),
        ),
      );

      expect(seen.at(-1)).toBe("approval.requested");
      expect(await cli.running()).toEqual([]);
    }));
});

describe("runAgent over the engine registry", () => {
  test("waits for each callback before the engine reads the next wire message", () =>
    withControlledExecutable(async (executable, directory) => {
      const probed = Promise.withResolvers<void>();
      const activities: string[] = [];

      await runAgent({
        ...agentRequest(executable, directory),
        prompt: JSON.stringify({
          concurrent: true,
          decision: "allow",
          steps: [
            text("Held until the delegate tool runs."),
            progress("later", "Grep"),
            initialize,
            permission("asked", "Bash", { command: "ls" }),
            delegateCall,
          ],
        } satisfies ControlledScenario),
        delegate: {
          description: "Probe",
          run: async () => {
            probed.resolve();

            return { text: "Probed.", isError: false };
          },
        },
        onText: () => probed.promise,
        onToolActivity: async ({ callId, status }) => {
          activities.push(`${callId}:${status}`);
        },
        onApproval: async () => ({ decision: "allow" }),
      });

      expect(activities.slice(0, 2)).toEqual(["asked:running", "later:running"]);
    }));

  test("a signal aborted before the turn rejects with its reason and reports nothing", () =>
    withControlledExecutable(async (executable, directory) => {
      const controller = new AbortController();
      const reason = new Error("Run stopped by you.");
      const reports: unknown[] = [];

      controller.abort(reason);

      const outcome = await runAgent({
        ...agentRequest(executable, directory),
        signal: controller.signal,
        onUsage: async (report) => {
          reports.push(report);
        },
      }).catch((cause: unknown) => cause);

      expect(outcome).toBe(reason);
      expect(reports).toEqual([]);
    }));

  test("a failing callback stops the CLI and rejects with that same error", () =>
    withControlledExecutable(async (executable, directory) => {
      const cli = await recordingPids(directory, executable);
      const failure = new Error("Chef could not store the delta.");

      const outcome = await runAgent({
        ...agentRequest(cli.wrapper, directory),
        environment: { ...process.env, CHEF_TEST_PIDS: cli.pids },
        prompt: JSON.stringify({
          holdOpen: true,
          steps: [text("First delta.")],
        } satisfies ControlledScenario),
        onText: async () => {
          throw failure;
        },
      }).catch((cause: unknown) => cause);

      expect(outcome).toBe(failure);
      expect(await cli.running()).toEqual([]);
    }));

  test("an unsupported harness fails with the historical plain error", async () => {
    const outcome = await runPromise(
      attempt(() => runAgent({ ...agentRequest("claude", "/"), harnessId: "amp" })).pipe(
        Effect.flip,
      ),
    );

    expect(outcome).toBeInstanceOf(Error);
    expect(outcome instanceof Error && outcome.constructor).toBe(Error);
    expect(outcome instanceof Error && outcome.message).toBe(
      "This Chef build has no conversation adapter for amp.",
    );
  });
});

function generateInput(executable: string, cwd: string, scenario: ControlledScenario) {
  const progress: GenerationProgress[] = [];
  const input: GenerateInput = {
    kind: "rephrase",
    executable,
    environment: process.env,
    launchArguments: [],
    workspace: { cwd, additionalDirectories: [] },
    options: { model: null, effort: null, autoCompactWindow: null },
    prompt: JSON.stringify(scenario),
    schema: { type: "object" },
    tools: ["Read"],
    toolDenial: { message: "Only Read.", interrupt: true },
    progress: (event) => Effect.sync(() => progress.push(event)),
  };

  return { input, progress };
}

describe("Claude Code one-shot generate", () => {
  test("returns the structured output with the last usage and reports progress as it happens", () =>
    withControlledExecutable(async (executable, directory) => {
      const { input, progress } = generateInput(executable, directory, {
        steps: [text("Ignored by one-shot generations.")],
        result: { structured_output: { prompt: "Clean up the readme." }, total_cost_usd: 0.02 },
      });

      const result = await runPromise(claudeCodeDriver.generate(input));

      expect(result.structuredOutput).toEqual({ prompt: "Clean up the readme." });
      expect(result.usage?.costUsd).toBe(0.02);
      expect(result.sessionId).toEqual(expect.any(String));
      expect(progress).toEqual([
        { type: "generation.started", sessionId: null },
        { type: "usage.reported", report: result.usage!, sessionId: result.sessionId },
      ]);
    }));

  for (const [toolName, decision] of [
    ["Read", "allow"],
    ["Bash", "deny"],
  ] as const)
    test(`${decision === "allow" ? "allows a listed tool" : "denies other tools"} (${toolName})`, () =>
      withControlledExecutable(async (executable, directory) => {
        const { input } = generateInput(executable, directory, {
          decision,
          steps: [permission("tool", toolName, {})],
          result: { structured_output: { prompt: "Done." } },
        });

        const result = await runPromise(claudeCodeDriver.generate(input));

        expect(result.structuredOutput).toEqual({ prompt: "Done." });
      }));

  test("a failing progress report stops the CLI and fails the generation with that error", () =>
    withControlledExecutable(async (executable, directory) => {
      const cli = await recordingPids(directory, executable);
      const failure = new Error("Chef could not record usage.");
      const { input } = generateInput(cli.wrapper, directory, {
        steps: [text("Some text.")],
      });

      const outcome = await runPromise(
        claudeCodeDriver
          .generate({
            ...input,
            environment: { ...process.env, CHEF_TEST_PIDS: cli.pids },
            progress: (event) =>
              event.type === "usage.reported" ? Effect.fail(failure) : Effect.void,
          })
          .pipe(Effect.flip),
      );

      expect(outcome).toEqual(new EngineTurnFailed({ cause: failure }));
      expect(await cli.running()).toEqual([]);
    }));

  test("interrupting the generation stops the CLI", () =>
    withControlledExecutable(async (executable, directory) => {
      const cli = await recordingPids(directory, executable);
      const { input } = generateInput(cli.wrapper, directory, {
        holdOpen: true,
        steps: [text("Still thinking.")],
      });

      const exit = await runPromise(
        Effect.gen(function* () {
          const fiber = yield* Effect.forkChild(
            claudeCodeDriver.generate({
              ...input,
              environment: { ...process.env, CHEF_TEST_PIDS: cli.pids },
            }),
          );

          yield* attempt(() => readFile(cli.pids, "utf8")).pipe(
            Effect.retry(Schedule.spaced("10 millis")),
          );

          return yield* Fiber.interrupt(fiber).pipe(Effect.andThen(Fiber.await(fiber)));
        }),
      );

      expect(Exit.hasInterrupts(exit)).toBe(true);
      expect(await cli.running()).toEqual([]);
    }));
});
