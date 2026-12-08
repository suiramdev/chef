import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { delimiter } from "node:path";
import { isDeepStrictEqual } from "node:util";

import {
  query,
  type Options,
  type Query,
  type SDKMessage,
  type SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";
import {
  calculateCost,
  createAssistantMessageEventStream,
  ToolCallArgumentsStream,
  type Api,
  type AssistantMessage,
  type AssistantMessageEventStream,
  type Model,
  type SimpleStreamOptions,
  type TextContent,
  type ThinkingContent,
  type ToolCall,
  type TranscriptContext,
} from "@earendil-works/pi-ai";
import { z } from "zod";

import { claudeExecutable, searchPath } from "./claude";
import { piToolServer, serverName, type ToolHandler, type ToolResult } from "./mcp";
import {
  anthropicRequest,
  ClaudeContent,
  type AnthropicBlock,
  type AnthropicMessage,
  type AnthropicRequest,
} from "./request";
import { transcript, transcriptStore } from "./transcript";

interface Session {
  cwd: string | undefined;
  run: Run | undefined;
}

interface Usage {
  readonly input_tokens?: number | null;
  readonly output_tokens?: number | null;
  readonly cache_read_input_tokens?: number | null;
  readonly cache_creation_input_tokens?: number | null;
}

type Open =
  | { readonly kind: "text"; readonly index: number; readonly block: TextContent }
  | { readonly kind: "thinking"; readonly index: number; readonly block: ThinkingContent }
  | {
      readonly kind: "tool";
      readonly index: number;
      readonly block: ToolCall;
      readonly args: ToolCallArgumentsStream;
    };

type StreamEvent = Extract<SDKMessage, { type: "stream_event" }>["event"];

const toolNaming = `Your tools are MCP functions named mcp__${serverName}__<name>: mcp__${serverName}__<name> is the <name> tool described above.`;

const registry: unique symbol = Symbol.for("chef.claude-bridge.sessions");

// SAFETY: Pi loads a fresh copy of this module for every session, and the copy that registered last serves every session's requests, so turn state lives on globalThis under one registry, keyed by Pi's session id, that every copy shares.
const shared = globalThis as typeof globalThis & { [registry]?: Map<string, Session> };

const sessions = (): Map<string, Session> => (shared[registry] ??= new Map());

function session(id: string): Session {
  const all = sessions();
  const found = all.get(id);

  if (found) return found;

  const created: Session = { cwd: undefined, run: undefined };

  all.set(id, created);

  return created;
}

export function openSession(id: string, cwd: string): void {
  session(id).cwd = cwd;
}

export function closeSession(id: string): void {
  sessions().get(id)?.run?.fail("The conversation closed.", "aborted");
  sessions().delete(id);
}

class Turn {
  readonly output: AssistantMessage;
  private started = false;
  private responded = false;

  constructor(
    private readonly stream: AssistantMessageEventStream,
    readonly model: Model<Api>,
    readonly options: SimpleStreamOptions | undefined,
  ) {
    this.output = {
      role: "assistant",
      content: [],
      api: model.api,
      provider: model.provider,
      model: model.id,
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: "pending",
      timestamp: Date.now(),
    };
  }

  async observe(event: StreamEvent): Promise<void> {
    if (!this.responded) {
      this.responded = true;
      await this.options?.onResponse?.({ status: 200, headers: {} }, this.model);
    }

    await this.options?.onProviderStreamEvent?.(event, this.model);
  }

  begin(): void {
    if (this.started) return;
    this.started = true;
    this.stream.push({ type: "start", partial: this.output });
  }

  usage(usage: Usage): void {
    const { output } = this;

    output.usage.input = usage.input_tokens ?? output.usage.input;
    output.usage.output = usage.output_tokens ?? output.usage.output;
    output.usage.cacheRead = usage.cache_read_input_tokens ?? output.usage.cacheRead;
    output.usage.cacheWrite = usage.cache_creation_input_tokens ?? output.usage.cacheWrite;
    output.usage.totalTokens =
      output.usage.input + output.usage.output + output.usage.cacheRead + output.usage.cacheWrite;

    calculateCost(this.model, output.usage);
  }

  text(block: TextContent): Open {
    this.begin();
    const index = this.output.content.push(block) - 1;

    this.stream.push({ type: "text_start", contentIndex: index, partial: this.output });

    return { kind: "text", index, block };
  }

  thinking(block: ThinkingContent): Open {
    this.begin();
    const index = this.output.content.push(block) - 1;

    this.stream.push({ type: "thinking_start", contentIndex: index, partial: this.output });

    return { kind: "thinking", index, block };
  }

  tool(id: string, name: string): Open {
    this.begin();
    const block: ToolCall = { type: "toolCall", id, name, arguments: {} };
    const index = this.output.content.push(block) - 1;

    this.stream.push({ type: "toolcall_start", contentIndex: index, partial: this.output });

    return { kind: "tool", index, block, args: new ToolCallArgumentsStream() };
  }

  delta(open: Open, delta: string): void {
    const { output } = this;

    switch (open.kind) {
      case "text":
        open.block.text += delta;
        this.stream.push({ type: "text_delta", contentIndex: open.index, delta, partial: output });

        return;
      case "thinking":
        open.block.thinking += delta;
        this.stream.push({
          type: "thinking_delta",
          contentIndex: open.index,
          delta,
          partial: output,
        });

        return;
      case "tool":
        open.block.arguments = open.args.append(delta);
        this.stream.push({
          type: "toolcall_delta",
          contentIndex: open.index,
          delta,
          partial: output,
        });
    }
  }

  close(open: Open): void {
    const { output } = this;

    switch (open.kind) {
      case "text":
        this.stream.push({
          type: "text_end",
          contentIndex: open.index,
          content: open.block.text,
          partial: output,
        });

        return;
      case "thinking":
        this.stream.push({
          type: "thinking_end",
          contentIndex: open.index,
          content: open.block.thinking,
          partial: output,
        });

        return;
      case "tool":
        Object.assign(open.block, open.args.finish());
        this.stream.push({
          type: "toolcall_end",
          contentIndex: open.index,
          toolCall: open.block,
          partial: output,
        });
    }
  }

  done(reason: "stop" | "length" | "toolUse"): void {
    this.begin();
    this.output.stopReason = reason;
    this.stream.push({ type: "done", reason, message: this.output });
    this.stream.end();
  }

  error(reason: "error" | "aborted", message: string): void {
    this.output.stopReason = reason;
    this.output.errorMessage = message;
    this.stream.push({ type: "error", reason, error: this.output });
    this.stream.end();
  }
}

const stopReason = (reason: string | null | undefined): "stop" | "length" | "toolUse" =>
  reason === "tool_use" ? "toolUse" : reason === "max_tokens" ? "length" : "stop";

const failed = (text: string): ToolResult => ({ content: [{ type: "text", text }], isError: true });

const ImageSource = z.object({
  type: z.literal("base64"),
  media_type: z.string(),
  data: z.string(),
});

const ResultBlock = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: z.string() }),
  z.object({ type: z.literal("image"), source: ImageSource }),
]);

