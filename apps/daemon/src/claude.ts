import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";

import {
  query,
  type CanUseTool,
  type Options,
  type Query,
  type SDKResultSuccess,
} from "@anthropic-ai/claude-agent-sdk";
import { Effect } from "effect";

import { attempt, runPromise } from "./errors";
import { processTable, terminateTree, type ProcessIdentity } from "./processes";

export type ClaudeToolInput = Parameters<CanUseTool>[1];

interface ClaudeRequest {
  executable: string;
  prompt: string;
  cwd: string;
  directories: string[];
  protectedDirectories?: readonly string[];
  resume: string | null;
  signal: AbortSignal;
  schema?: NonNullable<Options["outputFormat"]>["schema"];
  onSession?(sessionId: string): Promise<void>;
  onText?(text: string): Promise<void>;
  canUseTool: CanUseTool;
  /** Restricts the built-in tools, for a delegated child Run. */
  tools?: readonly string[];
  /** In-process servers, such as the parent Run's Chef delegation tool. */
  mcpServers?: Options["mcpServers"];
}

/** The SDK supplies Claude's real streaming/control protocol; Chef owns process lifetime. */
export function runClaude(request: ClaudeRequest): Promise<SDKResultSuccess> {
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
    // The same Promise is awaited below, so failure is retained, not swallowed.
    void stop().catch(() => undefined);
  };

  request.signal.addEventListener("abort", abort, { once: true });

  const streamed = new Set<string>();
  let messageId: string | undefined;
  let sessionId: string | undefined;
  let result: SDKResultSuccess | undefined;

  return runPromise(
    attempt(async () => {
      const options: Options = {
        pathToClaudeCodeExecutable: request.executable,
        cwd: request.cwd,
        additionalDirectories: request.directories,
        resume: request.resume ?? undefined,
        abortController: controller,
        permissionMode: "default",
        // Only the user's own settings load. A workspace's `.claude/settings*.json` could add hooks
        // that run shell commands without Chef's approval, and headless mode has no trust prompt.
        settingSources: ["user"],
        // Delegation goes only through Chef's bounded `delegate` tool, never Claude's own subagents.
        disallowedTools: ["Task", "Agent"],
        // Ask rules precede existing allow rules: no broad shell/edit grants and no
        // original-checkout read is silently preapproved in worktree mode.
        settings: {
          permissions: {
            ask: [
              "Bash",
              "Edit",
              "Write",
              "NotebookEdit",
              "mcp__*",
              ...(request.protectedDirectories ?? []).map((directory) => {
                const normalized = directory
                  .replaceAll("\\", "/")
                  .replace(/^([a-z]):/i, (_match, drive: string) => `/${drive.toLowerCase()}`);

                return `Read(/${normalized}/**)`;
              }),
            ],
          },
        },
        canUseTool: request.canUseTool,
        includePartialMessages: true,
        systemPrompt: { type: "preset", preset: "claude_code" },
        spawnClaudeCodeProcess: ({ command, args, cwd, env }) => {
          // Keep normal harness protections; remove only inherited Git target overrides.
          const environment = Object.fromEntries(
            Object.entries(env).filter(([key]) => !key.startsWith("GIT_")),
          );

          // A delegated child can work for long; its tool call must not time out underneath it.
          // Cancellation still flows through the call's abort signal.
          if (request.mcpServers) environment.MCP_TOOL_TIMEOUT ??= String(6 * 60 * 60 * 1000);

          const child = spawn(command, args, {
            cwd,
            env: environment,
            stdio: ["pipe", "pipe", "pipe"],
            detached: process.platform !== "win32",
          });

          const identity =
            process.platform === "win32"
              ? Promise.resolve(undefined)
              : processTable().then((table) => table.find((entry) => entry.pid === child.pid));

          // Capture errors remain attached to awaited cleanup while generation continues.
          void identity.catch(() => undefined);
          children.push({ child, identity, ownedProcesses: new Map() });
          child.stderr.on("data", (data: Buffer) => {
            stderr = (stderr + data.toString()).slice(-8192);
          });

          if (request.signal.aborted) abort();
          return child;
        },
      };

      if (request.mcpServers) options.mcpServers = request.mcpServers;
      if (request.tools) options.tools = [...request.tools];
      if (request.schema) {
        options.tools = [];
        options.outputFormat = { type: "json_schema", schema: request.schema };
      }

      activeQuery = query({ prompt: request.prompt, options });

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

        if (message.type === "stream_event" && !message.parent_tool_use_id) {
          if (message.event.type === "message_start") messageId = message.event.message.id;
          if (
            message.event.type === "content_block_delta" &&
            message.event.delta.type === "text_delta"
          ) {
            if (messageId) streamed.add(messageId);
            await request.onText?.(message.event.delta.text);
          }
        } else if (
          message.type === "assistant" &&
          !message.parent_tool_use_id &&
          !streamed.has(message.message.id)
        ) {
          for (const block of message.message.content)
            if (block.type === "text") await request.onText?.(block.text);
        } else if (message.type === "result") {
          if (message.subtype !== "success")
            throw new Error(
              message.errors.join("\n") || "Claude Code could not complete this turn.",
            );

          if (message.is_error)
            throw new Error(message.result || "Claude Code could not complete this turn.");

          result = message;

          break;
        }
      }

      if (!result)
        throw new Error(
          stderr.trim() ||
            "Claude Code ended without completing this turn. Check authentication and try again.",
        );

      return result;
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
