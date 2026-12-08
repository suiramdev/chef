import { homedir } from "node:os";
import { delimiter } from "node:path";

import { query, type Options, type Query, type SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import {
  createAssistantMessageEventStream,
  getCurrentSystemPrompt,
  getCurrentTools,
  ToolCallArgumentsStream,
  type Api,
  type AssistantMessage,
  type AssistantMessageEventStream,
  type Message,
  type Model,
  type SimpleStreamOptions,
  type TextContent,
  type ThinkingContent,
  type ToolCall,
  type TranscriptContext,
} from "@earendil-works/pi-ai";

import { claudeExecutable, searchPath } from "./claude";
import { claudeEffort } from "./models";
import { prompt, turnStart } from "./prompt";
import { bridgeTools, serverName, toolResult, type ToolHandler, type ToolResult } from "./tools";

type Conversation = Array<Exclude<Message, { role: "system" }>>;

interface Session {
  cwd: string | undefined;
  run: Run | undefined;
  resume: { readonly id: string; readonly seen: number } | undefined;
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

const toolNaming = `Your tools are MCP functions named mcp__${serverName}__<name>: mcp__${serverName}__<name> is your <name> tool, and there is no other tool with that name. Call tools only by the names in your tool list; a tool that isn't listed is unavailable on purpose.`;

const registry: unique symbol = Symbol.for("chef.claude-bridge.sessions");

// SAFETY: Pi loads a fresh copy of this module for every session, and the copy that registered last serves every session's requests, so turn state lives on globalThis under one registry, keyed by Pi's session id, that every copy shares.
const shared = globalThis as typeof globalThis & { [registry]?: Map<string, Session> };

const sessions = (): Map<string, Session> => (shared[registry] ??= new Map());

function session(id: string): Session {
  const all = sessions();
  const found = all.get(id);

  if (found) return found;

  const created: Session = { cwd: undefined, run: undefined, resume: undefined };

  all.set(id, created);

  return created;
}

export function openSession(id: string, cwd: string): void {
  session(id).cwd = cwd;
}

export function closeSession(id: string): void {
  const found = sessions().get(id);

  if (found?.run) found.run.fail("The conversation closed.", "aborted");

  sessions().delete(id);
}

class Turn {
  readonly output: AssistantMessage;
  private started = false;

  constructor(
    private readonly stream: AssistantMessageEventStream,
    model: Model<Api>,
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

class Run {
  readonly query: Query;
  readonly piName: (name: string) => string;
  readonly waiting = new Map<string, (result: ToolResult) => void>();
  readonly delivered = new Map<string, ToolResult>();
  readonly issued = new Set<string>();
  private readonly calls: string[] = [];
  private readonly streamed = new Set<string>();
  private open = new Map<number, Open>();
  private stopReason: "stop" | "length" | "toolUse" = "stop";
  turn: Turn | undefined;
  seen = 0;
  closed = false;
  private claudeSession: string | undefined;
  private stderr = "";

  constructor(
    private readonly session: Session,
    start: (
      handle: ToolHandler,
      stderr: (data: string) => void,
    ) => {
      readonly query: Query;
      readonly piName: (name: string) => string;
    },
  ) {
    const started = start(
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
      for await (const message of this.query) this.receive(message);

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

  private receive(message: SDKMessage): void {
    switch (message.type) {
      case "system":
        if (message.subtype === "init") this.claudeSession = message.session_id;

        return;
      case "stream_event":
        this.event(message.event);

        return;
      case "assistant":
        this.fallback(message.message);

        return;
      case "result":
        this.claudeSession = message.session_id;

        if (message.subtype === "success" && !message.is_error) this.finish();
        else
          this.fail(
            `Claude Code couldn't answer: ${
              message.subtype === "success" ? message.result : message.errors.join(" ")
            }`.trim(),
          );

        return;
      default:
        return;
    }
  }

  private event(event: Extract<SDKMessage, { type: "stream_event" }>["event"]): void {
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
            ? turn.thinking({
                type: "thinking",
                thinking: "",
                thinkingSignature: block.signature,
              })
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

    this.close();

    if (this.claudeSession !== undefined)
      this.session.resume = { id: this.claudeSession, seen: this.seen + 1 };

    turn?.done(this.stopReason === "length" ? "length" : "stop");
  }

  fail(message: string, reason: "error" | "aborted" = "error"): void {
    if (this.closed) return;

    const turn = this.turn;

    this.close();
    this.session.resume = undefined;
    turn?.error(reason, message);
  }

  private close(): void {
    this.closed = true;
    this.turn = undefined;

    if (this.session.run === this) this.session.run = undefined;

    for (const resolve of this.waiting.values()) resolve(failed("The turn ended."));

    this.waiting.clear();
    this.delivered.clear();
    this.query.close();
  }
}

function abortOn(run: Run, signal: AbortSignal | undefined): void {
  if (!signal) return;

  if (signal.aborted) run.fail("Operation aborted", "aborted");
  else
    signal.addEventListener("abort", () => run.fail("Operation aborted", "aborted"), {
      once: true,
    });
}

const conversation = (context: TranscriptContext): Conversation =>
  context.messages.flatMap((message) => (message.role === "system" ? [] : [message]));

function resumeRun(
  run: Run,
  messages: Conversation,
  turn: Turn,
  options: SimpleStreamOptions | undefined,
): void {
  const tail = messages.slice(turnStart(messages));
  const results = tail.flatMap((message) => (message.role === "toolResult" ? [message] : []));
  const steering = tail.flatMap((message) => (message.role === "user" ? [message] : []));

  run.seen = messages.length;
  run.turn = turn;
  abortOn(run, options?.signal);
  results.forEach((result, index) =>
    run.deliver(
      result.toolCallId,
      toolResult(result, index === results.length - 1 ? steering : []),
    ),
  );
}

function startRun(
  current: Session,
  model: Model<Api>,
  context: TranscriptContext,
  messages: Conversation,
  turn: Turn,
  options: SimpleStreamOptions | undefined,
): void {
  const executable = claudeExecutable();
  const resume = current.resume?.seen === turnStart(messages) ? current.resume.id : undefined;
  const effort = claudeEffort(model, options?.reasoning);
  const tools = getCurrentTools(context.messages);

  current.resume = undefined;

  const run = new Run(current, (handle, stderr) => {
    const bridged = bridgeTools(tools, handle);
    const settings: Options = {
      cwd: current.cwd ?? homedir(),
      pathToClaudeCodeExecutable: executable,
      env: {
        ...process.env,
        PATH: searchPath().join(delimiter),
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
        ENABLE_CLAUDEAI_MCP_SERVERS: "0",
        DISABLE_AUTO_COMPACT: "1",
      },
      model: model.id,
      tools: [],
      mcpServers: bridged.servers,
      strictMcpConfig: true,
      settingSources: [],
      allowedTools: [`mcp__${serverName}`],
      permissionMode: "dontAsk",
      includePartialMessages: true,
      systemPrompt: {
        type: "preset",
        preset: "claude_code",
        append: [toolNaming, getCurrentSystemPrompt(context.messages)].filter(Boolean).join("\n\n"),
      },
      stderr,
    };

    if (resume) settings.resume = resume;

    if (effort) {
      settings.effort = effort;
      settings.extraArgs = { "thinking-display": "summarized" };
    }

    return {
      piName: bridged.piName,
      query: query({ prompt: prompt(messages, resume !== undefined), options: settings }),
    };
  });

  run.seen = messages.length;
  run.turn = turn;
  current.run = run;
  abortOn(run, options?.signal);
  void run.consume();
}

export function streamClaude(
  model: Model<Api>,
  context: TranscriptContext,
  options?: SimpleStreamOptions,
): AssistantMessageEventStream {
  const stream = createAssistantMessageEventStream();
  const turn = new Turn(stream, model);
  const current = session(options?.sessionId ?? "");
  const messages = conversation(context);
  const run = current.run;
  const tail = messages.slice(turnStart(messages));

  if (
    run &&
    !run.closed &&
    tail.some((message) => message.role === "toolResult" && run.issued.has(message.toolCallId))
  ) {
    resumeRun(run, messages, turn, options);

    return stream;
  }

  run?.fail("A new request replaced this one.", "aborted");

  try {
    startRun(current, model, context, messages, turn, options);
  } catch (cause) {
    turn.error("error", cause instanceof Error ? cause.message : String(cause));
  }

  return stream;
}
