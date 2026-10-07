import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { once } from "node:events";
import { lstat, mkdtemp, realpath, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { StringDecoder } from "node:string_decoder";

import type { AgentAccountStatus, ToolActivity, ToolOperation } from "@chef/domain";
import { Effect, Option, Schema } from "effect";

import type { AgentApprovalRequest, AgentRequest, AgentResult } from "./agents";
import { attempt, noneOnErrorCode, runPromise } from "./errors";
import { processTable, terminateTree, type ProcessIdentity } from "./processes";
import { readGitTrustRoots } from "./threads";

const incompatible =
  "This Codex CLI doesn't support Chef's app-server contract. Update Codex and retry.";

const lineLimit = 8 * 1024 * 1024;
const repositoryMarkers = [".git", ".codex"] as const;
const Id = Schema.Union(Schema.String, Schema.Number);

const Envelope = Schema.Struct({
  id: Schema.optional(Id),
  method: Schema.optional(Schema.String),
  params: Schema.optional(Schema.Unknown),
  result: Schema.optional(Schema.Unknown),
  error: Schema.optional(Schema.Struct({ code: Schema.Number, message: Schema.String })),
});

const decodeEnvelope = Schema.decodeUnknownOption(Schema.parseJson(Envelope));
const ObjectResult = Schema.Record({ key: Schema.String, value: Schema.Unknown });
const decodeObject = Schema.decodeUnknownOption(ObjectResult);
const decodeJson = Schema.decodeUnknownOption(Schema.parseJson(Schema.Unknown));

const decodeThread = Schema.decodeUnknownOption(
  Schema.Struct({ thread: Schema.Struct({ id: Schema.NonEmptyString }) }),
);

const Turn = Schema.Struct({
  id: Schema.NonEmptyString,
  status: Schema.Literal("inProgress", "completed", "interrupted", "failed"),
  error: Schema.NullOr(Schema.Struct({ message: Schema.String })),
  durationMs: Schema.optional(Schema.NullOr(Schema.Number)),
});

const decodeTurn = Schema.decodeUnknownOption(Schema.Struct({ turn: Turn }));

const decodeTurnEvent = Schema.decodeUnknownOption(
  Schema.Struct({ threadId: Schema.String, turn: Turn }),
);

const decodeDelta = Schema.decodeUnknownOption(
  Schema.Struct({
    threadId: Schema.String,
    turnId: Schema.String,
    itemId: Schema.String,
    delta: Schema.String,
  }),
);

const Item = Schema.Struct({
  type: Schema.String,
  id: Schema.NonEmptyString,
  text: Schema.optional(Schema.String),
  status: Schema.optional(Schema.String),
  command: Schema.optional(Schema.String),
  server: Schema.optional(Schema.String),
  tool: Schema.optional(Schema.String),
  query: Schema.optional(Schema.String),
  changes: Schema.optional(Schema.Array(Schema.Struct({ path: Schema.String }))),
});

const decodeItem = Schema.decodeUnknownOption(
  Schema.Struct({ threadId: Schema.String, turnId: Schema.String, item: Item }),
);

const Approval = Schema.Struct({
  threadId: Schema.String,
  turnId: Schema.String,
  itemId: Schema.String,
  command: Schema.optional(Schema.NullOr(Schema.String)),
  cwd: Schema.optional(Schema.NullOr(Schema.String)),
  reason: Schema.optional(Schema.NullOr(Schema.String)),
  grantRoot: Schema.optional(Schema.NullOr(Schema.String)),
  networkApprovalContext: Schema.optional(
    Schema.NullOr(Schema.Struct({ host: Schema.String, protocol: Schema.String })),
  ),
});

const decodeApproval = Schema.decodeUnknownOption(Approval);

const decodeQuestions = Schema.decodeUnknownOption(
  Schema.Struct({
    threadId: Schema.String,
    turnId: Schema.String,
    itemId: Schema.String,
    questions: Schema.Array(
      Schema.Struct({
        id: Schema.NonEmptyString,
        question: Schema.String,
        isSecret: Schema.Boolean,
        options: Schema.NullOr(
          Schema.Array(Schema.Struct({ label: Schema.String, description: Schema.String })),
        ),
      }),
    ),
  }),
);

const decodeResolved = Schema.decodeUnknownOption(
  Schema.Struct({ threadId: Schema.String, requestId: Id }),
);

const decodeAccount = Schema.decodeUnknownOption(
  Schema.Struct({
    account: Schema.NullOr(
      Schema.Union(
        Schema.Struct({ type: Schema.Literal("apiKey") }),
        Schema.Struct({
          type: Schema.Literal("chatgpt"),
          email: Schema.NullOr(Schema.String),
          planType: Schema.String,
        }),
        Schema.Struct({
          type: Schema.Literal("amazonBedrock"),
          usesCodexManagedCredentials: Schema.Boolean,
        }),
      ),
    ),
    requiresOpenaiAuth: Schema.Boolean,
  }),
);

const decodeLayers = Schema.decodeUnknownOption(
  Schema.Struct({
    layers: Schema.NullOr(
      Schema.Array(
        Schema.Struct({
          name: Schema.Struct({ type: Schema.String }),
          config: Schema.Unknown,
          disabledReason: Schema.optional(Schema.NullOr(Schema.String)),
        }),
      ),
    ),
  }),
);

const decodeProjects = Schema.decodeUnknownOption(
  Schema.Struct({
    projects: Schema.optional(
      Schema.Record({
        key: Schema.String,
        value: Schema.Struct({ trust_level: Schema.optional(Schema.String) }),
      }),
    ),
  }),
);

const paidPlans: ReadonlySet<string> = new Set([
  "go",
  "plus",
  "pro",
  "prolite",
  "team",
  "self_serve_business_prolite",
  "self_serve_business_usage_based",
  "business",
  "ent26",
  "enterprise_cbp_automation",
  "enterprise_cbp_usage_based",
  "enterprise",
  "edu",
  "edu_plus",
  "edu_pro",
]);

type Wire = typeof Envelope.Type;

type NativeTurn = typeof Turn.Type;

type Projects = Record<string, { trust_level: "untrusted" }>;

type NativeObject = { [key: string]: NonNullable<AgentRequest["schema"]>[string] };

interface Outbound {
  id?: string | number;
  method?: string;
  params?: NativeObject;
  result?: NativeObject;
  error?: { code: number; message: string };
}

function required<A>(result: Option.Option<A>): A {
  if (Option.isNone(result)) throw new Error(incompatible);

  return result.value;
}

function bounded(value: string, maximum: number): string {
  let end = Math.min(value.length, maximum);

  if (
    end < value.length &&
    value.charCodeAt(end - 1) >= 0xd800 &&
    value.charCodeAt(end - 1) <= 0xdbff &&
    value.charCodeAt(end) >= 0xdc00 &&
    value.charCodeAt(end) <= 0xdfff
  )
    end--;

  return value.slice(0, end);
}

function ancestors(path: string, projects: Projects) {
  let current = resolve(path);

  for (;;) {
    if (!Object.hasOwn(projects, current)) projects[current] = { trust_level: "untrusted" };
    const parent = dirname(current);

    if (parent === current) return;
    current = parent;
  }
}

async function guards(
  bootstrap: string,
  directories: readonly string[],
  signal: AbortSignal,
  environment: Readonly<NodeJS.ProcessEnv>,
): Promise<Projects> {
  // A managed layer can override CLI trust before initialize. The bootstrap must therefore
  // have no discoverable repository layer even before those managed conflicts can be decoded.
  let ancestor = bootstrap;

  for (;;) {
    for (const entry of repositoryMarkers) {
      const found = await runPromise(
        attempt(() => lstat(join(ancestor, entry))).pipe(noneOnErrorCode("ENOENT")),
      );

      if (Option.isSome(found))
        throw new Error(
          "Codex requires a neutral temporary directory outside repository configuration. Check the native temporary-directory setting and retry.",
        );
    }

    const parent = dirname(ancestor);

    if (parent === ancestor) break;
    ancestor = parent;
  }

  const projects: Projects = {};
  const paths = new Set([bootstrap, ...directories]);

  for (const path of paths) {
    signal.throwIfAborted();
    ancestors(path, projects);
    const canonical = await realpath(path);
    ancestors(canonical, projects);
    const roots = await readGitTrustRoots(canonical, signal, environment);

    for (const root of roots) ancestors(root, projects);
  }

  return projects;
}

class CodexClient {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly identity: Promise<ProcessIdentity | undefined>;
  private readonly ownedProcesses = new Map<number, ProcessIdentity>();
  private readonly pending = new Map<
    string | number,
    {
      resolve(value: Wire): void;
      reject(cause: unknown): void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  private readonly io = new AbortController();
  private readonly decoder = new StringDecoder("utf8");
  private writes: Promise<void> = Promise.resolve();
  private notifications: Promise<void> = Promise.resolve();
  private nextId = 1;
  private line = "";
  private lineBytes = 0;
  private stderr = "";
  private failure: unknown;
  private closing = false;
  private cleanup: Promise<void> | undefined;
  interrupt: (() => Promise<void>) | undefined;
  onNotification: (message: Wire) => Promise<void> = async () => {};
  onRequest: (id: string | number, message: Wire) => Promise<void> = async (id) => {
    await this.reply(id, undefined, { code: -32601, message: "Unsupported server request" });
  };
  onFailure: (cause: unknown) => void = () => {};

  constructor(
    executable: string,
    environment: Readonly<NodeJS.ProcessEnv>,
    bootstrap: string,
    projects: Projects,
  ) {
    const table = Object.entries(projects)
      .map(([path]) => `${JSON.stringify(path)}={trust_level="untrusted"}`)
      .join(",");

    this.child = spawn(
      executable,
      ["app-server", "--listen", "stdio://", "--strict-config", "-c", `projects={${table}}`],
      {
        cwd: bootstrap,
        env: Object.fromEntries(
          Object.entries(environment).filter(
            ([key]) => !(process.platform === "win32" ? key.toUpperCase() : key).startsWith("GIT_"),
          ),
        ),
        stdio: ["pipe", "pipe", "pipe"],
        detached: process.platform !== "win32",
      },
    );

    this.identity =
      process.platform === "win32"
        ? Promise.resolve(undefined)
        : processTable().then((table) => table.find((entry) => entry.pid === this.child.pid));

    void this.identity.catch(() => undefined);
    this.child.stderr.on("data", (data: Buffer) => {
      this.stderr = (this.stderr + data.toString()).slice(-8192);
    });

    this.child.stdout.on("data", (data: Buffer) => this.receive(data));
    this.child.stdout.once("end", () => {
      void this.notifications.then(() => {
        if (!this.closing)
          this.fail(new Error("Codex ended its native output before completing the request."));
      });
    });

    this.child.once("error", (cause) => this.fail(cause));
    this.child.once("close", () => {
      if (!this.closing)
        this.fail(
          new Error(
            /unknown|unrecognized|unexpected|invalid.*argument/i.test(this.stderr)
              ? incompatible
              : "Codex app-server ended before completing its request. Check the native CLI and retry.",
          ),
        );
    });

    this.child.stdin.on("error", (cause) => {
      if (!this.closing) this.fail(cause);
    });
  }

  private fail(cause: unknown) {
    if (this.failure !== undefined || this.closing) return;
    this.failure = cause;
    this.io.abort(cause);

    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(cause);
    }

    this.pending.clear();
    this.onFailure(cause);
  }

  private receive(data: Buffer) {
    if (this.closing || this.failure !== undefined) return;
    let offset = 0;

    while (offset < data.length) {
      const newline = data.indexOf(10, offset);
      const end = newline === -1 ? data.length : newline;
      this.lineBytes += end - offset;

      if (this.lineBytes > lineLimit) {
        this.fail(new Error("Codex exceeded Chef's native message size limit."));

        return;
      }

      this.line += this.decoder.write(data.subarray(offset, newline === -1 ? end : end + 1));

      if (newline === -1) return;
      const decoded = decodeEnvelope(this.line);
      this.line = "";
      this.lineBytes = 0;

      if (Option.isNone(decoded)) {
        this.fail(new Error("Codex sent an invalid native protocol message."));

        return;
      }

      this.dispatch(decoded.value);
      offset = end + 1;
    }
  }

  private dispatch(message: Wire) {
    if (message.method !== undefined) {
      if (message.id !== undefined)
        void this.onRequest(message.id, message).catch((cause) => this.fail(cause));
      else
        this.notifications = this.notifications
          .then(() => this.onNotification(message))
          .catch((cause) => this.fail(cause));

      return;
    }

    if (message.id === undefined) {
      this.fail(new Error("Codex sent an invalid native protocol envelope."));

      return;
    }

    const pending = this.pending.get(message.id);

    if (!pending) return;
    this.pending.delete(message.id);
    clearTimeout(pending.timer);

    if (message.error)
      pending.reject(
        new Error(
          message.error.code === -32601 ||
            message.error.code === -32600 ||
            message.error.code === -32602
            ? incompatible
            : "Codex rejected a native request. Check native configuration and retry.",
        ),
      );
    else if (Object.hasOwn(message, "result")) pending.resolve(message);
    else pending.reject(new Error("Codex omitted the native request result."));
  }

  private write(message: Outbound): Promise<void> {
    const operation = this.writes.then(async () => {
      if (this.failure !== undefined) throw this.failure;
      if (!this.child.stdin.write(`${JSON.stringify(message)}\n`))
        await once(this.child.stdin, "drain", { signal: this.io.signal });
    });

    this.writes = operation.catch(() => undefined);

    return operation;
  }

  request(method: string, params: NativeObject): Promise<Wire> {
    if (this.failure !== undefined) return Promise.reject(this.failure);
    const id = this.nextId++;
    const promise = new Promise<Wire>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("Codex did not finish its native request. Check the CLI and retry."));
      }, 10000);

      this.pending.set(id, { resolve, reject, timer });
    });

    void this.write({ id, method, params }).catch((cause) => this.fail(cause));

    return promise;
  }

  notify(method: string, params: NativeObject): Promise<void> {
    return this.write({ method, params });
  }
  reply(
    id: string | number,
    result?: NativeObject,
    error?: { code: number; message: string },
  ): Promise<void> {
    return this.write(error ? { id, error } : { id, result });
  }

  close(): Promise<void> {
    this.cleanup ??= runPromise(
      attempt(async () => {
        const interrupt = this.interrupt;
        this.interrupt = undefined;

        if (interrupt)
          await runPromise(
            Effect.raceFirst(attempt(interrupt).pipe(Effect.ignore), Effect.sleep("2 seconds")),
          );

        this.closing = true;
        this.io.abort(new Error("Codex app-server is closing."));

        for (const pending of this.pending.values()) {
          clearTimeout(pending.timer);
          pending.reject(new Error("Codex app-server is closing."));
        }

        this.pending.clear();

        if (this.child.pid !== undefined)
          await terminateTree(
            { pid: this.child.pid, kill: () => this.child.kill("SIGKILL") },
            await this.identity,
            this.ownedProcesses,
          );
      }),
    ).catch((cause: unknown) => {
      this.cleanup = undefined;

      throw cause;
    });

    return this.cleanup;
  }
}

