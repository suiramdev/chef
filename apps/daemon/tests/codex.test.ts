import { describe, expect, test } from "bun:test";
/// <reference types="bun-types" />
import { execFile } from "node:child_process";
import { watch } from "node:fs";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import type { RunUsage, ToolActivity } from "@chef/domain";
import { Effect, Either, Schema } from "effect";

import {
  runAgent,
  type AgentApprovalDecision,
  type AgentApprovalRequest,
  type AgentRequest,
  type AgentResult,
} from "../src/agents";

const execute = promisify(execFile);
const owner = "chef-controlled-codex-owned-root-v1\n";
const fixtureSource = fileURLToPath(new URL("./fixtures/controlled-codex.mjs", import.meta.url));
const OwnedPid = Schema.Number.pipe(Schema.int(), Schema.positive());
const ProcessRecord = Schema.Struct({ pid: OwnedPid });

const CommandProcesses = Schema.Struct({
  provider: OwnedPid,
  shell: OwnedPid,
  command: OwnedPid,
  descendant: OwnedPid,
});

const plan = {
  name: "Audit checkout safety",
  repositories: [
    { repositoryId: "9d7be2c2-a4af-4b77-8188-f4833ce271be", branch: "chef/audit-safety" },
  ],
};

const planSchema = {
  type: "object",
  additionalProperties: false,
  required: ["name", "repositories"],
  properties: {
    name: { type: "string", minLength: 1, maxLength: 100 },
    repositories: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["repositoryId", "branch"],
        properties: { repositoryId: { type: "string" }, branch: { type: ["string", "null"] } },
      },
    },
  },
};

function deferred<T>() {
  return Promise.withResolvers<T>();
}

type Outcome = { ok: true; result: AgentResult } | { ok: false; error: string };

const SystemError = Schema.Struct({ code: Schema.Union(Schema.String, Schema.Number) });

function outcome(run: Promise<AgentResult>): Promise<Outcome> {
  return Effect.runPromise(
    Effect.tryPromise(() => run).pipe(
      Effect.match({
        onSuccess: (result): Outcome => ({ ok: true, result }),
        onFailure: (error): Outcome => ({ ok: false, error: String(error.error) }),
      }),
    ),
  );
}

async function missing(file: string) {
  return Effect.runPromise(
    Effect.tryPromise(() => readFile(file)).pipe(
      Effect.as(false),
      Effect.catchAll((error) => {
        const parsed = Schema.decodeUnknownEither(SystemError)(error.error);

        return Either.isRight(parsed) && parsed.right.code === "ENOENT"
          ? Effect.succeed(true)
          : Effect.fail(error);
      }),
    ),
  );
}

/** File events release phases; the real deadline only bounds a broken external Node process. */
async function waitFile(file: string): Promise<string> {
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  let finished = false;
  const watcher = watch(path.dirname(file), () => void check());
  const deadline = AbortSignal.timeout(10000);
  function finish(result: Either.Either<string, Error>) {
    if (finished) return;
    finished = true;
    watcher.close();
    deadline.removeEventListener("abort", expired);

    Either.match(result, { onLeft: reject, onRight: resolve });
  }

  function expired() {
    finish(Either.left(new Error(`Owned observation missing: ${path.basename(file)}`)));
  }

  deadline.addEventListener("abort", expired, { once: true });
  async function check() {
    await Effect.runPromise(
      Effect.tryPromise(() => readFile(file, "utf8")).pipe(
        Effect.match({
          onSuccess: (content) => finish(Either.right(content)),
          onFailure: (error) => {
            const parsed = Schema.decodeUnknownEither(SystemError)(error.error);

            if (Either.isLeft(parsed) || parsed.right.code !== "ENOENT") finish(Either.left(error));
          },
        }),
      ),
    );
  }

  void check();

  return promise;
}

interface ProcessSnapshot {
  pid: number;
  identity: string;
  command: string;
  state: string;
}

