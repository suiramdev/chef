/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { Cause, Effect, Exit, Option, Stream } from "effect";

import type { EngineEvent, OpenSessionInput } from "../src/engines/Engine";
import { piDriver } from "../src/engines/pi/PiDriver";
import { attempt, runPromise } from "../src/errors";

const binary = process.env.PI_BIN;
const enabled = process.env.CHEF_PI_SMOKE === "1" && binary !== undefined;

const withSmokeDirectory = (use: (directory: string) => Promise<void>) =>
  runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-pi-smoke-"))),
      (directory) => attempt(() => use(directory)),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );

describe.skipIf(!enabled)("real Pi smoke (CHEF_PI_SMOKE=1, PI_BIN)", () => {
  test(
    "detects Pi, lists models, and a prompt without credentials fails cleanly",
    async () => {
      await withSmokeDirectory(async (directory) => {
        const environment = {
          ...process.env,
          PI_CODING_AGENT_DIR: path.join(directory, "agent"),
          PI_OFFLINE: "1",
        };

        const input = { environment, binaryPath: binary };
        const installation = await runPromise(piDriver.detect(input));
        const auth = await runPromise(piDriver.authStatus(installation, input));
        const models = await runPromise(piDriver.models(installation, input));

        console.info("Pi smoke:", { installation, auth, models: models.length });

        const session: OpenSessionInput = {
          executable: installation.executable,
          environment,
          launchArguments: [],
          workspace: { cwd: directory, additionalDirectories: [] },
          options: {
            model: null,
            effort: null,
            fastMode: false,
            autoCompactWindow: null,
            approvalMode: "auto",
          },
          resume: Option.none(),
        };

        const first = await runPromise(
          Effect.scoped(
            Effect.gen(function* () {
              const opened = yield* piDriver.openSession(session);
              const events: EngineEvent[] = [];

              yield* opened.startTurn({ prompt: "Reply with the single word: pong." });

              const exit = yield* opened.events.pipe(
                Stream.runForEach((event) => Effect.sync(() => events.push(event))),
                Effect.timeout("60 seconds"),
                Effect.exit,
              );

              return {
                events,
                failure: Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined,
                token: yield* opened.resumeToken,
              };
            }),
          ),
        );

        console.info("Pi smoke turn:", first.events, first.failure);

        const completed = first.events.find((event) => event.type === "turn.completed");

        expect(completed).toBeDefined();
        expect(Option.isSome(first.token)).toBe(true);

        if (auth.state !== "configured")
          expect(completed?.type === "turn.completed" && completed.status).toBe("failed");

        const resumed = await runPromise(
          Effect.scoped(
            Effect.flatMap(
              piDriver.openSession({ ...session, resume: first.token }),
              (opened) => opened.resumeToken,
            ),
          ),
        );

        expect(resumed).toEqual(first.token);
      });
    },
    { timeout: 120_000 },
  );
});