function withClient<T>(
  executable: string,
  environment: Readonly<NodeJS.ProcessEnv>,
  directories: readonly string[],
  signal: AbortSignal,
  use: (client: CodexClient, projects: Projects) => Promise<T>,
): Promise<T> {
  const temporaryDirectory =
    process.platform === "win32"
      ? environment.TEMP || environment.TMP || tmpdir()
      : environment.TMPDIR || environment.TMP || environment.TEMP || tmpdir();

  return runPromise(
    Effect.acquireUseRelease(
      attempt(async () => realpath(await mkdtemp(join(temporaryDirectory, "chef-codex-")))),
      (bootstrap) =>
        attempt(async () => {
          const projects = await guards(bootstrap, directories, signal, environment);
          signal.throwIfAborted();
          const client = new CodexClient(executable, environment, bootstrap, projects);
          const abort = () => {
            void client.close().catch(() => undefined);
          };

          signal.addEventListener("abort", abort, { once: true });

          return runPromise(
            attempt(async () => {
              required(
                decodeObject(
                  (
                    await client.request("initialize", {
                      clientInfo: { name: "chef", title: "Chef", version: "0.0.0" },
                      capabilities: { experimentalApi: true },
                    })
                  ).result,
                ),
              );

              await client.notify("initialized", {});
              const layers = required(
                decodeLayers((await client.request("config/read", { includeLayers: true })).result),
              ).layers;

              if (layers === null) throw new Error(incompatible);
              for (const layer of layers) {
                if (
                  layer.disabledReason != null ||
                  (layer.name.type !== "legacyManagedConfigTomlFromFile" &&
                    layer.name.type !== "legacyManagedConfigTomlFromMdm")
                )
                  continue;

                const managed = required(decodeProjects(layer.config));

                if (
                  managed.projects &&
                  Object.entries(managed.projects).some(
                    ([path, setting]) =>
                      Object.hasOwn(projects, resolve(path)) && setting.trust_level === "trusted",
                  )
                )
                  throw new Error(
                    "Legacy managed Codex configuration overrides Chef's repository isolation. Correct the relevant project trust setting and retry.",
                  );
              }

              signal.throwIfAborted();

              return use(client, projects);
            }).pipe(
              Effect.ensuring(
                attempt(async () => {
                  signal.removeEventListener("abort", abort);
                  await client.close();
                }).pipe(Effect.orDie),
              ),
            ),
          );
        }),
      (bootstrap) => attempt(() => rmdir(bootstrap)).pipe(Effect.orDie),
    ),
  );
}

