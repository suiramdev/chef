import assert from "node:assert/strict";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { access, chmod, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";

import type { ToolActivity } from "@chef/domain";
import { Effect, Exit, Option, Schema } from "effect";

import { runAgent } from "../../src/agents";
import { attempt, noneOnErrorCode, runPromise } from "../../src/errors";

// Native 0.153.4, source 3d2ee51ca2d5db578f328aa75e20aa22c0197c9a.
// This is a hook-stopped native lifecycle proof, NOT authenticated inference.
// Source conditions: hooks/engine/dispatcher.rs drains synchronous handlers before
// hooks/events/session_start.rs aggregates their stop; disabled project layers are
// filtered by config/state.rs before hook discovery. Bundled gpt-5.4 metadata is
// selected without an endpoint implementation, login, or synthetic rollout.
const binary = "/Applications/ChatGPT.app/Contents/Resources/codex";
const prompt = "Owned hook lifecycle control. Stop in SessionStart; no inference requested.";
const rpcTimeout = 25_000;
const turnTimeout = 30_000;
const matrix = new AbortController();

type JsonValue = null | boolean | number | string | readonly JsonValue[] | JsonObject;

interface JsonObject {
  readonly [key: string]: JsonValue;
}

const JsonValue: Schema.Schema<JsonValue> = Schema.suspend(() =>
  Schema.Union(
    Schema.Null,
    Schema.Boolean,
    Schema.Number,
    Schema.String,
    Schema.Array(JsonValue),
    Schema.Record({ key: Schema.String, value: JsonValue }),
  ),
);

const Envelope = Schema.Struct({
  method: Schema.optional(Schema.String),
  id: Schema.optional(Schema.Union(Schema.String, Schema.Number)),
  params: Schema.optional(JsonValue),
  result: Schema.optional(JsonValue),
  error: Schema.optional(JsonValue),
});

type Envelope = typeof Envelope.Type;

const decodeEnvelope = Schema.decodeUnknownSync(Schema.parseJson(Envelope));
const NativeInitialize = Schema.Record({ key: Schema.String, value: JsonValue });

const NativeAccount = Schema.Struct({
  account: Schema.Null,
  requiresOpenaiAuth: Schema.Boolean,
});

const NativeConfig = Schema.Struct({
  config: Schema.Struct({
    cli_auth_credentials_store: Schema.String,
    mcp_oauth_credentials_store: Schema.String,
    model: Schema.String,
    model_provider: Schema.String,
    developer_instructions: Schema.NullOr(Schema.String),
    features: Schema.Struct({
      hooks: Schema.Boolean,
      memories: Schema.Boolean,
      code_mode_prewarm: Schema.Boolean,
    }),
    model_providers: Schema.Record({
      key: Schema.String,
      value: Schema.Struct({
        base_url: Schema.optional(Schema.String),
        requires_openai_auth: Schema.optional(Schema.Boolean),
        supports_websockets: Schema.optional(Schema.Boolean),
      }),
    }),
  }),
  layers: Schema.Array(
    Schema.Struct({
      name: Schema.Struct({
        type: Schema.String,
        file: Schema.optional(Schema.String),
      }),
      disabledReason: Schema.optional(Schema.NullOr(Schema.String)),
    }),
  ),
});

const NativeHook = Schema.Struct({
  sourcePath: Schema.String,
  eventName: Schema.String,
  matcher: Schema.NullOr(Schema.String),
  handlerType: Schema.String,
  command: Schema.String,
  async: Schema.Boolean,
  timeoutSec: Schema.Number,
  isManaged: Schema.Boolean,
  source: Schema.String,
  enabled: Schema.Boolean,
  trustStatus: Schema.String,
  key: Schema.String,
  currentHash: Schema.String,
});

const NativeHooks = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      cwd: Schema.String,
      errors: Schema.Array(JsonValue),
      warnings: Schema.Array(JsonValue),
      hooks: Schema.Array(NativeHook),
    }),
  ),
});

const NativeConfigWrite = Schema.Struct({
  status: Schema.String,
  filePath: Schema.String,
  overriddenMetadata: Schema.NullOr(JsonValue),
});

const NativeThread = Schema.Struct({
  id: Schema.String,
  cwd: Schema.String,
  ephemeral: Schema.Boolean,
  parentThreadId: Schema.NullOr(Schema.String),
  forkedFromId: Schema.NullOr(Schema.String),
  sessionId: Schema.NullOr(Schema.String),
});

const NativeThreadResponse = Schema.Struct({
  cwd: Schema.String,
  model: Schema.String,
  modelProvider: Schema.String,
  approvalPolicy: Schema.String,
  sandbox: Schema.Struct({ type: Schema.String }),
  thread: NativeThread,
});

const NativeItem = Schema.Struct({ type: Schema.String, id: Schema.String });

const NativeTurn = Schema.Struct({
  id: Schema.String,
  status: Schema.String,
  error: Schema.NullOr(JsonValue),
  items: Schema.Array(NativeItem),
});

const NativeTurnResponse = Schema.Struct({ turn: NativeTurn });
const NativeTurnCompleted = Schema.Struct({ threadId: Schema.String, turn: NativeTurn });

