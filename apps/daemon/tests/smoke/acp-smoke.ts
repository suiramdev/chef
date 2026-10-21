import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { Effect, Exit, Option, Result, Stream } from "effect";

import type { AcpDriver } from "../../src/engines/acp/AcpDriver";
import { acpPresets, type AcpPresetId } from "../../src/engines/acp/AcpPresets";
import { EngineRegistry } from "../../src/engines/EngineRegistry";
import { attempt } from "../../src/errors";

const [presetId = "omp", executable, ...flags] = process.argv.slice(2);

if (!Object.hasOwn(acpPresets, presetId)) {
  console.error(
    `Usage: bun acp-smoke.ts <${Object.keys(acpPresets).join("|")}> [executable] [--real-home]`,
  );

  process.exit(64);
}

if (!(process.env.CHEF_LIVE_ENGINES ?? "").split(",").includes(presetId)) {
  console.error(`Set CHEF_LIVE_ENGINES=${presetId} to run this live smoke test.`);
  process.exit(64);
}

// SAFETY: the guard above only lets preset ids through.
const kind = presetId as AcpPresetId;
// SAFETY: the registry maps every ACP preset kind to an AcpDriver.
const driver = EngineRegistry.driver(kind) as AcpDriver;

const temporary = (prefix: string) =>
  Effect.acquireRelease(
    attempt(() => mkdtemp(path.join(tmpdir(), prefix))),
    (directory) => Effect.orDie(attempt(() => rm(directory, { recursive: true, force: true }))),
  );

const smoke = Effect.gen(function* () {
  const workspace = yield* temporary("chef-acp-smoke-");
  const home = yield* temporary("chef-acp-smoke-home-");
  // SAFETY: by default the agent sees an empty HOME, so the smoke never reads the owner's credentials or writes to their sessions.
  const environment = flags.includes("--real-home")
    ? process.env
    : { ...process.env, HOME: home, XDG_CONFIG_HOME: home, XDG_DATA_HOME: home };

  const installation = yield* Effect.result(driver.detect({ executable, environment }));

  console.log(
    "detect",
    JSON.stringify(
      Result.isSuccess(installation) ? installation.success : installation.failure.message,
    ),
  );

  if (Result.isFailure(installation)) return;

  const exit = yield* Effect.exit(
    Effect.scoped(
      Effect.gen(function* () {
        const session = yield* driver.openSession({
          executable: installation.success.executable,
          environment,
          launchArguments: [],
          workspace: { cwd: workspace, additionalDirectories: [] },
          options: { model: null, effort: null, fastMode: false, autoCompactWindow: null },
          resume: Option.none(),
        });

        console.log("session opened");
        yield* session.startTurn({ prompt: "Reply with the single word: pong." });
        yield* session.events.pipe(
          Stream.tap((event) => {
            console.log("event", JSON.stringify(event));

            return event.type === "approval.requested"
              ? session.respond(
                  event.requestId,
                  Effect.succeed({ decision: "deny", message: "Smoke test." } as const),
                )
              : Effect.void;
          }),
          Stream.runDrain,
        );
      }),
    ),
  );

  console.log("exit", Exit.isSuccess(exit) ? "success" : String(exit.cause));
});

await Effect.runPromise(Effect.scoped(smoke));