const ToolResultBlock = z.object({
  type: z.literal("tool_result"),
  tool_use_id: z.string(),
  content: z.union([z.string(), z.array(z.looseObject({ type: z.string() }))]).default(""),
  is_error: z.boolean().optional(),
});

function mcpResult(block: z.infer<typeof ToolResultBlock>): ToolResult {
  const blocks: ToolResult["content"] = Array.isArray(block.content)
    ? block.content.flatMap((part): ToolResult["content"] => {
        const parsed = ResultBlock.safeParse(part);

        if (!parsed.success) return [];

        return parsed.data.type === "text"
          ? [{ type: "text" as const, text: parsed.data.text }]
          : [
              {
                type: "image" as const,
                data: parsed.data.source.data,
                mimeType: parsed.data.source.media_type,
              },
            ];
      })
    : [{ type: "text" as const, text: block.content }];

  return {
    content: blocks.length > 0 ? blocks : [{ type: "text", text: "" }],
    isError: block.is_error ?? false,
  };
}

function toolResults(message: AnthropicMessage | undefined) {
  const blocks: ReadonlyArray<AnthropicBlock> = Array.isArray(message?.content)
    ? message.content
    : [];

  return blocks.flatMap((block) => {
    const result = ToolResultBlock.safeParse(block);

    return result.success ? [result.data] : [];
  });
}

const steering = (message: AnthropicMessage): ReadonlyArray<AnthropicBlock> =>
  Array.isArray(message.content)
    ? message.content.filter((block) => block.type !== "tool_result")
    : [{ type: "text", text: message.content }];

class PromptStream implements AsyncIterable<SDKUserMessage> {
  private readonly queued: SDKUserMessage[] = [];
  private wake: (() => void) | undefined;
  private ended = false;

