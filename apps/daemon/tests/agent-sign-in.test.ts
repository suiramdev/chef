/// <reference types="bun-types" />

import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { cliAgents } from "../src/engines/adapter/agents";
import { runSignIn, type SignInPrompts } from "../src/engines/adapter/sign-in";

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "chef-agent-sign-in-"));
});

afterEach(() => rm(directory, { recursive: true, force: true }));

const agentNamed = (id: string) => {
  const agent = cliAgents().find((candidate) => candidate.id === id);

  if (!agent) throw new Error(`There is no agent named ${id}.`);

  return agent;
};

async function signIn(
  id: string,
  script: string,
  args: readonly string[],
  prompts: Partial<SignInPrompts> = {},
) {
  const binary = path.join(directory, "cli");

  await writeFile(binary, `#!/bin/sh\n${script}\n`);
  await chmod(binary, 0o755);

  return runSignIn(
    agentNamed(id),
    {
      binary,
      args,
      profile: { directory: path.join(directory, "profile"), variables: {} },
      environment: {
        PATH: process.env["PATH"],
        HOME: directory,
        ANTHROPIC_API_KEY: "from-the-shell",
      },
    },
    {
      signal: new AbortController().signal,
      link: () => undefined,
      deviceCode: () => undefined,
      code: () => new Promise(() => undefined),
      ...prompts,
    },
  );
}

test("A pasted code finishes a sign-in in the account's own profile", async () => {
  const links: string[] = [];

  await signIn(
    "claude",
    `echo "Help: https://example.invalid/docs"
echo "Visit: https://claude.example.invalid/oauth/authorize?code=true&state=abc"
printf "Paste code here if prompted > "
read -r code
printf "%s|%s|%s|%s" "$code" "$CLAUDE_CONFIG_DIR" "$ANTHROPIC_API_KEY" "$*" > "$HOME/received"`,
    ["auth", "login"],
    { link: (url) => links.push(url), code: async () => "pasted-code" },
  );

  expect(links).toEqual(["https://claude.example.invalid/oauth/authorize?code=true&state=abc"]);
  expect(await readFile(path.join(directory, "received"), "utf8")).toBe(
    `pasted-code|${path.join(directory, "profile")}||auth login`,
  );
});

test("A sign-in that finishes in the browser stops asking for a code", async () => {
  const asked = Promise.withResolvers<AbortSignal>();

  await signIn(
    "claude",
    `echo "https://claude.example.invalid/oauth/authorize"
printf "Paste code here if prompted > "`,
    ["auth", "login"],
    {
      code: (signal) => {
        asked.resolve(signal);

        return new Promise((_resolve, reject) =>
          signal.addEventListener("abort", () => reject(signal.reason)),
        );
      },
    },
  );

  expect((await asked.promise).aborted).toBe(true);
});

test("A device sign-in shows its code with its link", async () => {
  const codes: Array<readonly [string, string]> = [];
  const links: string[] = [];

  await signIn(
    "codex",
    String.raw`printf '1. Open this link\n   \033[94mhttps://auth.example.invalid/codex/device\033[0m\n'
printf '2. Enter this one-time code\n   \033[94mABCD-12345\033[0m\n'`,
    ["login", "--device-auth"],
    {
      link: (url) => links.push(url),
      deviceCode: (code, url) => codes.push([code, url]),
    },
  );

  expect(codes).toEqual([["ABCD-12345", "https://auth.example.invalid/codex/device"]]);
  expect(links).toEqual([]);
});

test("A failed sign-in gives the CLI's own reason", async () => {
  await expect(
    signIn("codex", 'echo "Starting"; echo "This workspace is closed." >&2; exit 1', ["login"]),
  ).rejects.toThrow("This workspace is closed.");

  await expect(signIn("codex", "exit 1", ["login"])).rejects.toThrow("Codex ended the sign-in.");
});

test("Cancelling stops the CLI", async () => {
  const controller = new AbortController();

  await expect(
    signIn(
      "claude",
      `echo "https://claude.example.invalid/oauth/authorize"
exec cat`,
      ["auth", "login"],
      { signal: controller.signal, link: () => controller.abort() },
    ),
  ).rejects.toThrow(/abort/i);
});
