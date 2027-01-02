/// <reference types="bun-types" />

import { afterEach, expect, test } from "bun:test";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { LiveCalls } from "../src/speech/live-calls";

const cleanups: Array<() => void | Promise<void>> = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const codex = (account: string, started: string) => `#!/usr/bin/env node
const { appendFileSync } = require("node:fs");
const send = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
const notify = (method, params) => send({ method, params: { threadId: "thread", ...params } });
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  appendFileSync("requests.jsonl", line + "\\n");
  if (id === undefined) return;
  const results = {
    "account/read": { account: ${account}, requiresOpenaiAuth: true },
    "config/read": { config: { mcp_servers: { files: { command: "files" } } } },
    "thread/start": { thread: { id: "thread" } },
  };
  send({ id, result: results[method] ?? {} });
  if (method === "thread/realtime/start") { ${started} }
  if (method === "thread/realtime/appendSpeech" && params.text === "hang up") notify("thread/realtime/closed", { reason: null });
});
const stop = () => { appendFileSync("requests.jsonl", '{"method":"stopped"}\\n'); process.exit(); };
process.stdin.on("end", stop);
process.on("SIGTERM", stop);
`;

const answers = `
  notify("thread/realtime/started", {});
  notify("thread/realtime/sdp", { sdp: "answer to " + params.transport.sdp });
  notify("turn/started", { turn: { id: "codex-turn" } });
`;

async function openCalls(started = answers, account = `{ type: "chatgpt" }`) {
  const directory = await mkdtemp(path.join(tmpdir(), "chef-live-"));
  const command = path.join(directory, "codex");

  await writeFile(command, codex(account, started));
  await chmod(command, 0o755);

  const calls = new LiveCalls(directory, command);

  cleanups.push(async () => {
    calls.close();
    await rm(directory, { recursive: true, force: true });
  });

  const requests = async () =>
    (await readFile(path.join(directory, "requests.jsonl"), "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));

  const received = async (method: string) => {
    const deadline = Date.now() + 4000;

    while (Date.now() < deadline) {
      const found = (await requests()).find((request) => request.method === method);

      if (found) return found;
      await new Promise((resolve) => setImmediate(resolve));
    }

    throw new Error(`Codex never received ${method}.`);
  };

  return { calls, received };
}

test("a call connects through Codex, whose own agent and tools stay off", async () => {
  const { calls, received } = await openCalls();

  expect(await calls.start("call", "offer", "Lead")).toBe("answer to offer");

  const { params: thread } = await received("thread/start");

  expect(thread).toMatchObject({
    ephemeral: true,
    environments: [],
    config: { mcp_servers: { files: { enabled: false } }, features: { apps: false, hooks: false } },
  });

  expect((await received("turn/interrupt")).params).toEqual({
    threadId: "thread",
    turnId: "codex-turn",
  });

  await calls.say("call", "The tests pass.");

  expect((await received("thread/realtime/appendSpeech")).params.text).toBe("The tests pass.");
});

test("ending a call, or Codex closing it, stops Codex", async () => {
  const { calls, received } = await openCalls();

  await calls.start("ended", "offer", "Lead");
  calls.end("ended");

  await expect(calls.say("ended", "Hello")).rejects.toThrow("The call ended.");

  await calls.start("closed", "offer", "Lead");
  await calls.say("closed", "hang up");
  await received("stopped");

  await expect(calls.say("closed", "Hello")).rejects.toThrow("The call ended.");
});

test("a call that can't start says what to do", async () => {
  const signedOut = await openCalls(answers, "null");

  await expect(signedOut.calls.start("call", "offer", "Lead")).rejects.toThrow("codex login");

  const refused = await openCalls(
    `notify("thread/realtime/error", { message: JSON.stringify({ error: { message: "You reached your limit." } }) });`,
  );

  await expect(refused.calls.start("call", "offer", "Lead")).rejects.toThrow(
    "Codex couldn't run the call: You reached your limit.",
  );

  const missing = new LiveCalls(tmpdir(), path.join(tmpdir(), "no-codex-here"));

  await expect(missing.start("call", "offer", "Lead")).rejects.toThrow(
    "GPT Live needs the Codex command line tool.",
  );
});