async function snapshot(pid: number): Promise<ProcessSnapshot | undefined> {
  return Effect.runPromise(
    Effect.tryPromise(() =>
      execute("/bin/ps", ["-p", String(pid), "-o", "pid=,stat=,lstart=,command="], {
        env: { PATH: "/usr/bin:/bin", LC_ALL: "C" },
        timeout: 5000,
      }),
    ).pipe(
      Effect.map(({ stdout }) => {
        const match = /^\s*(\d+)\s+(\S+)\s+((?:\S+\s+){4}\S+)\s+(.+)$/u.exec(stdout.trim());

        if (!match) return undefined;

        return { pid: Number(match[1]), state: match[2]!, identity: match[3]!, command: match[4]! };
      }),
      Effect.catchAll((error) => {
        const parsed = Schema.decodeUnknownEither(SystemError)(error.error);

        return Either.isRight(parsed) && parsed.right.code === 1
          ? Effect.succeed(undefined)
          : Effect.fail(error);
      }),
    ),
  );
}

const alive = (entry: ProcessSnapshot | undefined) =>
  entry !== undefined && !/^[ZX]/u.test(entry.state);

interface ControlledRun {
  controller: AbortController;
  finished: Promise<Outcome>;
  text: string[];
  activities: ToolActivity[];
  sessions: string[];
  usage: { report: RunUsage | null; session: string | null }[];
}

interface OwnedFixture {
  root: string;
  cwd: string;
  profile: string;
  executable: string;
  run(scenario: string, overrides?: Partial<AgentRequest>, gated?: boolean): ControlledRun;
  release(name: string): Promise<void>;
  observation(name: string): Promise<string>;
}