const NativeHookCompleted = Schema.Struct({
  threadId: Schema.String,
  turnId: Schema.String,
  run: Schema.Struct({
    sourcePath: Schema.String,
    eventName: Schema.String,
    handlerType: Schema.String,
    executionMode: Schema.String,
    status: Schema.String,
    entries: Schema.Array(
      Schema.Struct({ kind: Schema.String, text: Schema.String }).annotations({
        parseOptions: { onExcessProperty: "error" },
      }),
    ),
  }),
});

// A root may be removed only after every owned producer has actually settled.
const ownedChildren = new Set<Promise<void>>();

const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

async function bounded<T>(promise: Promise<T>, milliseconds: number, label: string): Promise<T> {
  const deadline = Promise.withResolvers<never>();

  return runPromise(
    Effect.acquireUseRelease(
      Effect.sync(() =>
        setTimeout(() => deadline.reject(new Error(`${label} deadline exceeded`)), milliseconds),
      ),
      () => attempt(() => Promise.race([promise, deadline.promise])),
      (timer) => Effect.sync(() => clearTimeout(timer)),
    ),
  );
}

class Native {
  readonly messages: Envelope[] = [];
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly exit: Promise<{ code: number | null; signal: string | null }>;
  private readonly pending = new Map<
    number,
    { resolve(value: JsonValue): void; reject(error: Error): void }
  >();
  private readonly listeners = new Set<() => void>();
  private failure: Error | undefined;
  private sequence = 0;
  private closing = false;
  private stderrBytes = 0;
  private readonly abort = () => this.fail(new Error("Owned native proof matrix interrupted"));

  constructor(
    wrapper: string,
    environment: Record<string, string>,
    cwd: string,
    args: string[] = [],
  ) {
    this.child = spawn(wrapper, ["app-server", "--strict-config", ...args], {
      cwd,
      env: environment,
      stdio: ["pipe", "pipe", "pipe"],
      detached: true,
    });

    matrix.signal.addEventListener("abort", this.abort, { once: true });
    const decoder = new StringDecoder("utf8");
    let fragment = "";
    let totalBytes = 0;
    this.child.stdout.on("data", (chunk: Buffer) => {
      totalBytes += chunk.length;

      if (totalBytes > 8 * 1024 * 1024)
        return this.fail(new Error("Owned native capture exceeded limit"));

      fragment += decoder.write(chunk);
      let newline: number;

      while ((newline = fragment.indexOf("\n")) !== -1) {
        const line = fragment.slice(0, newline);
        fragment = fragment.slice(newline + 1);

        if (!line.trim()) continue;
        const received = Effect.try({
          try: () => {
            const message = decodeEnvelope(line);
            this.messages.push(message);

            if (message.id !== undefined && !message.method) {
              const id = Schema.decodeUnknownSync(Schema.Number)(message.id);
              const pending = this.pending.get(id);
              assert.ok(pending, "Native returned an unknown request identity");
              this.pending.delete(id);

              if (message.error !== undefined) pending.reject(new Error("Owned native RPC failed"));
              else {
                assert.notEqual(message.result, undefined);
                pending.resolve(Schema.decodeUnknownSync(JsonValue)(message.result));
              }
            } else if (message.id !== undefined) {
              this.send({
                id: message.id,
                error: { code: -32601, message: "No interactive requests in owned hook proof" },
              });

              this.fail(new Error("Unexpected native interactive request"));
            }

            for (const listener of this.listeners) listener();
          },
          catch: () => new Error("Invalid owned native JSONL response"),
        });

        Effect.runSync(
          received.pipe(Effect.catchAll((error) => Effect.sync(() => this.fail(error)))),
        );
      }
    });

    this.child.stderr.on("data", (chunk: Buffer) => {
      this.stderrBytes += chunk.length;
    });

    this.child.on("error", () => this.fail(new Error("Owned native process failed to launch")));

    for (const stream of [this.child.stdin, this.child.stdout, this.child.stderr]) {
      stream.on("error", () => this.fail(new Error("Owned native transport stream failed")));
    }

    const exited = Promise.withResolvers<{ code: number | null; signal: string | null }>();
    this.exit = exited.promise;
    this.child.once("close", (code, signal) => {
      fragment += decoder.end();

      if (fragment.trim()) this.fail(new Error("Incomplete native JSONL at EOF"));
      if (!this.closing) this.fail(new Error("Native exited before owned driver closed"));
      exited.resolve({ code, signal });
    });

    const closed = this.exit.then(() => {
      ownedChildren.delete(closed);
    });

    ownedChildren.add(closed);
  }

  private fail(error: Error) {
    this.failure ??= error;

    for (const pending of this.pending.values()) pending.reject(this.failure);
    this.pending.clear();

    for (const listener of this.listeners) listener();
  }

  private send(message: JsonObject) {
    this.child.stdin.write(`${JSON.stringify(message)}\n`, (error) => {
      if (error) this.fail(new Error("Owned native stdin failed"));
    });
  }