  push(content: ReadonlyArray<AnthropicBlock>): void {
    this.queued.push({
      type: "user",
      parent_tool_use_id: null,
      message: { role: "user", content: ClaudeContent.parse(content) },
    });

    this.wake?.();
  }

  end(): void {
    this.ended = true;
    this.wake?.();
  }

  async *[Symbol.asyncIterator](): AsyncIterator<SDKUserMessage> {
    for (;;) {
      const next = this.queued.shift();

      if (next) {
        yield next;

        continue;
      }

      if (this.ended) return;

      await new Promise<void>((resolve) => {
        this.wake = resolve;
      });

      this.wake = undefined;
    }
  }
}

class Run {
  readonly query: Query;
  readonly prompt = new PromptStream();
  readonly piName: (name: string) => string;
  readonly issued = new Set<string>();
  private readonly waiting = new Map<string, (result: ToolResult) => void>();
  private readonly delivered = new Map<string, ToolResult>();
  private readonly calls: string[] = [];
  private readonly streamed = new Set<string>();
  private open = new Map<number, Open>();
  private stopReason: "stop" | "length" | "toolUse" = "stop";
  private stderr = "";
  turn: Turn | undefined;
  closed = false;
  idle = false;

  constructor(
    private readonly session: Session,
    readonly model: string,
    public request: AnthropicRequest,
    readonly claudeSession: string,
    private readonly cwd: string,
    start: (
      prompt: PromptStream,
      handle: ToolHandler,
      stderr: (data: string) => void,
    ) => { readonly query: Query; readonly piName: (name: string) => string },
  ) {
    const started = start(
      this.prompt,
      (id) => this.handle(id),
      (data) => {
        this.stderr = (this.stderr + data).slice(-2000);
      },
    );

    this.query = started.query;
    this.piName = started.piName;
  }

  private handle(id: string | undefined): Promise<ToolResult> {
    const toolUseId = id ?? this.calls[0];

    if (toolUseId === undefined)
      return Promise.resolve(failed("Chef couldn't match this tool call to a request."));

    const position = this.calls.indexOf(toolUseId);

    if (position >= 0) this.calls.splice(position, 1);

    const ready = this.delivered.get(toolUseId);

    if (ready) {
      this.delivered.delete(toolUseId);

      return Promise.resolve(ready);
    }

    if (this.closed) return Promise.resolve(failed("The turn ended before this tool ran."));

    return new Promise((resolve) => this.waiting.set(toolUseId, resolve));
  }

  deliver(id: string, result: ToolResult): void {
    this.issued.delete(id);

    const waiting = this.waiting.get(id);

    if (!waiting) {
      this.delivered.set(id, result);

      return;
    }

    this.waiting.delete(id);
    waiting(result);
  }

  async consume(): Promise<void> {
    try {
      for await (const message of this.query) await this.receive(message);

      if (!this.closed)
        this.fail(this.explain("Claude Code stopped before it finished answering."));
    } catch (cause) {
      if (!this.closed)
        this.fail(this.explain(cause instanceof Error ? cause.message : String(cause)));
    }
  }

  private explain(message: string): string {
    const detail = this.stderr.trim().split("\n").slice(-5).join("\n");

    return detail ? `${message}\n\n${detail}` : message;
  }

  private async receive(message: SDKMessage): Promise<void> {
    switch (message.type) {
      case "stream_event":
        await this.turn?.observe(message.event);
        this.event(message.event);

        return;
      case "assistant":
        if (message.error === undefined && message.parent_tool_use_id === null)
          this.fallback(message.message);

        return;
      case "result":
        if (message.subtype === "success" && !message.is_error) this.finish();
        else
          this.fail(
            (message.subtype === "success" ? message.result : message.errors.join("\n")) ||
              `Claude Code stopped: ${message.subtype}.`,
          );

        return;
      default:
        return;
    }
  }

