import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { promisify } from "node:util";

import { ForgeHostname, type LocalTool } from "@chef/domain";
import { Effect, Option, Schema } from "effect";

import { attempt, hasErrorCode, runPromise } from "../shared/errors";

export const execute = promisify(execFile);

export class ToolError extends Error {}

export function listTools(): Promise<ReadonlyArray<LocalTool>> {
  const tools = [
    { id: "git", category: "git" },
    { id: "gh", category: "forge" },
    { id: "glab", category: "forge" },
    { id: "tea", category: "forge" },
    { id: "fj", category: "forge" },
  ] as const;

  return runPromise(
    Effect.forEach(
      tools,
      (tool) =>
        attempt(() =>
          execute(tool.id, tool.id === "fj" ? ["version"] : ["--version"], {
            cwd: tmpdir(),
            timeout: 5000,
            maxBuffer: 64 * 1024,
            encoding: "utf8",
            env: { ...process.env, NO_COLOR: "1" },
          }),
        ).pipe(
          Effect.match({
            onSuccess: ({ stdout }): LocalTool => ({
              ...tool,
              status: "installed",
              version:
                tool.id === "fj"
                  ? (stdout.split("\n").find((line) => line.startsWith("fj ")) ?? null)
                  : (stdout.replace(ansiEscape, "").trim().split("\n")[0] ?? null),
            }),
            onFailure: (cause): LocalTool => ({
              ...tool,
              status: hasErrorCode(cause, "ENOENT") ? "missing" : "error",
              version: null,
            }),
          }),
        ),
      { concurrency: "unbounded" },
    ),
  );
}

export const isHostname = Schema.is(ForgeHostname);

const CliOutput = Schema.Struct({ stdout: Schema.String, stderr: Schema.String });

const cliOutput = Schema.decodeUnknownOption(CliOutput);

export type AuthStatus =
  | { type: "missing" }
  | { type: "unavailable" }
  | { type: "output"; stdout: string; stderr: string };

const timedOut = Schema.is(Schema.Struct({ killed: Schema.Literal(true) }));

export function authStatus(
  cli: "gh" | "glab" | "tea" | "fj",
  args: ReadonlyArray<string>,
  timeout: number,
): Effect.Effect<AuthStatus> {
  return attempt(() =>
    execute(cli, args, {
      encoding: "utf8",
      timeout,
      maxBuffer: 1024 * 1024,
      cwd: tmpdir(),
      env: { ...process.env, GH_PROMPT_DISABLED: "1", GLAB_CHECK_UPDATE: "false", NO_COLOR: "1" },
    }),
  ).pipe(
    Effect.map(({ stdout, stderr }): AuthStatus => ({ type: "output", stdout, stderr })),
    Effect.catch((cause) =>
      Effect.succeed<AuthStatus>(
        hasErrorCode(cause, "ENOENT")
          ? { type: "missing" }
          : timedOut(cause)
            ? { type: "unavailable" }
            : Option.match(cliOutput(cause), {
                onNone: () => ({ type: "unavailable" }),
                onSome: (output) => ({ type: "output", ...output }),
              }),
      ),
    ),
  );
}

export const ansiEscape = new RegExp(String.raw`\u001b\[[0-9;]*m`, "g");