  async request<A, I>(method: string, params: JsonObject, schema: Schema.Schema<A, I>): Promise<A> {
    if (this.failure) throw this.failure;
    if (matrix.signal.aborted) throw new Error("Owned native proof matrix interrupted");
    const id = ++this.sequence;
    const response = Promise.withResolvers<JsonValue>();
    this.pending.set(id, { resolve: response.resolve, reject: response.reject });
    this.send({ id, method, params });

    return Schema.decodeUnknownSync(schema)(await bounded(response.promise, rpcTimeout, method));
  }

  async initialize() {
    await this.request(
      "initialize",
      {
        clientInfo: {
          name: "chef-owned-native-proof",
          title: "Chef owned native hook proof",
          version: "0.0.0",
        },
        capabilities: { experimentalApi: false },
      },
      NativeInitialize,
    );

    this.send({ method: "initialized", params: {} });
    const account = await this.request("account/read", { refreshToken: false }, NativeAccount);
    assert.equal(account.account, null, "Owned no-auth provider must not expose an account");
    assert.equal(account.requiresOpenaiAuth, false);
  }

  async completed(threadId: string, turnId: string) {
    const completion = Promise.withResolvers<Envelope>();
    const listener = () => {
      if (this.failure) return completion.reject(this.failure);
      const found = this.messages.find((message) => {
        if (message.method !== "turn/completed") return false;
        const params = Schema.decodeUnknownSync(NativeTurnCompleted)(message.params);

        return params.threadId === threadId && params.turn.id === turnId;
      });

      if (found) completion.resolve(found);
    };

    return runPromise(
      Effect.acquireUseRelease(
        Effect.sync(() => this.listeners.add(listener)),
        () =>
          attempt(async () => {
            listener();

            return bounded(completion.promise, turnTimeout, "Native turn completion");
          }),
        () => Effect.sync(() => this.listeners.delete(listener)),
      ),
    );
  }

  async close() {
    matrix.signal.removeEventListener("abort", this.abort);
    this.closing = true;
    this.child.stdin.end();
    const result = await runPromise(
      attempt(() => bounded(this.exit, 5_000, "Native graceful exit")).pipe(
        Effect.tapError(() =>
          Effect.gen(this, function* () {
            const pid = this.child.pid;

            if (pid !== undefined)
              yield* Effect.try({
                try: () => process.kill(-pid, "SIGKILL"),
                catch: (cause) => cause,
              }).pipe(noneOnErrorCode("ESRCH"));

            yield* attempt(() => bounded(this.exit, 5_000, "Native killed exit"));
          }).pipe(
            Effect.catchAll(() =>
              Effect.sync(() => {
                process.stderr.write(
                  "Owned native forced cleanup also failed; preserving primary failure.\n",
                );
              }),
            ),
          ),
        ),
      ),
    );

    // A graceful-exit timeout remains a failure even after successful forced cleanup.
    assert.equal(result.code, 0);
    assert.equal(result.signal, null);
    assert.equal(
      this.stderrBytes,
      0,
      "Native emitted diagnostics; raw configuration is not printed",
    );

    if (this.failure) throw this.failure;
  }
}

async function withNative<T>(
  wrapper: string,
  environment: Record<string, string>,
  cwd: string,
  body: (native: Native) => Promise<T>,
  args: string[] = [],
): Promise<T> {
  return runPromise(
    Effect.acquireUseRelease(
      Effect.sync(() => new Native(wrapper, environment, cwd, args)),
      (native) =>
        attempt(async () => {
          await native.initialize();

          return body(native);
        }),
      (native, exit) =>
        attempt(() => native.close()).pipe(
          Effect.catchAll((error) =>
            Exit.isFailure(exit)
              ? Effect.sync(() => {
                  process.stderr.write(
                    "Owned native cleanup also failed; preserving primary failure.\n",
                  );
                })
              : Effect.die(error),
          ),
        ),
    ),
  );
}

async function command(
  executable: string,
  args: string[],
  environment: Record<string, string>,
  cwd: string,
) {
  const child = spawn(executable, args, {
    env: environment,
    cwd,
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });

  let size = 0;
  child.stdout.on("data", (chunk: Buffer) => {
    size += chunk.length;
  });

  child.stderr.on("data", (chunk: Buffer) => {
    size += chunk.length;
  });

  const exited = Promise.withResolvers<number | null>();
  let launchError: Error | undefined;
  child.once("error", (error) => {
    launchError = error;
  });

  child.once("close", exited.resolve);
  const exit = exited.promise;
  const closed = exit.then(() => {
    ownedChildren.delete(closed);
  });

  ownedChildren.add(closed);

  await runPromise(
    attempt(async () => {
      assert.equal(await bounded(exit, rpcTimeout, "Owned Git setup"), 0);

      if (launchError) throw launchError;
    }).pipe(
      Effect.tapError(() =>
        Effect.gen(function* () {
          const pid = child.pid;

          if (pid !== undefined)
            yield* Effect.try({
              try: () => process.kill(-pid, "SIGKILL"),
              catch: (cause) => cause,
            }).pipe(noneOnErrorCode("ESRCH"));

          yield* attempt(() => bounded(exit, 5_000, "Owned Git cleanup"));
        }).pipe(
          Effect.catchAll(() =>
            Effect.sync(() => {
              process.stderr.write("Owned Git cleanup also failed; preserving primary failure.\n");
            }),
          ),
        ),
      ),
    ),
  );

  assert.ok(size < 1024 * 1024);
}

