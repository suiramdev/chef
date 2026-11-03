/// <reference types="bun-types" />

import { expect, test } from "bun:test";
import { execFile } from "node:child_process";
import { chmod, copyFile, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { Effect, Schema } from "effect";

import { attempt, runPromise } from "../src/errors";

const golden = fileURLToPath(new URL("./golden/claude-thread-events.json", import.meta.url));

const preCoalescing = fileURLToPath(
  new URL("./golden/claude-thread-events.pre-coalescing.json", import.meta.url),
);

const Event = Schema.StructWithRest(
  Schema.Struct({
    type: Schema.String,
    runId: Schema.String,
    sequence: Schema.Number,
    messageId: Schema.optional(Schema.String),
    text: Schema.optional(Schema.String),
  }),
  [Schema.Record(Schema.String, Schema.Unknown)],
);

const Scenarios = Schema.Array(
  Schema.StructWithRest(Schema.Struct({ events: Schema.Array(Event) }), [
    Schema.Record(Schema.String, Schema.Unknown),
  ]),
);

const decodeScenarios = Schema.decodeUnknownSync(Scenarios);

const isDelta = (event: typeof Event.Type) =>
  event.type === "message-delta" || event.type === "thinking-delta";

function mergeDeltas(scenarios: typeof Scenarios.Type) {
  return scenarios.map(({ events, ...scenario }) => ({
    ...scenario,
    events: events.reduce<Array<typeof Event.Type>>((merged, event) => {
      const previous = merged.at(-1);

      if (
        previous &&
        isDelta(event) &&
        previous.type === event.type &&
        previous.runId === event.runId &&
        previous.messageId === event.messageId
      )
        merged[merged.length - 1] = { ...previous, text: `${previous.text}${event.text}` };
      else merged.push({ ...event, sequence: 0 });

      return merged;
    }, []),
  }));
}

test("the Claude adapter persists the golden ThreadEvents for recorded SDK wire scenarios (UPDATE_GOLDEN=1 regenerates)", async () => {
  const execute = promisify(execFile);

  const scenarios = await runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-claude-golden-node-"))),
      (directory) =>
        attempt(async () => {
          const outfile = path.join(directory, "claude-golden.mjs");
          await execute(process.execPath, [
            "build",
            fileURLToPath(new URL("./fixtures/claude-golden.ts", import.meta.url)),
            "--target=node",
            "--format=esm",
            `--outfile=${outfile}`,
            "--external",
            "better-sqlite3",
            "--external",
            "@anthropic-ai/claude-agent-sdk",
            "--external",
            "@napi-rs/keyring",
          ]);

          await symlink(
            fileURLToPath(new URL("../../../node_modules", import.meta.url)),
            path.join(directory, "node_modules"),
            "dir",
          );

          const executable = path.join(directory, "claude");
          await copyFile(
            fileURLToPath(new URL("./fixtures/controlled-claude.mjs", import.meta.url)),
            executable,
          );

          await chmod(executable, 0o700);
          const { stdout } = await execute("node", [outfile, executable], {
            timeout: 90_000,
            maxBuffer: 8 * 1024 * 1024,
          });

          return Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Unknown))(stdout);
        }),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );

  if (process.env.UPDATE_GOLDEN === "1")
    await writeFile(golden, `${JSON.stringify(scenarios, null, 2)}\n`);

  expect(scenarios).toEqual(JSON.parse(await readFile(golden, "utf8")));

  const coalesced = decodeScenarios(scenarios);

  for (const { events } of coalesced)
    expect(events.map((event) => event.sequence)).toEqual(events.map((_, index) => index + 1));

  expect(mergeDeltas(coalesced)).toEqual(
    mergeDeltas(decodeScenarios(JSON.parse(await readFile(preCoalescing, "utf8")))),
  );
}, 100_000);

test("the pre-coalescing snapshot differs from the golden only by merged deltas", async () => {
  const before = decodeScenarios(JSON.parse(await readFile(preCoalescing, "utf8")));
  const after = decodeScenarios(JSON.parse(await readFile(golden, "utf8")));
  const deltas = (scenarios: typeof Scenarios.Type) =>
    scenarios.flatMap(({ events }) => events.filter(isDelta)).length;

  expect(mergeDeltas(after)).toEqual(mergeDeltas(before));
  expect(deltas(after)).toBeLessThan(deltas(before));
});
