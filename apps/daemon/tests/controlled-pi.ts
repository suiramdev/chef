import { chmod, copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Effect, Option } from "effect";

import type { OpenSessionInput } from "../src/engines/Engine";
import { attempt, runPromise } from "../src/errors";

export type PiWire =
  | string
  | number
  | boolean
  | null
  | readonly PiWire[]
  | { readonly [key: string]: PiWire };

export type PiStep =
  | { readonly type: string; readonly [key: string]: PiWire }
  | { readonly await: "extension_ui_response"; readonly id: string }
  | { readonly await: "abort" }
  | { readonly exit: number; readonly stderr?: string };

export interface PiScenario {
  readonly steps?: ReadonlyArray<PiStep>;
  readonly usage?: Partial<
    Record<"input" | "output" | "cacheRead" | "cacheWrite" | "cost", number>
  >;
  readonly promptError?: string;
  readonly disposition?: "started" | "handled";
  readonly settle?: boolean;
}

export interface ControlledPi {
  readonly executable: string;
  readonly directory: string;
  readonly logFile: string;
  readonly log: () => Promise<ReadonlyArray<{ readonly [key: string]: PiWire }>>;
}

export function withControlledPi<T>(use: (pi: ControlledPi) => Promise<T>): Promise<T> {
  return runPromise(
    Effect.acquireUseRelease(
      attempt(() => mkdtemp(path.join(tmpdir(), "chef-controlled-pi-"))),
      (directory) =>
        attempt(async () => {
          const executable = path.join(directory, "pi");
          const logFile = path.join(directory, "pi-log.jsonl");

          await copyFile(
            fileURLToPath(new URL("./fixtures/controlled-pi.mjs", import.meta.url)),
            executable,
          );

          await chmod(executable, 0o700);

          return use({
            executable,
            directory,
            logFile,
            log: async () =>
              (await readFile(logFile, "utf8").catch(() => ""))
                .split("\n")
                .filter(Boolean)
                .map((line) => JSON.parse(line)),
          });
        }),
      (directory) =>
        attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
    ),
  );
}

export function piSessionInput(
  pi: ControlledPi,
  overrides: Partial<OpenSessionInput["options"]> & {
    readonly resume?: string;
    readonly tools?: readonly string[];
  } = {},
): OpenSessionInput {
  const { resume, tools, ...options } = overrides;

  return {
    executable: pi.executable,
    environment: { ...process.env, CHEF_PI_LOG: pi.logFile },
    launchArguments: [],
    workspace: { cwd: pi.directory, additionalDirectories: [] },
    options: {
      model: null,
      effort: null,
      fastMode: false,
      autoCompactWindow: null,
      approvalMode: "auto",
      ...options,
    },
    resume: Option.fromNullishOr(resume).pipe(Option.map((value) => ({ engine: "pi", value }))),
    tools,
  };
}

export const prompt = (scenario: PiScenario) => JSON.stringify(scenario);

export const assistantStart = (): PiStep => ({
  type: "message_start",
  message: { role: "assistant", content: [], stopReason: "pending" },
});

export const assistantEnd = (stopReason = "stop", errorMessage?: string): PiStep => {
  const message: { [key: string]: PiWire } = {
    role: "assistant",
    provider: "controlled",
    model: "model",
    stopReason,
  };

  if (errorMessage !== undefined) message.errorMessage = errorMessage;

  return { type: "message_end", message };
};

const update = (assistantMessageEvent: { readonly [key: string]: PiWire }): PiStep => ({
  type: "message_update",
  usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  assistantMessageEvent,
});

export const textDelta = (delta: string) => update({ type: "text_delta", contentIndex: 0, delta });

export const thinkingDelta = (delta: string) =>
  update({ type: "thinking_delta", contentIndex: 0, delta });

export const toolCall = (id: string, toolName: string) =>
  update({ type: "toolcall_start", contentIndex: 1, id, toolName });

export const toolStart = (
  toolCallId: string,
  toolName: string,
  args: { readonly [key: string]: PiWire },
): PiStep => ({ type: "tool_execution_start", toolCallId, toolName, args });

export const toolEnd = (toolCallId: string, toolName: string, isError = false): PiStep => ({
  type: "tool_execution_end",
  toolCallId,
  toolName,
  result: { content: [{ type: "text", text: "PRIVATE_TOOL_OUTPUT" }] },
  isError,
});