  private event(event: StreamEvent): void {
    const turn = this.turn;

    if (!turn) return;

    switch (event.type) {
      case "message_start":
        this.streamed.add(event.message.id);
        this.open = new Map();
        turn.usage(event.message.usage);

        return;
      case "content_block_start": {
        const block = event.content_block;
        const open =
          block.type === "text"
            ? turn.text({ type: "text", text: "" })
            : block.type === "thinking"
              ? turn.thinking({ type: "thinking", thinking: "", thinkingSignature: "" })
              : block.type === "redacted_thinking"
                ? turn.thinking({
                    type: "thinking",
                    thinking: "",
                    thinkingSignature: block.data,
                    redacted: true,
                  })
                : block.type === "tool_use"
                  ? this.call(turn, block.id, block.name)
                  : undefined;

        if (open) this.open.set(event.index, open);

        return;
      }
      case "content_block_delta": {
        const open = this.open.get(event.index);
        const delta = event.delta;

        if (!open) return;

        if (delta.type === "text_delta") turn.delta(open, delta.text);
        else if (delta.type === "thinking_delta") turn.delta(open, delta.thinking);
        else if (delta.type === "input_json_delta") turn.delta(open, delta.partial_json);
        else if (delta.type === "signature_delta" && open.kind === "thinking")
          open.block.thinkingSignature = (open.block.thinkingSignature ?? "") + delta.signature;

        return;
      }
      case "content_block_stop": {
        const open = this.open.get(event.index);

        if (open) turn.close(open);

        this.open.delete(event.index);

        return;
      }
      case "message_delta":
        this.stopReason = stopReason(event.delta.stop_reason);
        turn.usage(event.usage);

        return;
      case "message_stop":
        this.endMessage(turn);

        return;
      default:
        return;
    }
  }

  private call(turn: Turn, id: string, name: string): Open {
    this.calls.push(id);
    this.issued.add(id);

    return turn.tool(id, this.piName(name));
  }

  private fallback(message: Extract<SDKMessage, { type: "assistant" }>["message"]): void {
    const turn = this.turn;

    if (!turn || this.streamed.has(message.id)) return;

    this.streamed.add(message.id);

    for (const block of message.content) {
      const open =
        block.type === "text"
          ? turn.text({ type: "text", text: "" })
          : block.type === "thinking"
            ? turn.thinking({ type: "thinking", thinking: "", thinkingSignature: block.signature })
            : block.type === "tool_use"
              ? this.call(turn, block.id, block.name)
              : undefined;

      if (!open) continue;

      turn.delta(
        open,
        block.type === "text"
          ? block.text
          : block.type === "thinking"
            ? block.thinking
            : JSON.stringify(block.type === "tool_use" ? (block.input ?? {}) : {}),
      );

      turn.close(open);
    }

    turn.usage(message.usage);
    this.stopReason = stopReason(message.stop_reason);
    this.endMessage(turn);
  }

  private endMessage(turn: Turn): void {
    if (!turn.output.content.some((block) => block.type === "toolCall")) return;

    this.turn = undefined;
    turn.done("toolUse");
  }

  finish(): void {
    const turn = this.turn;
    const reason = this.stopReason === "length" ? "length" : "stop";

    this.idle = true;
    this.turn = undefined;
    turn?.done(reason);
  }

  next(turn: Turn, content: ReadonlyArray<AnthropicBlock>): void {
    this.idle = false;
    this.stopReason = "stop";
    this.turn = turn;
    this.prompt.push(content);
  }

  fail(message: string, reason: "error" | "aborted" = "error"): void {
    if (this.closed) return;

    const turn = this.turn;

    this.close();
    turn?.error(reason, message);
  }

  private close(): void {
    this.closed = true;
    this.turn = undefined;

    if (this.session.run === this) this.session.run = undefined;

    for (const resolve of this.waiting.values()) resolve(failed("The turn ended."));

    this.waiting.clear();
    this.delivered.clear();
    this.prompt.end();
    this.query.close();
  }
}

const sdkVersionVariable = "CLAUDE_AGENT_SDK_VERSION";

function isolatedQuery(parameters: Parameters<typeof query>[0]): Query {
  const before = process.env[sdkVersionVariable];

  try {
    return query(parameters);
  } finally {
    if (before === undefined) delete process.env[sdkVersionVariable];
    else process.env[sdkVersionVariable] = before;
  }
}

function abortOn(run: Run, turn: Turn, signal: AbortSignal | undefined): void {
  if (!signal) return;

  const abort = () => {
    if (run.turn === turn) run.fail("Operation aborted", "aborted");
  };

  if (signal.aborted) abort();
  else signal.addEventListener("abort", abort, { once: true });
}

const requestSettings = (request: AnthropicRequest) => ({ ...request, messages: [] });

const added = (request: AnthropicRequest, previous: AnthropicRequest) =>
  request.messages.slice(previous.messages.length + 1);

const unchanged = (request: AnthropicRequest, previous: AnthropicRequest) =>
  isDeepStrictEqual(requestSettings(request), requestSettings(previous)) &&
  request.messages[previous.messages.length]?.role === "assistant" &&
  added(request, previous).length > 0 &&
  added(request, previous).every((message) => message.role === "user") &&
  isDeepStrictEqual(request.messages.slice(0, previous.messages.length), previous.messages);