/** Real runAgent dispatch and Node provider process; no SDK/transport or module mocks. */
async function withFixture(use: (fixture: OwnedFixture) => Promise<void>) {
  const node = Bun.which("node");

  if (!node) throw new Error("These native-provider tests require the real Node executable.");
  const root = await realpath(await mkdtemp(path.join(tmpdir(), "chef-controlled-codex-")));
  const cwd = path.join(root, "conversation");
  const profile = path.join(root, "codex-home");
  const home = path.join(root, "home");
  const executable = path.join(root, "codex");
  const runs: ControlledRun[] = [];
  const owned = new Map<number, ProcessSnapshot>();

  await Effect.runPromise(
    Effect.acquireUseRelease(
      Effect.succeed(root),
      () =>
        Effect.tryPromise(async () => {
          for (const directory of [
            cwd,
            profile,
            home,
            path.join(home, ".codex"),
            path.join(root, "tmp"),
            path.join(root, "gates"),
            path.join(root, "observations"),
            path.join(root, "processes"),
          ])
            await mkdir(directory, { mode: 0o700 });

          await writeFile(path.join(root, ".chef-codex-fixture-owner"), owner, { mode: 0o600 });
          await writeFile(
            path.join(profile, "selected-provider.json"),
            JSON.stringify({ provider: "chatgpt-paid" }),
            { mode: 0o600 },
          );

          await copyFile(fixtureSource, executable);
          await symlink(
            fileURLToPath(new URL("../../../node_modules", import.meta.url)),
            path.join(root, "node_modules"),
            "dir",
          );

          await chmod(executable, 0o700);
          const fixture: OwnedFixture = {
            root,
            cwd,
            profile,
            executable,
            release: (name) =>
              writeFile(path.join(root, "gates", name), "released\n", { mode: 0o600 }),
            observation: (name) => waitFile(path.join(root, "observations", `${name}.json`)),
            run(scenario, overrides = {}, gated = false) {
              const controller = new AbortController();
              const text: string[] = [];
              const activities: ToolActivity[] = [];
              const sessions: string[] = [];
              const usage: ControlledRun["usage"] = [];
              const request: AgentRequest = {
                harnessId: "codex",
                executable,
                environment: {
                  PATH: `${path.dirname(node)}:/usr/bin:/bin`,
                  HOME: home,
                  CODEX_HOME: profile,
                  TMPDIR: path.join(root, "tmp"),
                  CHEF_CODEX_FIXTURE_ROOT: root,
                  CHEF_CODEX_FIXTURE_SCENARIO: scenario,
                  CHEF_CODEX_FIXTURE_GATED: gated ? "1" : "0",
                },
                prompt: "Exercise the owned native consumer contract; do not echo this prompt.",
                cwd,
                directories: [],
                untrustedDirectories: [cwd],
                resume: null,
                signal: controller.signal,
                onText: async (chunk) => {
                  text.push(chunk);
                },
                onToolActivity: async (activity) => {
                  activities.push(activity);
                },
                onSession: async (id) => {
                  sessions.push(id);
                },
                onUsage: async (report, session) => {
                  usage.push({ report, session });
                },
                onApproval: async () => ({ decision: "deny", message: "Unexpected approval." }),
                ...overrides,
              };

              const run = {
                controller,
                text,
                activities,
                sessions,
                usage,
                finished: outcome(runAgent(request)),
              };

              runs.push(run);

              return run;
            },
          };

          await use(fixture);
        }),
      () =>
        Effect.tryPromise(async () => {
          for (const run of runs) run.controller.abort();
          await Promise.all(runs.map((run) => run.finished));

          // A failed Stop assertion must not leave its bounded owned shell/descendant behind.
          const records = await Effect.runPromise(
            Effect.tryPromise(() => readdir(path.join(root, "processes"))).pipe(
              Effect.catchAll((error) => {
                const parsed = Schema.decodeUnknownEither(SystemError)(error.error);

                return Either.isRight(parsed) && parsed.right.code === "ENOENT"
                  ? Effect.succeed([])
                  : Effect.fail(error);
              }),
            ),
          );

          for (const name of records) {
            const record = Schema.decodeUnknownSync(ProcessRecord)(
              JSON.parse(await readFile(path.join(root, "processes", name), "utf8")),
            );

            const entry = await snapshot(record.pid);

            if (entry?.command.includes(root)) owned.set(entry.pid, entry);
          }

          const readyFile = path.join(root, "observations", "command-ready.json");

          if (!(await missing(readyFile))) {
            const pids = Schema.decodeUnknownSync(CommandProcesses)(
              JSON.parse(await readFile(readyFile, "utf8")),
            );

            for (const pid of Object.values(pids)) {
              const entry = await snapshot(pid);

              if (entry?.command.includes(root)) owned.set(pid, entry);
            }
          }

          for (const previous of owned.values()) {
            const current = await snapshot(previous.pid);

            if (
              alive(current) &&
              current!.identity === previous.identity &&
              current!.command === previous.command
            ) {
              await Effect.runPromise(
                Effect.try(() => process.kill(previous.pid, "SIGKILL")).pipe(
                  Effect.catchAll((error) => {
                    const parsed = Schema.decodeUnknownEither(SystemError)(error.error);

                    return Either.isRight(parsed) && parsed.right.code === "ESRCH"
                      ? Effect.void
                      : Effect.fail(error);
                  }),
                ),
              );
            }
          }

          // Preserve root evidence if any owned live process survived cleanup.
          const survivors = await Promise.all(
            [...owned.values()].map(async (previous) => {
              const current = await snapshot(previous.pid);

              return alive(current) && current!.identity === previous.identity;
            }),
          );

          if (survivors.some(Boolean))
            throw new Error(
              `Controlled Codex cleanup incomplete; owned evidence retained at ${root}.`,
            );

          await rm(root, { recursive: true, force: true });
        }).pipe(Effect.orDie),
    ),
  );
}

function expectRejected(result: Outcome) {
  expect(result.ok).toBe(false);

  if (!result.ok) expect(String(result.error)).not.toBe("");
}

function states(activities: readonly ToolActivity[], id: string) {
  return activities.filter((activity) => activity.callId === id).map((activity) => activity.status);
}