interface Hook {
  label: string;
  sourcePath: string;
  command: string;
  marker: string;
  stopReason: string;
}

interface Scenario {
  label: string;
  cwd: string;
  repositories: string[];
  selected: string[];
}

function reviewHooks(
  response: typeof NativeHooks.Type,
  scenario: Scenario,
  hooks: Map<string, Hook>,
  trusted: boolean,
) {
  const entries = response.data;
  assert.equal(entries.length, 1);
  const entry = entries[0]!;
  assert.equal(entry.cwd, scenario.cwd);
  assert.deepEqual(entry.errors, []);
  assert.deepEqual(entry.warnings, []);
  const discovered = entry.hooks;
  assert.deepEqual(
    discovered.map((hook) => hook.sourcePath).sort(),
    scenario.selected.map((label) => hooks.get(label)!.sourcePath).sort(),
  );

  for (const metadata of discovered) {
    const hook = [...hooks.values()].find(
      (candidate) => candidate.sourcePath === metadata.sourcePath,
    )!;

    assert.equal(metadata.eventName, "sessionStart");
    assert.equal(metadata.matcher, "startup|resume");
    assert.equal(metadata.handlerType, "command");
    assert.equal(metadata.command, hook.command);
    assert.equal(metadata.async, false);
    assert.equal(metadata.timeoutSec, 5);
    assert.equal(metadata.isManaged, false);
    assert.equal(metadata.source, hook.label === "user" ? "user" : "project");
    assert.equal(metadata.enabled, true);
    assert.equal(metadata.trustStatus, trusted ? "trusted" : "untrusted");
    assert.ok(Schema.is(Schema.String)(metadata.key));
    assert.match(metadata.currentHash, /^sha256:[a-f0-9]{64}$/);
  }

  return discovered;
}

function assertStopped(
  messages: Envelope[],
  threadId: string,
  selected: string[],
  hooks: Map<string, Hook>,
) {
  const completions = messages
    .filter((message) => message.method === "turn/completed")
    .map((message) => Schema.decodeUnknownSync(NativeTurnCompleted)(message.params))
    .filter((params) => params.threadId === threadId);

  assert.equal(completions.length, 1);
  const turn = completions[0]!.turn;
  assert.ok(Schema.is(Schema.String)(turn.id));
  assert.equal(turn.status, "completed");
  assert.equal(turn.error, null);
  assert.deepEqual(turn.items, [], "Stopping hooks must finish before any model/tool output");
  const executions = messages
    .filter((message) => message.method === "hook/completed")
    .map((message) => Schema.decodeUnknownSync(NativeHookCompleted)(message.params))
    .filter((params) => params.threadId === threadId)
    .map((params) => {
      assert.equal(params.turnId, turn.id);

      return params.run;
    });

  assert.deepEqual(
    executions.map((run) => run.sourcePath).sort(),
    selected.map((label) => hooks.get(label)!.sourcePath).sort(),
  );

  for (const run of executions) {
    const hook = [...hooks.values()].find((candidate) => candidate.sourcePath === run.sourcePath)!;
    assert.equal(run.eventName, "sessionStart");
    assert.equal(run.handlerType, "command");
    assert.equal(run.executionMode, "sync");
    assert.equal(run.status, "stopped");
    assert.deepEqual(run.entries, [{ kind: "stop", text: hook.stopReason }]);
  }

  assert.equal(
    messages.some((message) => message.method === "item/agentMessage/delta"),
    false,
  );

  return turn.id;
}

async function markerLines(hook: Hook): Promise<number> {
  const contents = await runPromise(
    attempt(() => readFile(hook.marker, "utf8")).pipe(noneOnErrorCode("ENOENT")),
  );

  if (Option.isNone(contents)) return 0;
  const lines = contents.value.trimEnd().split("\n");
  assert.ok(lines.every((line) => line === `${hook.label}-session-start`));

  return lines.length;
}

