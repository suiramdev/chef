import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";

import {
  createSdkMcpServer,
  tool,
  query,
  type Options,
  type Query,
  type SDKResultSuccess,
  type SDKUserMessage,
  type Settings,
} from "@anthropic-ai/claude-agent-sdk";
import {
  ApprovalQuestion,
  AgentModel,
  EffortLevel,
  type AgentAccountUsage,
  type ToolActivity,
  type ToolOperation,
} from "@chef/domain";
import { Effect, Option, Schema } from "effect";
import { z } from "zod";

import type { AgentApprovalAction, AgentImage, AgentRequest, AgentResult } from "./agents";
import { attempt, runPromise } from "./errors";
import { processTable, terminateTree, type ProcessIdentity } from "./processes";

const ActivityInput = Schema.Struct({
  command: Schema.optional(Schema.Unknown),
  file_path: Schema.optional(Schema.Unknown),
  path: Schema.optional(Schema.Unknown),
  pattern: Schema.optional(Schema.Unknown),
});

const decodeActivityInput = Schema.decodeUnknownOption(ActivityInput);
const decodeActivityText = Schema.decodeUnknownOption(Schema.String);
const decodeStreamActivityInput = Schema.decodeUnknownOption(Schema.parseJson(ActivityInput));
const isReplayedUserMessage = Schema.is(Schema.Struct({ isReplay: Schema.Literal(true) }));
const isDetachedToolResult = Schema.is(Schema.Struct({ detachedToolCall: Schema.Literal(true) }));
const decodeAgentModel = Schema.decodeUnknownOption(AgentModel);
const isEffortLevel = Schema.is(EffortLevel);

const ApprovalTarget = Schema.Struct({
  command: Schema.optional(Schema.String),
  file_path: Schema.optional(Schema.String),
  notebook_path: Schema.optional(Schema.String),
});

const decodeApprovalTarget = Schema.decodeUnknownOption(ApprovalTarget);
const decodePlan = Schema.decodeUnknownOption(Schema.Struct({ plan: Schema.String }));
const chefAskTools: ReadonlySet<string> = new Set(["Bash", "Edit", "Write", "NotebookEdit"]);

function approvalAction(
  toolName: string,
  target: typeof ApprovalTarget.Type,
): AgentApprovalAction | undefined {
  if (toolName === "Bash")
    return target.command === undefined ? undefined : { kind: "command", command: target.command };

  const path =
    toolName === "Edit" || toolName === "Write"
      ? target.file_path
      : toolName === "NotebookEdit"
        ? target.notebook_path
        : undefined;

  return path === undefined ? undefined : { kind: "file-edit", path };
}