describe("Codex native consumer through public runAgent", () => {
  test("the controlled Node executable reports its pinned native version", async () => {
    await withFixture(async ({ executable }) => {
      const { stdout } = await execute(executable, ["--version"], {
        env: { PATH: `${path.dirname(Bun.which("node")!)}:/usr/bin:/bin` },
        timeout: 5000,
      });

      expect(stdout).toBe("codex-cli 0.153.4\n");
    });
  });

  test("a native final JSON message yields the exact semantic Thread plan", async () => {
    await withFixture(async (fixture) => {
      const run = fixture.run("metadata", { schema: planSchema });
      const result = await run.finished;

      expect(result.ok).toBe(true);

      if (result.ok) expect(result.result.structuredOutput).toEqual(plan);

      expect(run.activities).toEqual([]);
    });
  });

  test("fragmented UTF-8 streams only current text and reconciles the final suffix once", async () => {
    await withFixture(async (fixture) => {
      const prefix = deferred<void>();
      const text: string[] = [];
      const run = fixture.run(
        "text",
        {
          onText: async (chunk) => {
            text.push(chunk);

            if (text.join("") === "Hello \u{1F9D1}\u200D\u{1F373} — ") prefix.resolve();
          },
        },
        true,
      );

      let settled = false;
      void run.finished.then(() => {
        settled = true;
      });

      await prefix.promise;

      expect(text.join("")).toBe("Hello \u{1F9D1}\u200D\u{1F373} — ");
      expect(settled).toBe(false);
      expect(run.sessions).toHaveLength(1);

      await fixture.release("text-finish");

      expect((await run.finished).ok).toBe(true);
      expect(text.join("")).toBe("Hello \u{1F9D1}\u200D\u{1F373} — café\nDone.");
      expect(text.join("")).not.toContain("�");

      const reports = run.usage.filter((entry) => entry.report !== null);

      expect(reports).toHaveLength(1);
      expect(reports[0]).toEqual({
        session: run.sessions[0],
        report: {
          complete: false,
          costUsd: null,
          durationMs: 125,
          apiDurationMs: null,
          models: [],
        },
      });
    });
  });

  test("tool activity stays running until native completion without leaking private payloads", async () => {
    await withFixture(async (fixture) => {
      const started = deferred<void>();
      const activities: ToolActivity[] = [];
      const run = fixture.run(
        "activity",
        {
          onToolActivity: async (activity) => {
            activities.push(activity);

            if (
              ["native-command", "native-file", "native-mcp", "native-web"].every((id) =>
                states(activities, id).includes("running"),
              )
            )
              started.resolve();
          },
        },
        true,
      );

      await started.promise;

      for (const id of ["native-command", "native-file", "native-mcp", "native-web"])
        expect(states(activities, id)).toEqual(["running"]);

      expect(
        activities.find((activity) => activity.callId === "native-command")?.operation,
      ).toEqual({ command: "printf 'owned status'" });

      expect(activities.find((activity) => activity.callId === "native-file")?.operation).toEqual({
        path: path.join(fixture.root, "writes", "activity.txt"),
      });

      expect(activities.find((activity) => activity.callId === "native-mcp")?.operation).toEqual(
        {},
      );

      await fixture.release("activity-finish");

      expect((await run.finished).ok).toBe(true);
      expect(states(activities, "native-command")).toEqual(["running", "completed"]);
      expect(states(activities, "native-file")).toEqual(["running", "failed"]);
      expect(states(activities, "native-mcp")).toEqual(["running", "completed"]);
      expect(states(activities, "native-web")).toEqual(["running", "completed"]);
      expect(activities.some((activity) => activity.callId === "foreign-command")).toBe(false);
      expect(JSON.stringify({ activities, text: run.text })).not.toContain("PRIVATE_");
      expect(run.text.join("")).toBe("Owned activity finished.");
    });
  });

  test("native refusal prevents a real owned write and acceptance performs it", async () => {
    for (const decision of ["deny", "allow"] as const) {
      await withFixture(async (fixture) => {
        const run = fixture.run("write", { onApproval: async () => ({ decision }) });

        expect((await run.finished).ok).toBe(true);

        const file = path.join(fixture.root, "writes", "approved.txt");

        if (decision === "allow")
          expect(await readFile(file, "utf8")).toBe("Approved native write.\n");
        else expect(await missing(file)).toBe(true);

        expect(JSON.parse(await fixture.observation("write-string-owned-write"))).toEqual({
          decision: decision === "allow" ? "accept" : "decline",
        });
      });
    }
  });

  test("native cancel is distinct from decline and cannot authorize the owned write", async () => {
    await withFixture(async (fixture) => {
      const run = fixture.run("write", {
        onApproval: async () => ({ decision: "deny", interrupt: true }),
      });

      expectRejected(await run.finished);

      expect(await missing(path.join(fixture.root, "writes", "approved.txt"))).toBe(true);
      expect(JSON.parse(await fixture.observation("write-string-owned-write"))).toEqual({
        decision: "cancel",
      });
    });
  });

  test("numeric and string native request identities remain independent on one item", async () => {
    await withFixture(async (fixture) => {
      const first = deferred<AgentApprovalDecision>();
      const second = deferred<AgentApprovalDecision>();
      const both = deferred<void>();
      let count = 0;
      const run = fixture.run("mixed-approvals", {
        onApproval: async () => {
          count += 1;

          if (count === 1) return first.promise;
          both.resolve();

          return second.promise;
        },
      });

      await both.promise;
      second.resolve({ decision: "allow" });
      await fixture.observation("write-string-17");
      first.resolve({ decision: "deny" });

      expect((await run.finished).ok).toBe(true);
      expect(await missing(path.join(fixture.root, "writes", "number-17.txt"))).toBe(true);
      expect(await readFile(path.join(fixture.root, "writes", "string-17.txt"), "utf8")).toBe(
        "Approved native write.\n",
      );
    });
  });

  test("withdrawal aborts the local prompt and a late acceptance cannot create its file", async () => {
    await withFixture(async (fixture) => {
      const asked = deferred<AgentApprovalRequest>();
      const late = deferred<AgentApprovalDecision>();
      const run = fixture.run("withdrawal", {
        onApproval: async (request) => {
          asked.resolve(request);

          return late.promise;
        },
      });

      const request = await asked.promise;
      const aborted = deferred<void>();
      request.signal.addEventListener(
        "abort",
        () => {
          aborted.resolve();
        },
        { once: true },
      );

      await fixture.release("withdraw");
      await aborted.promise;

      expect(request.signal.aborted).toBe(true);

      late.resolve({ decision: "allow" });
      await fixture.release("withdrawal-finish");

      expect((await run.finished).ok).toBe(true);
      expect(await missing(path.join(fixture.root, "writes", "withdrawn.txt"))).toBe(true);
      expect(run.text.join("")).toBe("Owned request withdrawn.");
    });
  });

  test("duplicate question text preserves native identities and private-answer semantics", async () => {
    await withFixture(async (fixture) => {
      const questions: AgentApprovalRequest["questions"][] = [];
      const run = fixture.run("questions", {
        onApproval: async (request) => {
          questions.push(request.questions);

          expect(request.questions).toEqual([
            {
              id: "public-choice",
              secret: false,
              question: "Which value?",
              options: [
                { label: "blue", description: "Public route" },
                { label: "green", description: "Alternative route" },
              ],
              multiSelect: false,
            },
            {
              id: "secret-code",
              secret: true,
              question: "Which value?",
              options: [],
              multiSelect: false,
            },
          ]);

          return {
            decision: "allow",
            answers: { "public-choice": "blue", "secret-code": "owned-secret-731" },
          };
        },
      });

      expect((await run.finished).ok).toBe(true);
      expect(questions).toHaveLength(1);
      expect(
        await readFile(path.join(fixture.root, "writes", "question-authorized.txt"), "utf8"),
      ).toBe("Blue route authorized.\n");

      expect(run.text.join("")).toBe("Owned private authorization completed.");
      expect(
        JSON.stringify({ text: run.text, activities: run.activities, usage: run.usage }),
      ).not.toContain("owned-secret-731");
    });
  });

  test("unsupported grants, elicitation and unknown server methods never gain authority", async () => {
    await withFixture(async (fixture) => {
      let prompts = 0;
      const run = fixture.run("unsupported", {
        onApproval: async () => {
          prompts += 1;

          return { decision: "allow" };
        },
      });

      expect((await run.finished).ok).toBe(true);
      expect(prompts).toBe(0);
      expect(await missing(path.join(fixture.root, "writes", "unsafe-grant.txt"))).toBe(true);
      expect(run.text.join("")).toBe("Unsupported requests safely refused.");
    });
  });

  test("Stop awaits the real owned shell and detached descendant without reporting success", async () => {
    await withFixture(async (fixture) => {
      const run = fixture.run("command", { onApproval: async () => ({ decision: "allow" }) });
      const pids = Schema.decodeUnknownSync(CommandProcesses)(
        JSON.parse(await fixture.observation("command-ready")),
      );

      const before = await Promise.all(Object.values(pids).map(snapshot));

      for (const entry of before) {
        expect(alive(entry)).toBe(true);
        expect(entry?.command).toContain(fixture.root);
      }

      expect(new Set(Object.values(pids)).size).toBe(4);

      run.controller.abort();
      expectRejected(await run.finished);

      for (const pid of Object.values(pids)) expect(alive(await snapshot(pid))).toBe(false);

      expect(run.text.join("")).not.toContain("completed");
    });
  });

  test("a fresh provider resumes native memory only with its original profile and canonical cwd", async () => {
    await withFixture(async (fixture) => {
      const start = fixture.run("remember");

      expect((await start.finished).ok).toBe(true);
      expect(start.sessions).toHaveLength(1);

      const [firstProcess] = await readdir(path.join(fixture.root, "processes"));

      if (!firstProcess) throw new Error("The native provider did not record its owned PID.");
      const previous = Schema.decodeUnknownSync(ProcessRecord)(
        JSON.parse(await readFile(path.join(fixture.root, "processes", firstProcess), "utf8")),
      );

      expect(alive(await snapshot(previous.pid))).toBe(false);

      const id = start.sessions[0]!;
      const marker = start.text.join("").replace(/^Stored marker: /u, "");

      expect(marker).toMatch(/^native-[a-f0-9-]{36}$/u);

      const otherCwd = path.join(fixture.root, "other-conversation");
      const otherProfile = path.join(fixture.root, "other-profile");
      const alias = path.join(fixture.root, "conversation-alias");
      await mkdir(otherCwd);
      await mkdir(otherProfile);
      await symlink(fixture.cwd, alias, "dir");
      // Native unknown/wrong resumes fail, but do not destroy the valid session.
      const wrongCwd = fixture.run("recall", {
        cwd: otherCwd,
        untrustedDirectories: [otherCwd],
        resume: id,
      });

      expectRejected(await wrongCwd.finished);
      const wrongProfile = fixture.run("recall", {
        resume: id,
        environment: {
          PATH: `${path.dirname(Bun.which("node")!)}:/usr/bin:/bin`,
          HOME: path.join(fixture.root, "home"),
          CODEX_HOME: otherProfile,
          TMPDIR: path.join(fixture.root, "tmp"),
          CHEF_CODEX_FIXTURE_ROOT: fixture.root,
          CHEF_CODEX_FIXTURE_SCENARIO: "recall",
        },
      });

      expectRejected(await wrongProfile.finished);
      const unknown = fixture.run("recall", { resume: "a43bbd48-009b-4a25-b4fe-7b00a7b0019d" });
      expectRejected(await unknown.finished);
      const resumed = fixture.run("recall", {
        cwd: alias,
        untrustedDirectories: [fixture.cwd, alias],
        resume: id,
      });

      expect((await resumed.finished).ok).toBe(true);
      expect(resumed.sessions).toEqual([id]);
      expect(resumed.text.join("")).toBe(`Recalled marker: ${marker}`);
    });
  });

  test("invalid transport or native payload rejects recoverably instead of accepting a partial answer", async () => {
    for (const scenario of [
      "malformed",
      "invalid-payload",
      "oversized",
      "eof",
      "incompatible",
      "mismatch",
    ]) {
      await withFixture(async (fixture) => {
        const broken = fixture.run(scenario);
        expectRejected(await broken.finished);
        const session = broken.sessions[0] ?? null;
        const recovered = fixture.run("text", { resume: session });

        expect((await recovered.finished).ok).toBe(true);
        expect(recovered.text.join("")).toBe("Hello \u{1F9D1}\u200D\u{1F373} — café\nDone.");

        if (session) expect(recovered.sessions).toEqual([session]);
      });
    }
  });

  test("native failed or interrupted terminal status overrides an apparently complete item", async () => {
    for (const status of ["failed", "interrupted"]) {
      await withFixture(async (fixture) => {
        const run = fixture.run(status);
        expectRejected(await run.finished);

        expect(run.text.join("")).toBe("Partial native answer.");
      });
    }
  });

  test("a native willRetry error is not terminal until the owned completion gate is released", async () => {
    await withFixture(async (fixture) => {
      const run = fixture.run("retry");
      let settled = false;
      void run.finished.then(() => {
        settled = true;
      });

      await fixture.observation("retry-announced");

      expect(settled).toBe(false);

      await fixture.release("retry-finish");

      expect((await run.finished).ok).toBe(true);
      expect(run.text.join("")).toBe("Native retry recovered.");
    });
  });
});
