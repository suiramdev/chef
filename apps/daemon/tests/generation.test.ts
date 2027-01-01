/// <reference types="bun-types" />

import { afterAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { GenerationUsageKind } from "@chef/database";
import type { RunUsage } from "@chef/domain";
import { Effect } from "effect";

import { adapterDriver } from "../src/engines/adapter/driver";
import { AdapterRuntime } from "../src/engines/adapter/runtime";
import {
  EngineTurnFailed,
  EngineUnavailable,
  type EngineDriver,
  type GenerateInput,
  type GenerationProgress,
} from "../src/engines/engine";
import { commitMessageRequests } from "../src/generation/commit-message";
import { cookAssistantRequests } from "../src/generation/cook-assistant";
import { draftRequests } from "../src/generation/draft-assistant";
import { makeGenerate, type Generation } from "../src/generation/generation";
import { rephraseRequests } from "../src/generation/rephrase";
import { GenerationRequests, type GenerationRequestsConfig } from "../src/generation/requests";
import { SecretStore } from "../src/shared/secrets";
import { ThreadError } from "../src/threads/errors";
import { noProviderAccounts } from "./no-provider-accounts";

const dataDirectory = await realpath(await mkdtemp(path.join(tmpdir(), "chef-generation-")));

afterAll(() => rm(dataDirectory, { recursive: true, force: true }));

// SAFETY: the fake engine never opens the runtime, so the secret store is read.
const runtime = new AdapterRuntime({
  dataDirectory,
  database: noProviderAccounts,
  secrets: new SecretStore({
    directory: dataDirectory,
    backend: "file",
    hasSealedSecrets: async () => false,
  }),
}).account(randomUUID());

const report: RunUsage = {
  complete: true,
  costUsd: 0.02,
  durationMs: 1,
  apiDurationMs: null,
  models: [],
};

function fakeEngines(generate: EngineDriver["generate"]) {
  const driver: EngineDriver = {
    ...adapterDriver,
    displayName: "Fake engine",
    generate,
    openSession: () => Effect.die("One-shot generations never open a session."),
  };

  return { get: () => Effect.succeed(driver) };
}

const reportUsage = (input: GenerateInput) =>
  Effect.forEach(
    [
      { type: "generation.started", sessionId: null },
      { type: "usage.reported", report, sessionId: "session" },
    ] satisfies GenerationProgress[],
    (progress) =>
      input.progress(progress).pipe(Effect.mapError((cause) => new EngineTurnFailed({ cause }))),
  );

const completing = (input: GenerateInput) =>
  reportUsage(input).pipe(
    Effect.as({ structuredOutput: { prompt: "Done." }, usage: report, sessionId: "session" }),
  );

function generation(signal = new AbortController().signal) {
  return {
    agent: { account: { harnessId: "chef" }, runtime, environment: {} },
    model: null,
    effort: null,
    cwd: "/",
    prompt: "Rewrite this.",
    schema: { type: "object" },
    toolDenial: { message: "No tools." },
    signal,
  } satisfies Omit<Generation, "kind">;
}

function usageLedger() {
  const recorded: [GenerationUsageKind, RunUsage][] = [];

  return {
    recorded,
    database: {
      recordGenerationUsage: async (kind: GenerationUsageKind, usage: RunUsage) => {
        recorded.push([kind, usage]);
      },
    },
  };
}

describe("one-shot generation helper", () => {
  for (const kind of [
    "rephrase",
    "draft",
    "commit-message",
    "cook-assistant",
    "prompt-suggestion",
  ] as const)
    test(`records ${kind} usage under its own kind`, async () => {
      const { recorded, database } = usageLedger();
      const generate = makeGenerate(database, fakeEngines(completing));

      const result = await generate({ ...generation(), kind });

      expect(result.structuredOutput).toEqual({ prompt: "Done." });
      expect(recorded).toEqual([[kind, report]]);
    });

  test("hands title progress, generation start included, to the caller instead of the database", async () => {
    const { recorded, database } = usageLedger();
    const progress: GenerationProgress[] = [];
    const generate = makeGenerate(database, fakeEngines(completing));

    await generate({
      ...generation(),
      kind: "title",
      record: async (event) => {
        progress.push(event);
      },
    });

    expect(progress.map(({ type }) => type)).toEqual(["generation.started", "usage.reported"]);
    expect(recorded).toEqual([]);
  });

  test("a failing usage record rejects with that same error", async () => {
    const failure = new Error("Chef could not record usage.");
    const generate = makeGenerate(
      {
        recordGenerationUsage: async () => {
          throw failure;
        },
      },
      fakeEngines(completing),
    );

    expect(await generate({ ...generation(), kind: "rephrase" }).catch((cause) => cause)).toBe(
      failure,
    );
  });

  test("engine errors reject with the historical plain errors and turn failures with their cause", async () => {
    const cause = new ThreadError("Codex returned an error.");
    const outcomes = await Promise.all(
      [
        new EngineUnavailable({
          message: "Codex is not installed in PATH or its usual local installation directories.",
        }),
        new EngineTurnFailed({ cause }),
      ].map((error) =>
        makeGenerate(
          usageLedger().database,
          fakeEngines(() => Effect.fail(error)),
        )({
          ...generation(),
          kind: "draft",
        }).catch((rejected) => rejected),
      ),
    );

    expect(outcomes[0]).toEqual(
      new Error("Codex is not installed in PATH or its usual local installation directories."),
    );

    expect(outcomes[0] instanceof Error && outcomes[0].constructor).toBe(Error);
    expect(outcomes[1]).toBe(cause);
  });

  test("a signal aborted before the generation rejects with its reason without starting the engine", async () => {
    const controller = new AbortController();
    const reason = new ThreadError("Rephrasing stopped.");
    let started = false;

    controller.abort(reason);

    const outcome = await makeGenerate(
      usageLedger().database,
      fakeEngines((input) =>
        Effect.sync(() => {
          started = true;
        }).pipe(Effect.andThen(completing(input))),
      ),
    )({ ...generation(controller.signal), kind: "rephrase" }).catch((cause) => cause);

    expect(outcome).toBe(reason);
    expect(started).toBe(false);
  });

  test("aborting the signal interrupts the engine and rejects with the abort reason", async () => {
    const controller = new AbortController();
    const reason = new ThreadError("Stopped.");
    const started = Promise.withResolvers<void>();
    let interrupted = false;

    const pending = makeGenerate(
      usageLedger().database,
      fakeEngines(() =>
        Effect.sync(() => started.resolve()).pipe(
          Effect.andThen(Effect.never),
          Effect.onInterrupt(() =>
            Effect.sync(() => {
              interrupted = true;
            }),
          ),
        ),
      ),
    )({ ...generation(controller.signal), kind: "commit-message" }).catch((cause) => cause);

    await started.promise;
    controller.abort(reason);

    expect(await pending).toBe(reason);
    expect(interrupted).toBe(true);
  });
});

describe("generation requests", () => {
  const messages = {
    busy: "Already running.",
    stopped: "Stopped by you.",
    timedOut: "Took too long.",
    failed: "Couldn't generate. Try again.",
  };

  const hanging = (signal: AbortSignal) =>
    makeGenerate(
      usageLedger().database,
      fakeEngines(() => Effect.never),
    )({ ...generation(signal), kind: "rephrase" });

  test("cancel, close and the timeout reject with their own ThreadError, and close refuses later runs", async () => {
    const requests = new GenerationRequests({ timeout: 60_000, messages });
    const timed = new GenerationRequests({ timeout: 1, messages });

    const cancelled = requests.run("cancelled", hanging).catch((cause) => cause);
    requests.cancel("cancelled");
    const closed = requests.run("closed", hanging).catch((cause) => cause);
    requests.close();

    expect(await cancelled).toEqual(new ThreadError("Stopped by you."));
    expect(await closed).toEqual(new ThreadError("The local service is shutting down."));

    let late = false;

    expect(
      await requests
        .run("late", async () => {
          late = true;
        })
        .catch((cause) => cause),
    ).toEqual(new ThreadError("The local service is shutting down."));

    expect(late).toBe(false);
    expect(await timed.run("slow", hanging).catch((cause) => cause)).toEqual(
      new ThreadError("Took too long."),
    );
  });

  test("a second request with the same id is refused while the first runs", async () => {
    const requests = new GenerationRequests({ timeout: 60_000, messages });
    const first = requests.run("same", hanging).catch((cause) => cause);

    expect(await requests.run("same", hanging).catch((cause) => cause)).toEqual(
      new ThreadError("Already running."),
    );

    requests.cancel("same");
    await first;

    expect(await requests.run("same", async () => "again")).toBe("again");
  });

  test("plain errors become ThreadErrors, falling back when empty; others pass through", async () => {
    const requests = new GenerationRequests({ timeout: 60_000, messages });
    const own = new ThreadError("Pick a mention inside the prompt.", "context");
    const typed = new TypeError("Unexpected.");

    const outcomes = await Promise.all(
      [new Error("Codex has no model provider configured."), new Error(""), own, typed].map(
        (error, index) =>
          requests
            .run(String(index), async () => {
              throw error;
            })
            .catch((cause: unknown) => cause),
      ),
    );

    expect(outcomes).toEqual([
      new ThreadError("Codex has no model provider configured."),
      new ThreadError("Couldn't generate. Try again."),
      own,
      typed,
    ]);

    expect(outcomes[2]).toBe(own);
    expect(outcomes[0]).toBeInstanceOf(ThreadError);
  });
});

type Expected = { timeout: number } & GenerationRequestsConfig["messages"];

const callers: [string, GenerationRequestsConfig, Expected][] = [
  [
    "rephrase",
    rephraseRequests,
    {
      timeout: 90_000,
      busy: "This prompt is already being rephrased.",
      stopped: "Rephrasing stopped.",
      timedOut: "Rephrasing took too long. Try again or pick a faster model.",
      failed: "Couldn't rephrase the prompt. Try again.",
    },
  ],
  [
    "draft",
    draftRequests,
    {
      timeout: 180_000,
      busy: "This draft is already being improved.",
      stopped: "Stopped.",
      timedOut: "The AI took too long. Try a narrower request or a faster model.",
      failed: "Couldn't improve the draft. Try again.",
    },
  ],
  [
    "commit-message",
    commitMessageRequests,
    {
      timeout: 90_000,
      busy: "A commit message is already being written.",
      stopped: "Stopped.",
      timedOut: "The AI took too long. Try again or pick a faster model.",
      failed: "Couldn't write a commit message. Try again.",
    },
  ],
  [
    "cook-assistant",
    cookAssistantRequests,
    {
      timeout: 120_000,
      busy: "The cook assistant is already answering.",
      stopped: "Stopped.",
      timedOut: "The AI took too long. Try again or pick a faster model.",
      failed: "The cook assistant couldn't answer. Try again.",
    },
  ],
];

describe("each caller keeps its own messages", () => {
  for (const [caller, config, expected] of callers)
    test(`${caller} maps a stopped, slow, duplicate or empty-error generation to its own text`, async () => {
      const generate = (failure?: Error) => (signal: AbortSignal) =>
        makeGenerate(
          usageLedger().database,
          fakeEngines(() =>
            failure ? Effect.fail(new EngineTurnFailed({ cause: failure })) : Effect.never,
          ),
        )({ ...generation(signal), kind: "rephrase" });

      const requests = new GenerationRequests(config);
      const stopped = requests.run("stopped", generate()).catch((cause) => cause);
      const duplicate = await requests.run("stopped", generate()).catch((cause) => cause);
      requests.cancel("stopped");

      const outcomes = {
        timeout: config.timeout,
        busy: duplicate,
        stopped: await stopped,
        timedOut: await new GenerationRequests({ ...config, timeout: 1 })
          .run("slow", generate())
          .catch((cause) => cause),
        failed: await requests.run("empty", generate(new Error(""))).catch((cause) => cause),
      };

      expect(outcomes).toEqual({
        timeout: expected.timeout,
        busy: new ThreadError(expected.busy),
        stopped: new ThreadError(expected.stopped),
        timedOut: new ThreadError(expected.timedOut),
        failed: new ThreadError(expected.failed),
      });
    });
});