export function runClaude(request: AgentRequest): Promise<AgentResult> {
  request.signal.throwIfAborted();

  const controller = new AbortController();
  const children: Array<{
    child: ChildProcessWithoutNullStreams;
    identity: Promise<ProcessIdentity | undefined>;
    ownedProcesses: Map<number, ProcessIdentity>;
  }> = [];

  let cleanup: Promise<void> | undefined;
  let stderr = "";
  let activeQuery: Query | undefined;
  const sessionInputOpen = Promise.withResolvers<void>();
  const stop = (): Promise<void> => {
    cleanup ??= runPromise(
      attempt(async () => {
        for (const { child, identity, ownedProcesses } of children) {
          if (child.pid !== undefined)
            await terminateTree(
              { pid: child.pid, kill: () => child.kill("SIGKILL") },
              await identity,
              ownedProcesses,
            );
        }
      }).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            sessionInputOpen.resolve();
            controller.abort(request.signal.reason);
            activeQuery?.close();
          }),
        ),
      ),
    ).catch((cause: unknown) => {
      cleanup = undefined;

      throw cause;
    });

    return cleanup;
  };

  const abort = () => {
    void stop().catch(() => undefined);
  };

  request.signal.addEventListener("abort", abort, { once: true });

  const streamed = new Set<string>();
  const streamedThinking = new Set<string>();
  let messageId: string | undefined;
  let sessionId: string | undefined;
  let result: SDKResultSuccess | undefined;
  let turnEnded = false;
  let textEmitted = false;
  let liveBackgroundTasks: ReadonlySet<string> = new Set();
  const callsSettledByTaskNotification = new Set<string>();
  const tools = new Map<string, ToolActivity>();
  const toolBlocks = new Map<number, { callId: string; json: string; oversized: boolean }>();
  const toolInputLimit = 65536;

  const operation = (
    toolName: string,
    input: Option.Option<typeof ActivityInput.Type>,
  ): ToolOperation => {
    if (Option.isNone(input)) return {};

    const text = (key: keyof typeof ActivityInput.Type, limit: number) => {
      const value = decodeActivityText(input.value[key]);

      if (Option.isNone(value)) return undefined;

      const field = value.value;
      let end = Math.min(field.length, limit);

      if (
        end < field.length &&
        field.charCodeAt(end - 1) >= 0xd800 &&
        field.charCodeAt(end - 1) <= 0xdbff &&
        field.charCodeAt(end) >= 0xdc00 &&
        field.charCodeAt(end) <= 0xdfff
      )
        end--;

      return field.slice(0, end);
    };

    if (toolName === "Bash") return { command: text("command", 1024) };
    if (toolName === "Read" || toolName === "Edit" || toolName === "Write")
      return { path: text("file_path", 1024) };

    if (toolName === "Grep" || toolName === "Glob")
      return { path: text("path", 1024), pattern: text("pattern", 512) };

    return {};
  };

  const updateTool = async (
    callId: string,
    toolName: string,
    status: ToolActivity["status"],
    projected?: ToolOperation,
  ) => {
    if (
      !request.onToolActivity ||
      !callId ||
      callId.length > 256 ||
      !toolName ||
      toolName.length > 256
    )
      return;

    const previous = tools.get(callId);

    if (previous && (previous.status === "completed" || previous.status === "failed")) return;
    if (previous && status === "pending") return;
    const activity: ToolActivity = {
      callId,
      toolName: previous?.toolName ?? toolName,
      status,
      operation: projected ?? previous?.operation ?? {},
    };

    if (
      previous &&
      previous.status === activity.status &&
      previous.toolName === activity.toolName &&
      previous.operation.command === activity.operation.command &&
      previous.operation.path === activity.operation.path &&
      previous.operation.pattern === activity.operation.pattern
    )
      return;

    tools.set(callId, activity);
    await request.onToolActivity(activity);
  };

  const finishInput = async (index: number) => {
    const block = toolBlocks.get(index);

    if (!block || block.oversized || !block.json) return;
    const input = decodeStreamActivityInput(block.json);

    if (Option.isNone(input)) return;
    const activity = tools.get(block.callId);

    if (activity)
      await updateTool(
        block.callId,
        activity.toolName,
        "running",
        operation(activity.toolName, input),
      );
  };

  const emitText = async (text: string) => {
    if (!request.onText || !text) return;
    if (turnEnded && textEmitted) await request.onText("\n\n");

    turnEnded = false;
    textEmitted = true;
    await request.onText(text);
  };

  return runPromise(
    attempt(async () => {
      const settings: Settings = {
        permissions: {
          ask: [
            ...chefAskTools,
            "mcp__*",
            ...(request.protectedDirectories ?? []).map((directory) => {
              const normalized = directory
                .replaceAll("\\", "/")
                .replace(/^([a-z]):/i, (_match, drive: string) => `/${drive.toLowerCase()}`);

              return `Read(/${normalized}/**)`;
            }),
          ],
        },
      };

      if (request.autoCompactWindow !== null)
        settings.autoCompactWindow = request.autoCompactWindow;

      if (request.fastMode) settings.fastMode = true;

      const options: Options = {
        pathToClaudeCodeExecutable: request.executable,
        model: request.model ?? undefined,
        effort: request.effort ?? undefined,
        env: { ...request.environment },
        cwd: request.cwd,
        additionalDirectories: request.directories,
        resume: request.resume ?? undefined,
        abortController: controller,
        permissionMode: request.planMode ? "plan" : "default",
        // SAFETY: load only user settings; workspace .claude settings can add hooks that run shell commands unapproved.
        settingSources: ["user"],
        disallowedTools: ["Task", "Agent"],
        settings,
        canUseTool: async (toolName, input, permission) => {
          if (!permission.agentID)
            await updateTool(
              permission.toolUseID,
              toolName,
              "running",
              operation(toolName, decodeActivityInput(input)),
            );

          const askRule = permission.matchedAskRule;
          // SAFETY: only Chef's own whole-tool ask rules may be remembered; user ask rules, prompts forbidding standing approval and blocked paths always ask.
          const rememberable =
            (!askRule ||
              (askRule.source === "flagSettings" &&
                askRule.ruleContent === undefined &&
                chefAskTools.has(askRule.toolName))) &&
            !permission.suppressAlwaysAllowRule &&
            !permission.blockedPath;

          const plan =
            toolName === "ExitPlanMode"
              ? Option.match(decodePlan(input), { onNone: () => "", onSome: ({ plan }) => plan })
              : undefined;

          const decision = await request.onApproval({
            toolName,
            input: JSON.stringify(input),
            callId: permission.toolUseID,
            signal: permission.signal,
            questions:
              toolName === "AskUserQuestion"
                ? Schema.decodeUnknownSync(Schema.Array(ApprovalQuestion))(input.questions)
                : undefined,
            plan,
            action: rememberable
              ? Option.getOrUndefined(
                  decodeApprovalTarget(input).pipe(
                    Option.flatMapNullable((target) => approvalAction(toolName, target)),
                  ),
                )
              : undefined,
          });

          return decision.decision === "allow"
            ? {
                behavior: "allow",
                updatedInput:
                  toolName === "AskUserQuestion" ? { ...input, answers: decision.answers } : input,
                updatedPermissions:
                  plan === undefined
                    ? undefined
                    : [{ type: "setMode", mode: "default", destination: "session" }],
              }
            : {
                behavior: "deny",
                message: decision.message ?? "The user denied this request.",
                interrupt: decision.interrupt,
              };
        },
        includePartialMessages: true,
        systemPrompt: request.systemPrompt ?? { type: "preset", preset: "claude_code" },
        spawnClaudeCodeProcess: ({ command, args, cwd, env }) => {
          const environment = Object.fromEntries(
            Object.entries(env).filter(
              ([key]) =>
                !(process.platform === "win32" ? key.toUpperCase() : key).startsWith("GIT_"),
            ),
          );

          if (request.delegate) environment.MCP_TOOL_TIMEOUT ??= String(6 * 60 * 60 * 1000);

          const child = spawn(command, [...args, ...request.launchArguments], {
            cwd,
            env: environment,
            stdio: ["pipe", "pipe", "pipe"],
            detached: process.platform !== "win32",
          });

          const identity =
            process.platform === "win32"
              ? Promise.resolve(undefined)
              : processTable().then((table) => table.find((entry) => entry.pid === child.pid));

          void identity.catch(() => undefined);
          children.push({ child, identity, ownedProcesses: new Map() });
          child.stderr.on("data", (data: Buffer) => {
            stderr = (stderr + data.toString()).slice(-8192);
          });

          if (request.signal.aborted) abort();
          return child;
        },
      };

      if (request.delegate) {
        const delegate = request.delegate;

        options.mcpServers = {
          chef: createSdkMcpServer({
            name: "chef",
            version: "1.0.0",
            tools: [
              tool(
                "delegate",
                delegate.description,
                { task: z.string(), tools: z.array(z.string()).optional() },
                async (input, extra) => {
                  const result = await delegate.run(
                    input.task,
                    input.tools,
                    Schema.is(Schema.Struct({ signal: Schema.instanceOf(AbortSignal) }))(extra)
                      ? extra.signal
                      : undefined,
                  );

                  return {
                    content: [{ type: "text", text: result.text }],
                    isError: result.isError,
                  };
                },
              ),
            ],
          }),
        };
      }

      if (request.tools) options.tools = [...request.tools];
      if (request.schema) {
        options.tools = request.tools ? [...request.tools] : [];
        options.outputFormat = { type: "json_schema", schema: request.schema };
      }

      await request.onUsage?.(null, request.resume);
      activeQuery = query({
        prompt: userMessage(request.prompt, request.images ?? [], sessionInputOpen.promise),
        options,
      });

      for await (const message of activeQuery) {
        request.signal.throwIfAborted();

        if (
          message.type === "system" &&
          message.subtype === "init" &&
          sessionId !== message.session_id
        ) {
          sessionId = message.session_id;
          await request.onSession?.(sessionId);
        }

        if (message.type === "system" && message.subtype === "background_tasks_changed")
          liveBackgroundTasks = new Set(
            message.tasks.filter((task) => !task.ambient).map((task) => task.task_id),
          );

        if (
          message.type === "system" &&
          message.subtype === "task_started" &&
          message.is_backgrounded &&
          message.tool_use_id
        )
          callsSettledByTaskNotification.add(message.tool_use_id);

        if (
          message.type === "system" &&
          message.subtype === "task_notification" &&
          message.tool_use_id &&
          callsSettledByTaskNotification.delete(message.tool_use_id)
        ) {
          const activity = tools.get(message.tool_use_id);

          if (activity)
            await updateTool(
              message.tool_use_id,
              activity.toolName,
              message.status === "completed" ? "completed" : "failed",
            );
        }

        if (
          message.type === "stream_event" &&
          (message.parent_tool_use_id === null || message.parent_tool_use_id === undefined)
        ) {
          if (message.event.type === "message_start") {
            messageId = message.event.message.id;
            toolBlocks.clear();
          }

          if (
            message.event.type === "content_block_start" &&
            message.event.content_block.type === "tool_use"
          ) {
            const block = message.event.content_block;
            toolBlocks.set(message.event.index, { callId: block.id, json: "", oversized: false });
            await updateTool(
              block.id,
              block.name,
              "pending",
              operation(block.name, decodeActivityInput(block.input)),
            );
          }

          if (
            message.event.type === "content_block_delta" &&
            message.event.delta.type === "input_json_delta"
          ) {
            const block = toolBlocks.get(message.event.index);

            if (block && !block.oversized) {
              const json = block.json + message.event.delta.partial_json;

              if (Buffer.byteLength(json, "utf8") > toolInputLimit) {
                block.json = "";
                block.oversized = true;
              } else {
                block.json = json;
                await finishInput(message.event.index);
              }
            }
          }

          if (message.event.type === "content_block_stop") {
            await finishInput(message.event.index);
            toolBlocks.delete(message.event.index);
          }

          if (
            message.event.type === "content_block_delta" &&
            message.event.delta.type === "text_delta"
          ) {
            if (messageId) streamed.add(messageId);
            await emitText(message.event.delta.text);
          }

          if (
            message.event.type === "content_block_delta" &&
            message.event.delta.type === "thinking_delta"
          ) {
            if (messageId) streamedThinking.add(messageId);
            await request.onThinking?.(message.event.delta.thinking);
          }
        } else if (
          message.type === "assistant" &&
          (message.parent_tool_use_id === null || message.parent_tool_use_id === undefined)
        ) {
          for (const block of message.message.content) {
            if (block.type === "thinking" && !streamedThinking.has(message.message.id))
              await request.onThinking?.(block.thinking);

            if (block.type === "text" && !streamed.has(message.message.id))
              await emitText(block.text);

            if (block.type === "tool_use")
              await updateTool(
                block.id,
                block.name,
                "running",
                operation(block.name, decodeActivityInput(block.input)),
              );
          }
        } else if (
          message.type === "tool_progress" &&
          (message.parent_tool_use_id === null || message.parent_tool_use_id === undefined)
        ) {
          await updateTool(message.tool_use_id, message.tool_name, "running");
        } else if (
          message.type === "user" &&
          (message.parent_tool_use_id === null || message.parent_tool_use_id === undefined) &&
          !isReplayedUserMessage(message) &&
          Array.isArray(message.message.content) &&
          !isDetachedToolResult(message.tool_use_result)
        ) {
          for (const block of message.message.content) {
            if (
              block.type !== "tool_result" ||
              callsSettledByTaskNotification.has(block.tool_use_id)
            )
              continue;

            const activity = tools.get(block.tool_use_id);

            if (activity)
              await updateTool(
                block.tool_use_id,
                activity.toolName,
                block.is_error ? "failed" : "completed",
              );
          }
        } else if (message.type === "result") {
          const amount = (value: number | undefined): number | null =>
            value !== undefined && Number.isFinite(value) && value >= 0 ? value : null;

          await request.onUsage?.(
            {
              complete: message.subtype === "success" && !message.is_error,
              costUsd: amount(message.total_cost_usd),
              durationMs: amount(message.duration_ms),
              apiDurationMs: amount(message.duration_api_ms),
              models: Object.entries(message.modelUsage ?? {}).map(([model, usage]) => ({
                model,
                costUsd: amount(usage.costUSD),
                inputTokens: amount(usage.inputTokens),
                outputTokens: amount(usage.outputTokens),
                cacheReadTokens: amount(usage.cacheReadInputTokens),
                cacheWriteTokens: amount(usage.cacheCreationInputTokens),
              })),
            },
            message.session_id || sessionId || request.resume,
          );

          if (message.subtype !== "success")
            throw new Error(
              message.errors.join("\n") || "Claude Code could not complete this turn.",
            );

          if (message.is_error)
            throw new Error(message.result || "Claude Code could not complete this turn.");

          result = message;
          turnEnded = true;

          if (liveBackgroundTasks.size > 0) continue;

          break;
        }
      }

      request.signal.throwIfAborted();

      if (!result)
        throw new Error(
          stderr.trim() ||
            "Claude Code ended without completing this turn. Check authentication and try again.",
        );

      return { structuredOutput: result.structured_output };
    }).pipe(
      Effect.ensuring(
        Effect.gen(function* () {
          request.signal.removeEventListener("abort", abort);
          yield* attempt(stop).pipe(Effect.orDie);
        }),
      ),
    ),
  );
}

