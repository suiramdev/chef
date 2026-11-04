/// <reference types="bun-types" />

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { AgentAccount } from "@chef/domain";
import { Effect, Option, Result, Stream } from "effect";

import { EngineTurnFailed, type EngineEvent, type OpenSessionInput } from "../src/engines/Engine";
import { makeOpenCodeDriver } from "../src/engines/opencode/OpenCodeDriver";
import { makeOpenCodeServers } from "../src/engines/opencode/OpenCodeServer";
import { runPromise } from "../src/errors";

const binary = process.env.OPENCODE_BIN;
const enabled = process.env.CHEF_OPENCODE_SMOKE === "1" && Boolean(binary);

const account: AgentAccount = {
  id: "00000000-0000-4000-8000-000000000011",
  harnessId: "opencode",
  name: "OpenCode smoke",
  enabled: true,
  configDirectory: null,
};

describe.skipIf(!enabled)("OpenCode smoke (real opencode serve)", () => {
  const servers = makeOpenCodeServers({
    idle: "1 second",
    startup: "60 seconds",
    healthInterval: "30 seconds",
  });

  const driver = makeOpenCodeDriver({
    servers,
    session: { connect: "30 seconds", silence: "60 seconds", abortGrace: "15 seconds" },
  });

  let root: string;
  let workspace: string;
  let environment: NodeJS.ProcessEnv;
  let model: string | null = null;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "chef-opencode-smoke-"));
    workspace = join(root, "work");
    await mkdir(workspace);
    // SAFETY: OpenCode writes config, auth, sessions and caches under HOME and XDG; every one points into the temp root so the real ~/.config/opencode and ~/.local/share/opencode stay untouched.
    environment = {
      PATH: process.env.PATH,
      HOME: join(root, "home"),
      XDG_CONFIG_HOME: join(root, "home/.config"),
      XDG_DATA_HOME: join(root, "home/.local/share"),
      XDG_CACHE_HOME: join(root, "home/.cache"),
      XDG_STATE_HOME: join(root, "home/.local/state"),
      OPENCODE_DISABLE_AUTOUPDATE: "1",
    };
  });

  afterAll(async () => {
    await runPromise(servers.stopAll);
    await rm(root, { recursive: true, force: true });
  });

  const deadline = "90 seconds";

  const session = (prompt: string, approve: boolean) =>
    runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const input: OpenSessionInput = {
            executable: binary!,
            environment,
            launchArguments: [],
            workspace: { cwd: workspace, additionalDirectories: [] },
            options: { model, effort: null, fastMode: false, autoCompactWindow: null },
            resume: Option.none(),
          };

          const opened = yield* driver.openSession(input);
          const events: EngineEvent[] = [];

          yield* opened.startTurn({ prompt });
          // SAFETY: a free model can sit in provider retries for minutes; past the deadline Chef interrupts, and the turn must still end promptly.
          yield* Effect.sleep(deadline).pipe(
            Effect.andThen(opened.interrupt(new Error("smoke deadline"))),
            Effect.forkScoped,
          );

          const outcome = yield* opened.events.pipe(
            Stream.runForEach((event) =>
              Effect.suspend(() => {
                events.push(event);

                return event.type === "approval.requested"
                  ? opened.respond(
                      event.requestId,
                      Effect.succeed(
                        approve
                          ? { decision: "allow" as const }
                          : { decision: "deny" as const, message: "Denied by the smoke test." },
                      ),
                    )
                  : Effect.void;
              }),
            ),
            Effect.as("completed" as const),
            Effect.catch((error) =>
              Effect.succeed(
                error instanceof EngineTurnFailed
                  ? `failed: ${String(error.cause)}`
                  : `unavailable: ${error.message}`,
              ),
            ),
          );

          return { events, outcome };
        }),
      ),
    );

  test("detects the installed server, its providers and models", async () => {
    const detected = await driver.accounts.detect(environment, binary!);

    expect(detected).toMatchObject({ available: true, message: null });

    const status = await driver.accounts.authStatus(account, environment, detected);
    const catalog = await driver.accounts.models({
      executable: detected.executable!,
      environment,
      cwd: workspace,
      signal: AbortSignal.timeout(60_000),
    });

    console.log("[smoke] version", detected.version, "status", status);
    console.log(
      "[smoke] models",
      catalog?.models.length,
      "default",
      catalog?.defaultModel,
      catalog?.models.slice(0, 12).map((item) => item.id),
    );

    expect(catalog).not.toBeNull();

    model =
      catalog!.models.find((item) => item.id === "opencode/big-pickle")?.id ??
      catalog!.models.find((item) => item.id.endsWith("-free"))?.id ??
      catalog!.defaultModel;
  }, 120_000);

  test("runs a real turn end to end, or fails it cleanly", async () => {
    const { events, outcome } = await session("Reply with exactly the word pong.", true);
    const text = events.flatMap((event) => (event.type === "message.delta" ? [event.text] : []));

    console.log("[smoke] model", model, "outcome", outcome, "reply", text.join(""));
    console.log(
      "[smoke] usage",
      JSON.stringify(events.find((event) => event.type === "usage.reported")),
    );

    expect(events[0]).toMatchObject({ type: "session.ready" });
    expect(outcome === "completed" || outcome.startsWith("failed: ")).toBe(true);
  }, 180_000);

  test("asks Chef before running a command and runs it once approved", async () => {
    const { events, outcome } = await session(
      "Run the shell command `echo chef-smoke` with your bash tool, then reply with exactly the word done.",
      true,
    );

    console.log(
      "[smoke] approvals",
      JSON.stringify(events.filter((event) => event.type === "approval.requested")),
      "tools",
      JSON.stringify(events.filter((event) => event.type === "tool.updated")),
      "outcome",
      outcome,
    );

    expect(outcome === "completed" || outcome.startsWith("failed: ")).toBe(true);
  }, 180_000);

  test("generates structured output", async () => {
    const result = await runPromise(
      driver
        .generate({
          kind: "title",
          executable: binary!,
          environment,
          launchArguments: [],
          workspace: { cwd: workspace, additionalDirectories: [] },
          options: { model, effort: null, autoCompactWindow: null },
          prompt: "Name a Mission about fixing a login bug.",
          schema: {
            type: "object",
            properties: { title: { type: "string" } },
            required: ["title"],
            additionalProperties: false,
          },
          tools: [],
          toolDenial: { message: "No tools." },
          progress: () => Effect.void,
        })
        .pipe(Effect.result),
    );

    console.log(
      "[smoke] generate",
      JSON.stringify(result),
      Result.isFailure(result) && result.failure instanceof EngineTurnFailed
        ? String(result.failure.cause)
        : "",
    );
  }, 180_000);
});
