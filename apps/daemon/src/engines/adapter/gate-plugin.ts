import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { McpServer } from "@agentclientprotocol/sdk/unstable";
import { Predicate, type Schema } from "effect";

import type { HookReplies, LaunchOptions } from "./cli-agent";
import { chefMcpServer } from "./mcp";

type JsonFile = Schema.Json | string;

export async function writePrivate(path: string, content: JsonFile): Promise<void> {
  const text = Predicate.isString(content) ? content : JSON.stringify(content);

  if ((await readFile(path, "utf8").catch(() => undefined)) === text) return;

  const draft = `${path}.${randomUUID()}`;

  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(draft, text, { mode: 0o600 });
  await rename(draft, path);
}

export const claudeReplies: HookReplies = {
  allowed: null,
  refused: (reason) => ({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: reason,
    },
  }),
};

export const blockReplies: HookReplies = {
  allowed: null,
  refused: (reason) => ({ decision: "block", reason }),
};

export const exitReplies: HookReplies = { allowed: null, refused: () => null };

export const settingsHook = (
  hook: string,
  timeout: number,
  extra: Schema.JsonObject = {},
  everyTool = true,
) => ({
  hooks: {
    PreToolUse: [
      {
        ...(everyTool ? { matcher: "*" } : undefined),
        hooks: [{ type: "command", command: hook, timeout, ...extra }],
      },
    ],
  },
});

export const chefFile = ({ directory }: Pick<LaunchOptions, "directory">, ...names: string[]) =>
  join(directory, ...names);

export const serverEntries = (
  { gateway, servers }: Pick<LaunchOptions, "gateway" | "servers">,
  remote: { readonly type: string; readonly timeout: number },
): Schema.JsonObject =>
  Object.fromEntries(
    [...(gateway === null ? [] : [chefMcpServer(gateway)]), ...servers].flatMap(
      (server: McpServer): [string, Schema.Json][] =>
        Predicate.hasProperty(server, "url")
          ? [[server.name, { ...remote, url: server.url }]]
          : Predicate.hasProperty(server, "command")
            ? [
                [
                  server.name,
                  {
                    command: server.command,
                    args: [...server.args],
                    env: Object.fromEntries(server.env.map(({ name, value }) => [name, value])),
                  },
                ],
              ]
            : [],
    ),
  );