const UsageWindow = Schema.Struct({
  utilization: Schema.NullOr(Schema.Number.pipe(Schema.between(0, 100))),
  resets_at: Schema.NullOr(Schema.String),
});

const NativeUsage = Schema.Struct({
  subscription_type: Schema.NullOr(Schema.String),
  rate_limits_available: Schema.Boolean,
  rate_limits: Schema.NullOr(
    Schema.Struct({
      five_hour: Schema.optional(Schema.NullOr(UsageWindow)),
      seven_day: Schema.optional(Schema.NullOr(UsageWindow)),
      seven_day_opus: Schema.optional(Schema.NullOr(UsageWindow)),
      seven_day_sonnet: Schema.optional(Schema.NullOr(UsageWindow)),
      seven_day_oauth_apps: Schema.optional(Schema.NullOr(UsageWindow)),
      model_scoped: Schema.optional(
        Schema.Array(
          Schema.Struct({
            ...UsageWindow.fields,
            display_name: Schema.String,
          }),
        ),
      ),
    }),
  ),
});

type SubscriptionUsage = Omit<AgentAccountUsage, "agentAccountId">;

export async function readClaudeUsage(
  executable: string,
  environment: NodeJS.ProcessEnv,
  cwd: string,
  signal: AbortSignal,
): Promise<SubscriptionUsage> {
  signal.throwIfAborted();
  const unavailable: SubscriptionUsage = {
    status: "unavailable",
    subscriptionType: null,
    windows: [],
    message: "Quota unavailable. Update Claude Code or refresh providers.",
  };

  return probeClaude(executable, environment, cwd, signal, unavailable, async (native) => {
    await native.initializationResult();

    const response = await native.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({
      skipBehaviors: true,
    });

    const decoded = Schema.decodeUnknownOption(NativeUsage)(response);

    if (Option.isNone(decoded)) return unavailable;
    const usage = decoded.value;

    if (!usage.rate_limits_available || !usage.rate_limits)
      return { ...unavailable, subscriptionType: usage.subscription_type };

    const windows: Array<AgentAccountUsage["windows"][number]> = [];
    const labels = [
      ["five_hour", "5-hour"],
      ["seven_day", "Weekly"],
      ["seven_day_opus", "Weekly Opus"],
      ["seven_day_sonnet", "Weekly Sonnet"],
      ["seven_day_oauth_apps", "Weekly OAuth apps"],
    ] as const;

    const addWindow = (id: string, label: string, window: typeof UsageWindow.Type) => {
      const resetsAt = window.resets_at;
      windows.push({
        id,
        label,
        utilization: window.utilization,
        resetsAt: resetsAt !== null && Number.isFinite(Date.parse(resetsAt)) ? resetsAt : null,
      });
    };

    for (const [id, label] of labels) {
      const window = usage.rate_limits[id];

      if (window) addWindow(id, label, window);
    }

    usage.rate_limits.model_scoped?.forEach((window, index) =>
      addWindow(`model_${index}`, `Weekly ${window.display_name}`, window),
    );

    if (!windows.some((window) => window.utilization !== null))
      return { ...unavailable, subscriptionType: usage.subscription_type };

    return {
      status: "available",
      subscriptionType: usage.subscription_type,
      windows,
      message: null,
    };
  });
}