function continues(run: Run, model: Model<Api>, request: AnthropicRequest): boolean {
  if (run.closed || run.model !== model.id || !unchanged(request, run.request)) return false;

  const results = added(request, run.request).flatMap(toolResults);

  if (run.idle) return results.length === 0;

  return results.length > 0 && results.every((result) => run.issued.has(result.tool_use_id));
}

function thinking(request: AnthropicRequest): Pick<Options, "thinking" | "effort"> {
  const effort = request.output_config?.effort;
  const config = request.thinking;

  if (config?.type === "disabled") return { thinking: { type: "disabled" } };

  if (config?.type === "enabled")
    return {
      thinking: { type: "enabled", budgetTokens: config.budget_tokens, display: "summarized" },
      effort,
    };

  if (config?.type === "adaptive")
    return { thinking: { type: "adaptive", display: "summarized" }, effort };

  return { effort };
}

function startRun(
  current: Session,
  model: Model<Api>,
  request: AnthropicRequest,
  turn: Turn,
  options: SimpleStreamOptions | undefined,
): void {
  const executable = claudeExecutable();
  const cwd = current.cwd ?? homedir();
  const claudeSession = randomUUID();
  const history = transcript(claudeSession, cwd, model.id, request.messages);

  const run = new Run(current, model.id, request, claudeSession, cwd, (prompt, handle, stderr) => {
    const bridged = piToolServer(request.tools, handle);
    const settings: Options = {
      cwd,
      pathToClaudeCodeExecutable: executable,
      env: {
        ...process.env,
        ...options?.env,
        PATH: searchPath().join(delimiter),
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
        CLAUDE_CODE_RESUME_INTERRUPTED_TURN: "1",
        CLAUDE_CODE_RESUME_INTERRUPTED_TURN_MAX_AGE_MS: "0",
        CLAUDE_CODE_RESUME_PROMPT: "",
        ENABLE_CLAUDEAI_MCP_SERVERS: "0",
        ENABLE_TOOL_SEARCH: "false",
        DISABLE_AUTO_COMPACT: "1",
        CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(request.max_tokens),
      },
      model: model.id,
      tools: [],
      mcpServers: bridged.servers,
      strictMcpConfig: true,
      settingSources: [],
      allowedTools: [`mcp__${serverName}`],
      permissionMode: "dontAsk",
      includePartialMessages: true,
      systemPrompt: [
        ...request.system.map((block) => block.text),
        ...(request.tools.length > 0 ? [toolNaming] : []),
      ],
      resume: claudeSession,
      sessionStore: transcriptStore(claudeSession, history),
      extraArgs: { "await-initialize": null },
      stderr,
      ...thinking(request),
    };

    return { piName: bridged.piName, query: isolatedQuery({ prompt, options: settings }) };
  });

  run.turn = turn;
  current.run = run;
  abortOn(run, turn, options?.signal);
  void run.consume();
}

function resumeRun(
  run: Run,
  request: AnthropicRequest,
  turn: Turn,
  options: SimpleStreamOptions | undefined,
): void {
  const tail = added(request, run.request);
  const steer = tail.flatMap(steering);

  run.request = request;

  if (run.idle) {
    run.next(turn, steer);
    abortOn(run, turn, options?.signal);

    return;
  }

  run.turn = turn;
  abortOn(run, turn, options?.signal);

  for (const result of tail.flatMap(toolResults))
    run.deliver(result.tool_use_id, mcpResult(result));

  if (steer.length > 0) run.prompt.push(steer);
}

export function streamClaude(
  model: Model<Api>,
  context: TranscriptContext,
  options?: SimpleStreamOptions,
): AssistantMessageEventStream {
  const stream = createAssistantMessageEventStream();
  const turn = new Turn(stream, model, options);
  const current = session(options?.sessionId ?? "");

  void anthropicRequest(model, context, options).then(
    (request) => {
      const run = current.run;

      if (run && continues(run, model, request)) {
        resumeRun(run, request, turn, options);

        return;
      }

      run?.fail("A new request replaced this one.", "aborted");

      try {
        startRun(current, model, request, turn, options);
      } catch (cause) {
        turn.error("error", cause instanceof Error ? cause.message : String(cause));
      }
    },
    (cause: unknown) =>
      turn.error(
        options?.signal?.aborted ? "aborted" : "error",
        cause instanceof Error ? cause.message : String(cause),
      ),
  );

  return stream;
}