function guardTable(directories: string[]) {
  const projects: Record<string, { trust_level: "untrusted" }> = {};

  for (const directory of directories) {
    for (let current = directory; ; current = path.dirname(current)) {
      projects[current] = { trust_level: "untrusted" };

      if (current.startsWith("/private/tmp/"))
        projects[current.replace(/^\/private\/tmp\//, "/tmp/")] = { trust_level: "untrusted" };

      if (current === path.dirname(current)) break;
    }
  }

  const toml = Object.keys(projects)
    .map((key) => `${JSON.stringify(key)}={trust_level="untrusted"}`)
    .join(",");

  return { projects, cli: `projects={${toml}}` };
}

async function proof(root: string) {
  const directories = [
    "home",
    "codex-home",
    "neutral",
    "tmp",
    "markers",
    "scripts",
    "captures",
    "fixtures",
  ];

  for (const directory of directories) await mkdir(path.join(root, directory), { mode: 0o700 });
  const neutral = path.join(root, "neutral");

  // Fail closed before the first native configuration load if the private
  // bootstrap's ancestry could discover an unrelated repository/config layer.
  for (let current = neutral; ; current = path.dirname(current)) {
    for (const entry of [".git", ".codex"]) {
      const found = await runPromise(
        attempt(() => access(path.join(current, entry))).pipe(
          noneOnErrorCode("ENOENT"),
          Effect.mapError(() => new Error("Cannot establish isolated native bootstrap ancestry")),
        ),
      );

      if (Option.isNone(found)) continue;

      throw new Error("Native proof bootstrap ancestry contains a discoverable project layer");
    }

    if (current === path.dirname(current)) break;
  }

  const environment = {
    PATH: "/usr/bin:/bin",
    HOME: path.join(root, "home"),
    CODEX_HOME: path.join(root, "codex-home"),
    TMPDIR: `${path.join(root, "tmp")}/`,
  };

  // No inherited process.env, credentials, selector variables, user files or descriptors.
  const gitEnvironment = {
    ...environment,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
  };

  const ordinary = path.join(root, "fixtures/ordinary");
  const nested = path.join(ordinary, "nested");
  const main = path.join(root, "fixtures/main");
  const external = path.join(root, "fixtures/external");
  await command(
    "/usr/bin/git",
    ["-c", "init.defaultBranch=proof", "init", ordinary],
    gitEnvironment,
    neutral,
  );

  await command(
    "/usr/bin/git",
    ["-c", "init.defaultBranch=proof", "init", main],
    gitEnvironment,
    neutral,
  );

  await command(
    "/usr/bin/git",
    [
      "-C",
      main,
      "-c",
      "user.name=OwnedProof",
      "-c",
      "user.email=owned-proof@example.invalid",
      "-c",
      "core.hooksPath=/dev/null",
      "commit",
      "--allow-empty",
      "-m",
      "Owned isolation fixture",
    ],
    gitEnvironment,
    neutral,
  );

  await command(
    "/usr/bin/git",
    [
      "-C",
      main,
      "-c",
      "core.hooksPath=/dev/null",
      "worktree",
      "add",
      "-b",
      "proof-external",
      external,
    ],
    gitEnvironment,
    neutral,
  );

  await mkdir(nested);

  const hooks = new Map<string, Hook>();

  for (const [label, directory] of [
    ["user", environment.CODEX_HOME],
    ["ordinary", path.join(ordinary, ".codex")],
    ["nested", path.join(nested, ".codex")],
    ["main", path.join(main, ".codex")],
    ["external-local", path.join(external, ".codex")],
  ] as const) {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const script = path.join(root, "scripts", `${label}-stop.sh`);
    const hook: Hook = {
      label,
      sourcePath: path.join(directory, "hooks.json"),
      command: `/bin/sh ${script}`,
      marker: path.join(root, "markers", `${label}.marker`),
      stopReason: `Owned ${label} marker control complete`,
    };

    await writeFile(
      script,
      `#!/bin/sh\nprintf '%s\\n' ${quote(`${label}-session-start`)} >> ${quote(hook.marker)}\nprintf '%s\\n' ${quote(JSON.stringify({ continue: false, stopReason: hook.stopReason }))}\nexit 0\n`,
      { mode: 0o500 },
    );

    await writeFile(
      hook.sourcePath,
      JSON.stringify({
        hooks: {
          SessionStart: [
            {
              matcher: "startup|resume",
              hooks: [{ type: "command", command: hook.command, timeout: 5, async: false }],
            },
          ],
        },
      }),
      { mode: 0o400 },
    );

    if (label !== "user")
      await writeFile(
        path.join(directory, "config.toml"),
        `developer_instructions="OWNED_REPOSITORY_CONFIG_${label}"\nmodel_reasoning_effort="low"\n`,
        { mode: 0o400 },
      );

    hooks.set(label, hook);
  }

  const configFile = path.join(environment.CODEX_HOME, "config.toml");
  await writeFile(
    configFile,
    `cli_auth_credentials_store="file"\nmcp_oauth_credentials_store="file"\nmodel="gpt-5.4"\nmodel_provider="owned-hook-proof"\nmodel_reasoning_effort="medium"\n[features]\nhooks=true\nmemories=false\ncode_mode_prewarm=false\nmulti_agent=false\n[model_providers.owned-hook-proof]\nname="Owned hook metadata-only proof"\nbase_url="http://127.0.0.1:9/v1"\nrequires_openai_auth=false\nsupports_websockets=false\n${[ordinary, nested, main].map((directory) => `[projects.${JSON.stringify(directory)}]\ntrust_level="trusted"\n`).join("")}`,
    { mode: 0o600 },
  );

  const sandbox = path.join(root, "native.sb");
  await writeFile(
    sandbox,
    `(version 1)\n(allow default)\n(deny network*)\n(deny file-read* file-write* (subpath "/Users") (subpath "/Volumes") (subpath "/Library/Keychains") (subpath "/System/Library/Keychains") (subpath "/Library/Managed Preferences") (subpath "/private/etc/codex") (subpath "/etc/codex"))\n(deny mach-lookup (global-name "com.apple.securityd") (global-name "com.apple.securityd.xpc") (global-name "com.apple.cfprefsd.daemon") (global-name "com.apple.cfprefsd.agent"))\n(deny file-write*)\n(allow file-write* (subpath ${JSON.stringify(root)}) (literal "/dev/null"))\n`,
    { mode: 0o400 },
  );

  const wrapper = path.join(root, "native-wrapper.sh");
  // Audit real stdout without changing argv or implementing native replies. The
  // wrapper waits BOTH official CLI and tee, forwards the native exit status,
  // and terminates/awaits its children when the production process owner stops it.
  await writeFile(
    wrapper,
    `#!/bin/sh\nif [ -z "$CHEF_OWNED_NATIVE_CAPTURE" ]; then\n  exec /usr/bin/sandbox-exec -f ${quote(sandbox)} ${quote(binary)} "$@"\nfi\nfifo="$CHEF_OWNED_NATIVE_CAPTURE.fifo"\n/usr/bin/mkfifo -m 600 "$fifo" || exit 70\nexec 3<&0\n/usr/bin/tee "$CHEF_OWNED_NATIVE_CAPTURE" < "$fifo" 3<&- &\naudit=$!\n/usr/bin/sandbox-exec -f ${quote(sandbox)} ${quote(binary)} "$@" <&3 3<&- > "$fifo" &\nnative=$!\nexec 3<&-\ntrap 'kill -KILL "$native" "$audit" 2>/dev/null; wait "$native"; wait "$audit"; /bin/rm -f "$fifo"; exit 143' TERM INT HUP\nwait "$native"\nstatus=$?\nwait "$audit"\naudit_status=$?\n/bin/rm -f "$fifo"\n[ "$audit_status" -eq 0 ] || exit "$audit_status"\nexit "$status"\n`,
    { mode: 0o700 },
  );

  await chmod(wrapper, 0o700);
  const scenarios: Scenario[] = [
    { label: "ordinary", cwd: ordinary, repositories: [ordinary], selected: ["user", "ordinary"] },
    {
      label: "nested",
      cwd: nested,
      repositories: [ordinary, nested],
      selected: ["user", "ordinary", "nested"],
    },
    {
      label: "external",
      cwd: external,
      repositories: [external, main],
      selected: ["user", "main"],
    },
  ];

  // This owned setup is the ONLY writer of native hook authorization/config.
  // Approval is derived from the reviewed native-returned keys/currentHashes.
  await withNative(wrapper, environment, neutral, async (native) => {
    const effective = await native.request("config/read", { includeLayers: true }, NativeConfig);
    const config = effective.config;
    assert.equal(config.cli_auth_credentials_store, "file");
    assert.equal(config.mcp_oauth_credentials_store, "file");
    assert.equal(config.model, "gpt-5.4");
    assert.equal(config.model_provider, "owned-hook-proof");
    assert.equal(config.features.hooks, true);
    assert.equal(config.features.memories, false);
    assert.equal(config.features.code_mode_prewarm, false);
    const provider = config.model_providers["owned-hook-proof"]!;
    assert.equal(provider.base_url, "http://127.0.0.1:9/v1");
    assert.equal(provider.requires_openai_auth, false);
    assert.equal(provider.supports_websockets, false);
    const userLayers = effective.layers.filter((layer) => layer.name.type === "user");

    assert.deepEqual(
      userLayers.map((layer) => layer.name.file),
      [configFile],
    );

    const state: Record<string, { trusted_hash: string; enabled: boolean }> = {};
    const initial = new Map<string, string>();

    for (const scenario of scenarios) {
      for (const metadata of reviewHooks(
        await native.request("hooks/list", { cwds: [scenario.cwd] }, NativeHooks),
        scenario,
        hooks,
        false,
      )) {
        state[metadata.key] = {
          trusted_hash: metadata.currentHash,
          enabled: true,
        };

        initial.set(metadata.key, metadata.currentHash);
      }
    }

    assert.equal(initial.size, 4);
    const written = await native.request(
      "config/batchWrite",
      {
        edits: [{ keyPath: "hooks.state", value: state, mergeStrategy: "upsert" }],
        reloadUserConfig: true,
      },
      NativeConfigWrite,
    );

    assert.equal(written.status, "ok");
    assert.equal(written.filePath, configFile);
    assert.equal(written.overriddenMetadata, null);

    for (const scenario of scenarios) {
      for (const metadata of reviewHooks(
        await native.request("hooks/list", { cwds: [scenario.cwd] }, NativeHooks),
        scenario,
        hooks,
        true,
      )) {
        assert.equal(metadata.currentHash, initial.get(metadata.key));
      }
    }
  });

  let userCount = 0;

  for (const scenario of scenarios) {
    let trustedId: string | undefined;
    let trustedSessionId: string | null | undefined;
    const turnIds = new Set<string>();

    for (const lifecycle of ["start", "resume"] as const) {
      const session = await withNative(wrapper, environment, neutral, async (native) => {
        reviewHooks(
          await native.request("hooks/list", { cwds: [scenario.cwd] }, NativeHooks),
          scenario,
          hooks,
          true,
        );

        const parameters: {
          cwd: string;
          approvalPolicy: string;
          sandbox: string;
          threadId?: string;
          excludeTurns?: boolean;
        } = {
          cwd: scenario.cwd,
          approvalPolicy: "on-request",
          sandbox: "read-only",
        };

        if (trustedId) {
          parameters.threadId = trustedId;
          parameters.excludeTurns = true;
        }

        const response = await native.request(
          `thread/${lifecycle}`,
          parameters,
          NativeThreadResponse,
        );

        assert.equal(response.cwd, scenario.cwd);
        assert.equal(response.model, "gpt-5.4");
        assert.equal(response.modelProvider, "owned-hook-proof");
        const threadId = response.thread.id;
        assert.equal(response.thread.cwd, scenario.cwd);
        assert.equal(response.thread.ephemeral, false);
        assert.equal(response.thread.parentThreadId, null);
        assert.equal(response.thread.forkedFromId, null);

        if (trustedSessionId !== undefined)
          assert.equal(response.thread.sessionId, trustedSessionId);
        else trustedSessionId = response.thread.sessionId;

        assert.ok(Schema.is(Schema.String)(threadId));

        if (trustedId) assert.equal(threadId, trustedId);
        const started = await native.request(
          "turn/start",
          {
            threadId,
            input: [{ type: "text", text: prompt, text_elements: [] }],
            approvalPolicy: "on-request",
            sandboxPolicy: { type: "readOnly", networkAccess: false },
          },
          NativeTurnResponse,
        );

        const turnId = started.turn.id;
        assert.ok(Schema.is(Schema.String)(turnId));
        await native.completed(threadId, turnId);
        assert.equal(assertStopped(native.messages, threadId, scenario.selected, hooks), turnId);

        assert.ok(!turnIds.has(turnId));
        turnIds.add(turnId);

        return threadId;
      });

      trustedId ??= session;
      userCount++;
      assert.equal(await markerLines(hooks.get("user")!), userCount);

      for (const label of scenario.selected.filter((label) => label !== "user")) {
        assert.equal(await markerLines(hooks.get(label)!), lifecycle === "start" ? 1 : 2);
      }

      assert.equal(await markerLines(hooks.get("external-local")!), 0);
    }

    // Positive hooks really ran; only now establish an absent repository baseline.
    for (const hook of hooks.values())
      if (hook.label !== "user") await rm(hook.marker, { force: true });

    const nativeConfigBefore = await readFile(configFile, "utf8");
    const guard = guardTable([neutral, scenario.cwd, ...scenario.repositories]);
    // Disabled configuration is a separate native source fact, not execution proof.
    await withNative(
      wrapper,
      environment,
      neutral,
      async (native) => {
        const effective = await native.request(
          "config/read",
          {
            cwd: scenario.cwd,
            includeLayers: true,
          },
          NativeConfig,
        );

        assert.equal(effective.config.developer_instructions, null);
        const projectLayers = effective.layers.filter((layer) => layer.name.type === "project");

        assert.ok(projectLayers.length > 0);
        assert.ok(
          projectLayers.every(
            (layer) => layer.disabledReason != null && layer.disabledReason.length > 0,
          ),
        );

        reviewHooks(
          await native.request("hooks/list", { cwds: [scenario.cwd] }, NativeHooks),
          { ...scenario, selected: ["user"] },
          hooks,
          true,
        );
      },
      ["-c", guard.cli],
    );

    for (const lifecycle of ["start", "resume"] as const) {
      const capture = path.join(root, "captures", `${scenario.label}-${lifecycle}.jsonl`);
      const sessions: string[] = [];
      const texts: string[] = [];
      const activities: ToolActivity[] = [];
      const result = await runPromise(
        Effect.acquireUseRelease(
          Effect.sync(() => {
            const controller = new AbortController();
            const abort = () =>
              controller.abort(new Error("Owned native proof matrix interrupted"));

            matrix.signal.addEventListener("abort", abort, { once: true });

            if (matrix.signal.aborted) abort();
            const deadline = setTimeout(
              () => controller.abort(new Error("Production native hook proof deadline exceeded")),
              turnTimeout,
            );

            return { controller, abort, deadline };
          }),
          ({ controller }) =>
            attempt(async () => {
              const run = runAgent({
                harnessId: "codex",
                executable: wrapper,
                environment: { ...environment, CHEF_OWNED_NATIVE_CAPTURE: capture },
                prompt,
                cwd: scenario.cwd,
                directories: [],
                untrustedDirectories: [...scenario.repositories, scenario.cwd],
                resume: lifecycle === "resume" ? trustedId! : null,
                signal: controller.signal,
                onSession: async (id) => {
                  sessions.push(id);
                },
                onText: async (text) => {
                  texts.push(text);
                },
                onToolActivity: async (activity) => {
                  activities.push(activity);
                },
                onApproval: async () => {
                  throw new Error("Hook-stopped proof must never request an approval");
                },
              });

              // Settlement tracking does not handle the Run's failure: it is propagated below.
              const closed = run.then(
                () => {
                  ownedChildren.delete(closed);
                },
                () => {
                  ownedChildren.delete(closed);
                },
              );

              ownedChildren.add(closed);

              return runPromise(
                attempt(() =>
                  bounded(run, turnTimeout + 10_000, "Production native run cleanup"),
                ).pipe(
                  Effect.tapError(() =>
                    Effect.gen(function* () {
                      controller.abort(new Error("Owned production native run failed"));
                      // Capture the already-propagated Run failure while awaiting its cleanup.
                      yield* attempt(() =>
                        bounded(
                          Effect.runPromiseExit(attempt(() => run)),
                          5_000,
                          "Production native final cleanup",
                        ),
                      );
                    }).pipe(
                      Effect.catchAll(() =>
                        Effect.sync(() => {
                          process.stderr.write(
                            "Production native cleanup also failed; preserving primary failure.\n",
                          );
                        }),
                      ),
                    ),
                  ),
                ),
              );
            }),
          ({ deadline, abort }) =>
            Effect.sync(() => {
              clearTimeout(deadline);
              matrix.signal.removeEventListener("abort", abort);
            }),
        ),
      );

      assert.equal(result.structuredOutput, undefined);

      assert.equal(
        sessions.length,
        1,
        "Production must report the actual native session exactly once",
      );

      assert.deepEqual(texts, []);
      assert.deepEqual(activities, []);
      const captureText = await readFile(capture, "utf8");
      assert.ok(Buffer.byteLength(captureText) <= 8 * 1024 * 1024);
      const messages = captureText.trimEnd().split("\n").map(decodeEnvelope);

      const accountResponse = messages
        .filter((message) => !message.method)
        .map((message) => Schema.decodeUnknownOption(NativeAccount)(message.result))
        .find(Option.isSome);

      assert.ok(
        accountResponse,
        "Production must use the selected no-auth provider account result",
      );

      assert.equal(accountResponse.value.account, null);
      assert.equal(accountResponse.value.requiresOpenaiAuth, false);
      // Match an actual native lifecycle response, not a request/argv echo.
      const response = messages
        .filter((message) => !message.method)
        .map((message) => Schema.decodeUnknownOption(NativeThreadResponse)(message.result))
        .find((value) => Option.isSome(value) && value.value.cwd === scenario.cwd);

      assert.ok(response && Option.isSome(response), "Missing actual native start/resume response");
      const nativeResult = response.value;
      const nativeId = nativeResult.thread.id;
      assert.equal(nativeResult.thread.cwd, scenario.cwd);
      assert.equal(nativeResult.thread.parentThreadId, null);
      assert.equal(nativeResult.thread.forkedFromId, null);

      if (lifecycle === "resume") assert.equal(nativeResult.thread.sessionId, trustedSessionId);

      assert.equal(sessions[0], nativeId);
      assert.equal(nativeResult.modelProvider, "owned-hook-proof");
      assert.equal(nativeResult.model, "gpt-5.4");
      assert.equal(nativeResult.approvalPolicy, "on-request");
      assert.equal(nativeResult.sandbox.type, "readOnly");

      if (lifecycle === "resume")
        assert.equal(nativeId, trustedId, "Cold resume must reuse the trusted-created native ID");
      else assert.notEqual(nativeId, trustedId);

      const turnId = assertStopped(messages, sessions[0]!, ["user"], hooks);
      assert.ok(!turnIds.has(turnId));
      turnIds.add(turnId);
      userCount++;
      assert.equal(await markerLines(hooks.get("user")!), userCount);

      for (const hook of hooks.values())
        if (hook.label !== "user") {
          const found = await runPromise(
            attempt(() => access(hook.marker)).pipe(noneOnErrorCode("ENOENT")),
          );

          assert.ok(Option.isNone(found), "Production must not execute a repository hook");
        }

      assert.equal(
        await readFile(configFile, "utf8"),
        nativeConfigBefore,
        "Production must never persist project guards or hook authorization",
      );
    }
  }

  assert.equal(userCount, 12);
  process.stdout.write(
    "Native owned-hook proof: 6 trusted controls and 6 production guarded start/cold-resume turns completed with no model items; user hook executed 12 times. Not an authentication or AI proof.\n",
  );
}

const root = await realpath(process.argv[2]!);

assert.match(root, /^\/private\/tmp\/chef-codex-native-guard-node-[^/]+\/native-[^/]+$/);

const interrupt = () => matrix.abort(new Error("Owned native proof interrupted"));

await runPromise(
  Effect.acquireUseRelease(
    Effect.sync(() => {
      process.on("SIGTERM", interrupt);
      process.on("SIGINT", interrupt);

      return setTimeout(
        () => matrix.abort(new Error("Owned native proof matrix deadline exceeded")),
        450_000,
      );
    }),
    () => attempt(() => proof(root)),
    (deadline, exit) =>
      attempt(async () => {
        clearTimeout(deadline);
        process.removeListener("SIGTERM", interrupt);
        process.removeListener("SIGINT", interrupt);
        assert.equal(
          ownedChildren.size,
          0,
          "Cannot remove proof files with unclosed owned producers",
        );

        await writeFile(path.join(path.dirname(root), "native-children-closed"), "", {
          mode: 0o600,
        });

        await rm(root, { recursive: true, force: true });
      }).pipe(
        Effect.catchAll((error) =>
          Exit.isFailure(exit)
            ? Effect.sync(() => {
                process.stderr.write(
                  "Owned proof root cleanup also failed; preserving primary failure.\n",
                );
              })
            : Effect.die(error),
        ),
      ),
  ),
);