export async function readClaudeModels(
  executable: string,
  environment: NodeJS.ProcessEnv,
  cwd: string,
  signal: AbortSignal,
): Promise<{ models: AgentModel[]; defaultModel: string | null } | null> {
  signal.throwIfAborted();

  return probeClaude(executable, environment, cwd, signal, null, async (native) => {
    const reported = await native.supportedModels();
    const models: AgentModel[] = [];

    for (const model of reported) {
      if (model.value === "default") continue;

      const decoded = decodeAgentModel({
        id: model.value,
        name: model.displayName,
        description: model.description,
        fastMode: model.supportsFastMode ?? false,
        reasoning: Boolean(model.supportsEffort || model.supportsAdaptiveThinking),
        effortLevels: (model.supportedEffortLevels ?? []).filter(isEffortLevel),
      });

      if (Option.isSome(decoded) && !models.some((item) => item.id === decoded.value.id))
        models.push(decoded.value);
    }

    const harnessDefault = reported.find((model) => model.value === "default")?.resolvedModel;
    const defaultModel = harnessDefault
      ? reported.find(
          (model) =>
            model.value !== "default" &&
            (model.resolvedModel ?? model.value) === harnessDefault &&
            models.some((item) => item.id === model.value),
        )?.value
      : undefined;

    return { models, defaultModel: defaultModel ?? null };
  });
}

