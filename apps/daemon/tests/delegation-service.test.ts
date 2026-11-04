/// <reference types="bun-types" />

import { afterAll, beforeAll, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { defaultThreadLayout, type Thread } from "@chef/domain";
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
  type AssistantMessage,
  type FauxResponseStep,
  type Message,
} from "@earendil-works/pi-ai";

import { runEngineTurn } from "../src/agents";
import type { LiveRun } from "../src/conversations";
import {
  type ChildLaunch,
  delegationResultLimit,
  delegationTaskLimit,
  DelegationService,
  maxActiveChildren,
} from "../src/conversations/DelegationService";
import type { EventBody } from "../src/conversations/EventProjector";
import { PiRuntime, type PiCredentialDatabase } from "../src/engines/pi/PiRuntime";
import { SecretStore } from "../src/secrets";

// SAFETY: the faux provider needs no credentials, so the child sessions never read or write this store.
const noCredentials: PiCredentialDatabase = {
  piCredential: async () => null,
  piCredentialTypes: async () => [],
  savePiCredential: async () => false,
  deletePiCredential: async () => undefined,
};

const thread: Thread = {
  id: randomUUID(),
  projectId: randomUUID(),
  harnessId: "pi",
  agentAccountId: null,
  model: null,
  effort: null,
  approvalMode: "ask",
  name: "Delegation",
  mode: "worktree",
  workspaces: [],
  layout: defaultThreadLayout,
  lastActivityAt: new Date(0).toISOString(),
  lastReadAt: null,
  archivedAt: null,
};

const faux = fauxProvider({
  provider: "faux",
  models: [{ id: "m1" }],
  tokenSize: { min: 100_000, max: 100_000 },
});

let directory: string;
let launch: ChildLaunch;

beforeAll(async () => {
  directory = await realpath(await mkdtemp(path.join(tmpdir(), "chef-delegation-")));
  const workspace = path.join(directory, "worktree");
  const dataDirectory = path.join(directory, "data");

  await mkdir(workspace);
  await mkdir(dataDirectory, { mode: 0o700 });

  launch = {
    pi: new PiRuntime({
      dataDirectory,
      database: noCredentials,
      secrets: new SecretStore({
        directory: dataDirectory,
        backend: "file",
        hasSealedSecrets: async () => false,
      }),
      nativeProviders: [faux.provider],
    }).account(randomUUID()),
    environment: {},
    model: "faux/m1",
    effort: null,
    cwd: workspace,
    protectedDirectories: [path.join(directory, "checkout")],
    approvalScope: { cwd: workspace, workspaces: [] },
    context: "Context",
    mcp: { type: "enabled" },
  };
});

afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
});

function run(parent?: LiveRun): LiveRun {
  return {
    id: randomUUID(),
    thread,
    controller: new AbortController(),
    approvals: new Map(),
    finished: Promise.resolve(),
    events: Promise.resolve(),
    parent,
    children: new Map(),
    ended: false,
    status: "running",
  };
}

// SAFETY: records what Pi sent the child's model, so tests read the tools the child was actually offered.
function script(...messages: AssistantMessage[]): Message[][] {
  const seen: Message[][] = [];

  faux.setResponses(
    messages.map((message): FauxResponseStep => (context) => {
      seen.push(structuredClone(context.messages));

      return message;
    }),
  );

  return seen;
}

function offeredTools(messages: readonly Message[] | undefined): string[] {
  const tools = new Set<string>();

  for (const message of messages ?? []) {
    if (message.role !== "system") continue;

    for (const tool of message.toolsAdded ?? []) tools.add(tool.name);
    for (const tool of message.toolsRemoved ?? []) tools.delete(tool.name);
  }

  return [...tools].sort();
}

function harness() {
  const asked: string[] = [];
  const emitted: EventBody[] = [];

  const service = new DelegationService({
    database: { beginChildRun: async () => [] },
    runTurn: runEngineTurn,
    closing: () => false,
    permission:
      () =>
      async ({ callId }) => {
        asked.push(callId ?? "");

        return { decision: "allow" };
      },
    emit: async (_run, events) => {
      emitted.push(...events);
    },
    serialize: (_run, work) => work(),
    track: async (_run, update) => update(),
    publish: () => {},
    reportError: (cause) => {
      throw cause;
    },
  });

  const parent = run();

  return {
    parent,
    asked,
    emitted,
    delegate: (task: string, tools?: readonly string[]) =>
      service.delegation(parent, launch).run(task, tools, undefined),
  };
}

test("refuses tasks outside the length limit and tools outside the delegable set, and gives a child read-only tools by default", async () => {
  const { delegate, emitted } = harness();
  const seen = script(fauxAssistantMessage("Counted."));

  for (const task of ["  ", "x".repeat(delegationTaskLimit + 1)])
    expect(await delegate(task)).toEqual({
      text: `Describe the delegated task in 1 to ${delegationTaskLimit} characters.`,
      isError: true,
    });

  expect((await delegate("Task", ["Read", "WebFetch"])).text).toContain("Refused: WebFetch.");
  expect((await delegate("Task", ["Read", "Read"])).text).toContain("Refused: duplicate tools.");
  expect(seen).toEqual([]);
  expect(emitted).toEqual([]);

  expect(await delegate("x".repeat(delegationTaskLimit))).toEqual({
    text: "Counted.",
    isError: false,
  });

  expect(offeredTools(seen[0])).toEqual(["find", "grep", "ls", "read"]);
});

test("refuses a delegation while the maximum of children is active", async () => {
  const { parent, delegate } = harness();
  const seen = script(fauxAssistantMessage("Done."));

  for (let index = 0; index < maxActiveChildren; index += 1) {
    const child = run(parent);
    parent.children.set(child.id, child);
  }

  expect(await delegate("Task")).toEqual({
    text: `At most ${maxActiveChildren} delegated runs can be active at once. Wait for one to finish, then delegate again.`,
    isError: true,
  });

  expect(seen).toEqual([]);

  parent.children.values().next().value!.ended = true;

  expect(await delegate("Task")).toEqual({ text: "Done.", isError: false });
  expect(parent.children.size).toBe(maxActiveChildren);
});

test("truncates the child's reply and keeps its protected reads behind approval", async () => {
  const { delegate, asked, emitted } = harness();

  script(
    fauxAssistantMessage(
      [
        fauxToolCall(
          "read",
          { path: path.join(launch.protectedDirectories[0]!, "a.ts") },
          { id: "inside" },
        ),
        fauxToolCall("read", { path: path.join(launch.cwd, "b.ts") }, { id: "outside" }),
      ],
      { stopReason: "toolUse" },
    ),
    fauxAssistantMessage(`${"a".repeat(delegationResultLimit)}overflow`),
  );

  expect(await delegate("Task", ["Read"])).toEqual({
    text: "a".repeat(delegationResultLimit),
    isError: false,
  });

  expect(asked).toEqual(["inside"]);
  expect(emitted.at(-1)).toEqual({ type: "run-status", status: "completed", message: null });
});