/** The official effective-provider response is token-free; the default keeps supported modes. */
export function probeCodex(
  executable: string,
  environment: Readonly<NodeJS.ProcessEnv>,
): Promise<Pick<AgentAccountStatus, "authentication" | "authKind" | "identity" | "message">> {
  return withClient(executable, environment, [], AbortSignal.timeout(10000), async (client) => {
    const response = required(
      decodeAccount((await client.request("account/read", { refreshToken: false })).result),
    );

    const account = response.account;
    const authentication = account !== null || !response.requiresOpenaiAuth ? "ready" : "required";
    const authKind =
      authentication === "required"
        ? "unknown"
        : account?.type === "apiKey"
          ? "api-key"
          : account?.type === "chatgpt" && paidPlans.has(account.planType)
            ? "subscription"
            : "other";

    let message: AgentAccountStatus["message"] = "Billing unverified.";

    if (authentication === "required")
      message =
        "Native authentication is required. Use the login command or check native settings, then refresh accounts.";
    else if (authKind === "api-key") message = "API key authentication; API billing applies.";
    else if (authKind === "subscription") message = null;

    return {
      authentication,
      authKind,
      identity: account?.type === "chatgpt" ? account.email : null,
      message,
    };
  });
}

/** Chef owns lifetime/history/decisions; the installed official app-server owns native execution. */
export function runCodex(request: AgentRequest): Promise<AgentResult> {
  request.signal.throwIfAborted();

  return withClient(
    request.executable,
    request.environment,
    [request.cwd, ...request.directories, ...request.untrustedDirectories],
    request.signal,
    async (client, projects) => {
      const account = required(
        decodeAccount((await client.request("account/read", { refreshToken: false })).result),
      );

      if (account.account === null && account.requiresOpenaiAuth)
        throw new Error(
          "Codex native authentication is required. Sign in with the native CLI, then retry this Thread.",
        );

      const config: NativeObject = {
        "features.multi_agent": false,
        "agents.enabled": false,
        projects,
      };

      if (request.schema) {
        config["features.shell_tool"] = false;
        config.web_search = "disabled";
      }

      const params = {
        cwd: request.cwd,
        approvalPolicy: "on-request",
        approvalsReviewer: "user",
        sandbox: "read-only",
        config,
      };

      const thread = required(
        decodeThread(
          (
            await client.request(
              request.resume ? "thread/resume" : "thread/start",
              request.resume
                ? { ...params, threadId: request.resume, excludeTurns: true }
                : { ...params, ephemeral: request.schema !== undefined },
            )
          ).result,
        ),
      ).thread;

      await request.onSession?.(thread.id);
      await request.onUsage?.(null, thread.id);
      let turnId: string | undefined;
      let finalText: string | undefined;
      const texts = new Map<string, string>();
      const tools = new Map<string, ToolActivity>();
      const approvals = new Map<string | number, AbortController>();
      const terminal = Promise.withResolvers<NativeTurn>();
      const ended = Promise.withResolvers<void>();
      void terminal.promise.catch(() => undefined);
      client.onFailure = (cause) => {
        terminal.reject(cause);
        ended.resolve();
      };

      client.interrupt = async () => {
        for (const pending of approvals.values()) pending.abort(request.signal.reason);
        if (turnId) await client.request("turn/interrupt", { threadId: thread.id, turnId });
        await ended.promise;
      };

      const activity = async (
        id: string,
        name: string,
        status: ToolActivity["status"],
        operation: ToolOperation,
      ) => {
        if (!request.onToolActivity) return;
        const callId = bounded(id, 256);
        const toolName = bounded(name, 256);
        const previous = tools.get(callId);

        if (
          previous?.status === status &&
          previous.toolName === toolName &&
          previous.operation.command === operation.command &&
          previous.operation.path === operation.path &&
          previous.operation.pattern === operation.pattern
        )
          return;

        const report: ToolActivity = { callId, toolName, status, operation };
        tools.set(callId, report);
        await request.onToolActivity(report);
      };

      const current = (nativeThread: string, nativeTurn: string) =>
        nativeThread === thread.id && (turnId === undefined || turnId === nativeTurn);

      client.onNotification = async ({ method, params: value }) => {
        if (method === "serverRequest/resolved") {
          const message = required(decodeResolved(value));

          if (message.threadId !== thread.id) return;
          const pending = approvals.get(message.requestId);
          approvals.delete(message.requestId);
          pending?.abort(new Error("The native request was withdrawn."));
        } else if (method === "turn/started" || method === "turn/completed") {
          const message = required(decodeTurnEvent(value));

          if (!current(message.threadId, message.turn.id)) return;
          turnId ??= message.turn.id;

          if (method === "turn/completed") {
            for (const pending of approvals.values())
              pending.abort(new Error("The native turn ended."));

            approvals.clear();
            client.interrupt = undefined;
            ended.resolve();
            terminal.resolve(message.turn);
          }
        } else if (method === "item/agentMessage/delta") {
          const message = required(decodeDelta(value));

          if (!current(message.threadId, message.turnId)) return;
          const text = (texts.get(message.itemId) ?? "") + message.delta;

          if (text.length > lineLimit)
            throw new Error("Codex exceeded Chef's native assistant message limit.");

          texts.set(message.itemId, text);
          await request.onText?.(message.delta);
        } else if (method === "item/started" || method === "item/completed") {
          const message = required(decodeItem(value));

          if (!current(message.threadId, message.turnId)) return;
          const item = message.item;

          if (
            item.type === "collabAgentToolCall" ||
            item.type === "collabToolCall" ||
            item.type === "subAgentActivity"
          )
            throw new Error(
              "Codex attempted an unsupervised child despite Chef's native restrictions.",
            );

          if (item.type === "agentMessage" && method === "item/completed") {
            if (item.text === undefined) throw new Error(incompatible);
            const streamed = texts.get(item.id) ?? "";

            if (!item.text.startsWith(streamed))
              throw new Error("Codex's final assistant message did not match its stream.");

            if (item.text.length > streamed.length)
              await request.onText?.(item.text.slice(streamed.length));

            texts.set(item.id, item.text);
            finalText = item.text;
          } else if (
            item.type === "commandExecution" ||
            item.type === "fileChange" ||
            item.type === "mcpToolCall" ||
            item.type === "webSearch"
          ) {
            if (
              method === "item/completed" &&
              item.type !== "webSearch" &&
              item.status !== "completed" &&
              item.status !== "failed" &&
              item.status !== "declined"
            )
              throw new Error(incompatible);

            if (request.onToolActivity) {
              const operation: ToolOperation =
                item.type === "commandExecution" && item.command !== undefined
                  ? { command: bounded(item.command, 1024) }
                  : item.type === "fileChange" && item.changes?.[0]
                    ? { path: bounded(item.changes[0].path, 1024) }
                    : item.type === "webSearch" && item.query !== undefined
                      ? { pattern: bounded(item.query, 512) }
                      : {};

              const status =
                method === "item/started"
                  ? "running"
                  : item.status === "failed" || item.status === "declined"
                    ? "failed"
                    : "completed";

              await activity(item.id, item.type, status, operation);
            }
          }
        }
      };

      client.onRequest = async (id, { method, params: value }) => {
        if (method === "item/permissions/requestApproval") {
          await client.reply(id, { permissions: {}, scope: "turn" });

          return;
        }

        if (method === "mcpServer/elicitation/request") {
          await client.reply(id, { action: "decline", content: null });

          return;
        }

        if (
          method !== "item/commandExecution/requestApproval" &&
          method !== "item/fileChange/requestApproval" &&
          method !== "item/tool/requestUserInput"
        ) {
          await client.reply(id, undefined, {
            code: -32601,
            message: "Chef does not support this native server request.",
          });

          return;
        }

        const questionParams =
          method === "item/tool/requestUserInput" ? required(decodeQuestions(value)) : undefined;

        const approvalParams =
          method === "item/tool/requestUserInput" ? undefined : required(decodeApproval(value));

        const params = questionParams ?? approvalParams;

        if (!params) throw new Error(incompatible);

        if (!current(params.threadId, params.turnId)) {
          await client.reply(id, undefined, {
            code: -32602,
            message: "This native request does not belong to Chef's current turn.",
          });

          return;
        }

        if (request.schema) {
          await client.reply(
            id,
            method === "item/tool/requestUserInput" ? { answers: {} } : { decision: "decline" },
          );

          return;
        }

        const controller = new AbortController();
        approvals.set(id, controller);
        const questions: AgentApprovalRequest["questions"] = questionParams?.questions.map(
          (question) => ({
            id: question.id,
            secret: question.isSecret,
            question: question.question,
            multiSelect: false,
            options: question.options ?? [],
          }),
        );

        if (
          questions &&
          new Set(questions.map((question) => question.id)).size !== questions.length
        )
          throw new Error("Codex supplied duplicate native question identities.");

        const input = approvalParams
          ? {
              command: approvalParams.command ? bounded(approvalParams.command, 1024) : undefined,
              cwd: approvalParams.cwd ? bounded(approvalParams.cwd, 1024) : undefined,
              reason: approvalParams.reason ? bounded(approvalParams.reason, 1024) : undefined,
              grantRoot: approvalParams.grantRoot
                ? bounded(approvalParams.grantRoot, 1024)
                : undefined,
              networkApprovalContext: approvalParams.networkApprovalContext
                ? {
                    host: bounded(approvalParams.networkApprovalContext.host, 256),
                    protocol: bounded(approvalParams.networkApprovalContext.protocol, 64),
                  }
                : undefined,
            }
          : { questions };

        let toolName = "commandExecution";

        if (questionParams) toolName = "requestUserInput";
        else if (method === "item/fileChange/requestApproval") toolName = "fileChange";

        const decision = await request.onApproval({
          toolName,
          callId: bounded(params.itemId, 256),
          input: JSON.stringify(input),
          signal: controller.signal,
          questions,
        });

        if (!approvals.has(id)) return;
        approvals.delete(id);

        if (method === "item/tool/requestUserInput") {
          const answers: Record<string, { answers: string[] }> = Object.create(null);

          if (decision.decision === "allow" && !decision.interrupt && questions)
            for (const question of questions) {
              const answer =
                decision.answers && Object.hasOwn(decision.answers, question.id)
                  ? decision.answers[question.id]
                  : undefined;

              if (!answer?.trim()) throw new Error("Each native question needs an answer.");
              answers[question.id] = { answers: [answer] };
            }

          await client.reply(id, { answers });
        } else
          await client.reply(id, {
            decision: decision.interrupt
              ? "cancel"
              : decision.decision === "allow"
                ? "accept"
                : "decline",
          });
      };

      const abort = () => {
        for (const pending of approvals.values()) pending.abort(request.signal.reason);
        terminal.reject(request.signal.reason);
      };

      request.signal.addEventListener("abort", abort, { once: true });

      return runPromise(
        attempt(async () => {
          const turnParams: NativeObject = {
            threadId: thread.id,
            input: [{ type: "text", text: request.prompt }],
            cwd: request.cwd,
            approvalPolicy: "on-request",
            approvalsReviewer: "user",
            sandboxPolicy: { type: "readOnly", networkAccess: false },
          };

          if (request.schema) turnParams.outputSchema = request.schema;
          const started = required(
            decodeTurn((await client.request("turn/start", turnParams)).result),
          ).turn;

          if (turnId !== undefined && turnId !== started.id)
            throw new Error("Codex returned a different native turn identity.");

          turnId = started.id;
          const result = await terminal.promise;
          request.signal.throwIfAborted();

          if (
            result.durationMs !== null &&
            result.durationMs !== undefined &&
            Number.isFinite(result.durationMs) &&
            result.durationMs >= 0
          )
            await request.onUsage?.(
              {
                complete: false,
                costUsd: null,
                durationMs: result.durationMs,
                apiDurationMs: null,
                models: [],
              },
              thread.id,
            );

          if (result.status !== "completed")
            throw new Error(
              result.status === "interrupted"
                ? "Codex interrupted this turn."
                : bounded(result.error?.message ?? "Codex failed this turn.", 2048),
            );

          if (!request.schema) return {};
          if (finalText === undefined)
            throw new Error("Codex did not return the structured Thread plan.");

          return { structuredOutput: required(decodeJson(finalText)) };
        }).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              request.signal.removeEventListener("abort", abort);

              for (const pending of approvals.values())
                pending.abort(new Error("The native run ended."));
            }),
          ),
        ),
      );
    },
  );
}