async function* userMessage(
  text: string,
  images: ReadonlyArray<AgentImage>,
  keepOpenUntil: Promise<void>,
): AsyncGenerator<SDKUserMessage> {
  yield {
    type: "user",
    parent_tool_use_id: null,
    message: {
      role: "user",
      content: [
        ...images.map((image) => ({
          type: "image" as const,
          source: { type: "base64" as const, media_type: image.mediaType, data: image.base64 },
        })),
        { type: "text", text },
      ],
    },
  };

  await keepOpenUntil;
}

function probeClaude<T>(
  executable: string,
  environment: NodeJS.ProcessEnv,
  cwd: string,
  signal: AbortSignal,
  fallback: T,
  read: (native: Query) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort(signal.reason);
  signal.addEventListener("abort", abort, { once: true });
  let releaseInput!: () => void;
  const held = new Promise<void>((resolve) => {
    releaseInput = resolve;
  });

  const noPrompt: AsyncIterable<SDKUserMessage> = {
    [Symbol.asyncIterator]: () => ({
      next: async () => {
        await held;

        return { done: true, value: undefined };
      },
    }),
  };

  const children: Array<{
    child: ChildProcessWithoutNullStreams;
    identity: Promise<ProcessIdentity | undefined>;
    exited: Promise<void>;
    owned: Map<number, ProcessIdentity>;
  }> = [];

  let activeQuery: Query | undefined;
  let rejectInterrupted!: () => void;
  const interrupted = new Promise<never>((_, reject) => {
    rejectInterrupted = () => reject(new Error("Claude Code probe interrupted."));
    controller.signal.addEventListener("abort", rejectInterrupted, { once: true });
  });

  const timer = setTimeout(() => controller.abort(), 10_000);

  return runPromise(
    attempt(async (): Promise<T> => {
      activeQuery = query({
        prompt: noPrompt,
        options: {
          pathToClaudeCodeExecutable: executable,
          env: environment,
          cwd,
          abortController: controller,
          persistSession: false,
          settingSources: [],
          settings: { disableAllHooks: true },
          strictMcpConfig: true,
          mcpServers: {},
          tools: [],
          spawnClaudeCodeProcess: ({ command, args, cwd: childCwd, env }) => {
            const child = spawn(command, args, {
              cwd: childCwd,
              env,
              stdio: ["pipe", "pipe", "pipe"],
              detached: process.platform !== "win32",
            });

            const identity =
              process.platform === "win32"
                ? Promise.resolve(undefined)
                : processTable().then((table) => table.find((entry) => entry.pid === child.pid));

            void identity.catch(() => undefined);
            const exited = new Promise<void>((resolve) => child.once("close", () => resolve()));
            children.push({ child, identity, exited, owned: new Map() });

            return child;
          },
        },
      });

      return Promise.race([read(activeQuery), interrupted]);
    }).pipe(
      Effect.catchAll(() => Effect.succeed(fallback)),
      Effect.ensuring(
        Effect.gen(function* () {
          clearTimeout(timer);
          signal.removeEventListener("abort", abort);
          controller.signal.removeEventListener("abort", rejectInterrupted);
          releaseInput();
          yield* attempt(async () => {
            for (const { child, identity, owned } of children) {
              if (child.pid !== undefined)
                await terminateTree(
                  { pid: child.pid, kill: () => child.kill("SIGKILL") },
                  await identity,
                  owned,
                );
            }
          }).pipe(
            Effect.ensuring(
              attempt(async () => {
                controller.abort();
                activeQuery?.close();

                if (activeQuery) await activeQuery.return();
                await Promise.all(children.map((child) => child.exited));
              }).pipe(Effect.orDie),
            ),
            Effect.orDie,
          );
        }),
      ),
    ),
  );
}
