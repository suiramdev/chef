import { chmod, copyFile, mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Effect } from "effect";

import type { AgentResult } from "../src/agents";
import { runClaude } from "../src/claude";
import { attempt, runPromise } from "../src/errors";

export type WireInput =
  | string
  | number
  | boolean
  | null
  | readonly WireInput[]
  | { readonly [key: string]: WireInput };

export type WireContent =
  | { type: "text"; text: string }
  | { type: "thinking"; thinking: string; signature: string }
  | { type: "tool_use"; id: string; name: string; input: WireInput }
  | { type: "tool_result"; tool_use_id: string; is_error?: boolean; content: string };

interface AssistantPayload {
  id: string;
  type: "message";
  role: "assistant";
  model: string;
  content: WireContent[];
  stop_reason: "tool_use" | null;
  stop_sequence: null;
  usage: { input_tokens: number; output_tokens: number };
}

type WireEvent =
  | { type: "message_start"; message: AssistantPayload }
  | { type: "content_block_start"; index: number; content_block: WireContent }
  | {
      type: "content_block_delta";
      index: number;
      delta:
        | { type: "input_json_delta"; partial_json: string }
        | { type: "text_delta"; text: string }
        | { type: "thinking_delta"; thinking: string };
    }
  | { type: "content_block_stop"; index: number };

export type WireMessage =
  | { type: "stream_event"; parent_tool_use_id: string | null; event: WireEvent }
  | { type: "system"; subtype: string; [key: string]: WireInput }
  | { type: "assistant"; parent_tool_use_id: string | null; message: AssistantPayload }
  | {
      type: "user";
      parent_tool_use_id: string | null;
      message: { role: "user"; content: WireContent[] };
      isReplay?: boolean;
      tool_use_result?: WireInput;
    }
  | {
      type: "tool_progress";
      tool_use_id: string;
      tool_name: string;
      parent_tool_use_id: string | null;
      elapsed_time_seconds: number;
    }
  | {
      type: "control_request";
      request_id: string;
      request: {
        subtype: "can_use_tool";
        tool_name: string;
        tool_use_id: string;
        input: WireInput;
        permission_suggestions: WireInput[];
        matched_ask_rule?: { source: string; tool_name: string; rule_content?: string };
      };
    };

export interface ControlledScenario {
  steps: WireMessage[];
  later?: WireMessage[];
  holdOpen?: boolean;
  decision?: "allow" | "deny";
  concurrent?: boolean;
}

type Request = Parameters<typeof runClaude>[0];

type Callbacks = Pick<
  Request,
  "onToolActivity" | "onText" | "onSession" | "onApproval" | "onUsage" | "signal"
>;

export function withControlledClaude<T>(
  use: (
    run: (scenario: ControlledScenario, callbacks?: Partial<Callbacks>) => Promise<AgentResult>,
  ) => Promise<T>,
): Promise<T> {
  return runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-tool-activity-"))),
      (directory) => {
        const executable = path.join(directory, "claude");
        const controller = new AbortController();

        return attempt(async () => {
          await copyFile(
            fileURLToPath(new URL("./fixtures/controlled-claude.mjs", import.meta.url)),
            executable,
          );

          await chmod(executable, 0o700);
          await mkdir(path.join(directory, "node_modules"));
          await symlink(
            fileURLToPath(new URL(".", import.meta.resolve("effect/package.json"))),
            path.join(directory, "node_modules", "effect"),
            "dir",
          );

          return use((scenario, callbacks = {}) =>
            runClaude({
              harnessId: "claude",
              executable,
              environment: process.env,
              model: null,
              launchArguments: [],
              autoCompactWindow: null,
              prompt: JSON.stringify(scenario),
              cwd: directory,
              directories: [],
              resume: null,
              signal: controller.signal,
              onApproval: async () => ({
                decision: "deny",
                message: "Unexpected permission request.",
              }),
              ...callbacks,
            }),
          );
        }).pipe(Effect.ensuring(Effect.sync(() => controller.abort())));
      },
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );
}

export function stream(event: WireEvent, parent_tool_use_id: string | null = null) {
  return { type: "stream_event", parent_tool_use_id, event } satisfies WireMessage;
}

export function startMessage(id: string, parent: string | null = null) {
  return stream(
    {
      type: "message_start",
      message: {
        id,
        type: "message",
        role: "assistant",
        model: "controlled-cli",
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 0, output_tokens: 0 },
      },
    },
    parent,
  );
}

export function toolStart(id: string, name: string, index = 0, parent: string | null = null) {
  return stream(
    {
      type: "content_block_start",
      index,
      content_block: { type: "tool_use", id, name, input: {} },
    },
    parent,
  );
}

export function toolInput(partial_json: string, index = 0, parent: string | null = null) {
  return stream(
    { type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json } },
    parent,
  );
}

export function text(text: string) {
  return stream({ type: "content_block_delta", index: 9, delta: { type: "text_delta", text } });
}

export function thinking(thinking: string, parent: string | null = null) {
  return stream(
    { type: "content_block_delta", index: 8, delta: { type: "thinking_delta", thinking } },
    parent,
  );
}

export function assistant(
  id: string,
  content: WireContent[],
  parent_tool_use_id: string | null = null,
) {
  return {
    type: "assistant",
    parent_tool_use_id,
    message: {
      id,
      type: "message",
      role: "assistant",
      model: "controlled-cli",
      content,
      stop_reason: "tool_use",
      stop_sequence: null,
      usage: { input_tokens: 0, output_tokens: 0 },
    },
  } satisfies WireMessage;
}

export function toolResult(id: string, is_error = false, parent_tool_use_id: string | null = null) {
  return {
    type: "user",
    parent_tool_use_id,
    message: {
      role: "user",
      content: [{ type: "tool_result", tool_use_id: id, is_error, content: "PRIVATE_TOOL_OUTPUT" }],
    },
  } satisfies WireMessage;
}

export function progress(id: string, name: string, parent_tool_use_id: string | null = null) {
  return {
    type: "tool_progress",
    tool_use_id: id,
    tool_name: name,
    parent_tool_use_id,
    elapsed_time_seconds: 1,
  } satisfies WireMessage;
}
