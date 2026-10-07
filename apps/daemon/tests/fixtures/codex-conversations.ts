import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { watch } from "node:fs";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { openDatabase, type Database } from "@chef/database";
import type { ConversationEvent, Thread } from "@chef/domain";
import { Effect, Exit, Option, Schema } from "effect";

import { AgentAccountManager } from "../../src/agent-accounts";
import { ConversationManager } from "../../src/conversations";
import {
  attempt,
  hasErrorCode,
  isSystemError,
  noneOnErrorCode,
  runPromise,
} from "../../src/errors";
import { inspectRepository } from "../../src/projects";

// This consumer uses the real managers, native Node SQLite and controlled external JSONL CLI.
// It is a product regression, not an authenticated AI or installed-Codex smoke.
const execute = promisify(execFile);
const source = path.resolve(process.argv[2]!);
const originalEnvironment = { ...process.env };
const originalCwd = process.cwd();
const root = await realpath(await mkdtemp(path.join(tmpdir(), "chef-codex-conversations-")));
const published: ConversationEvent[] = [];
const errors: unknown[] = [];
const listeners = new Set<() => void>();
let database: Database | undefined;
let conversations: ConversationManager | undefined;
const secret = "owned-secret-731";

const terminalStatuses: Record<string, true> = {
  completed: true,
  failed: true,
  cancelled: true,
  interrupted: true,
};

type Approval = Extract<ConversationEvent, { type: "approval-requested" }>;

type Status = Extract<ConversationEvent, { type: "run-status" }>;

interface EventDiagnostic {
  type: ConversationEvent["type"];
  runId: string;
  status?: Status["status"];
  characters?: number;
}

function eventDiagnostic(event: ConversationEvent): EventDiagnostic {
  const result: EventDiagnostic = { type: event.type, runId: event.runId };

  if (event.type === "run-status") result.status = event.status;
  if (event.type === "message-delta") result.characters = event.text.length;

  return result;
}

const OwnedPid = Schema.Number.pipe(Schema.int(), Schema.positive());
const ProcessRecord = Schema.Struct({ pid: OwnedPid });

const CommandProcesses = Schema.Struct({
  provider: OwnedPid,
  shell: OwnedPid,
  command: OwnedPid,
  descendant: OwnedPid,
});

interface ProcessIdentity {
  pid: number;
  birth: string;
  command: string;
  state: string;
}

function notify() {
  for (const listener of listeners) listener();
}

async function waitEvent<T extends ConversationEvent>(
  predicate: (event: ConversationEvent) => event is T,
): Promise<T> {
  const pending = Promise.withResolvers<T>();
  const deadline = AbortSignal.timeout(15_000);
  function finish() {
    listeners.delete(check);
    deadline.removeEventListener("abort", expired);
  }

  function expired() {
    finish();
    pending.reject(
      new Error(
        `The controlled native Run did not reach its consumer state: ${JSON.stringify(
          published.map(eventDiagnostic),
        )}`,
      ),
    );
  }

  function check() {
    const found = published.find(predicate);

    if (found) {
      finish();
      pending.resolve(found);
    } else if (errors.length) {
      finish();
      pending.reject(new AggregateError(errors, "Conversation persistence failed."));
    }
  }

  listeners.add(check);
  deadline.addEventListener("abort", expired, { once: true });
  check();

  return pending.promise;
}

async function terminal(runId: string): Promise<Status> {
  const status = await waitEvent(
    (event): event is Status =>
      event.runId === runId &&
      event.type === "run-status" &&
      Object.hasOwn(terminalStatuses, event.status),
  );

  // Publication is inside the Run's final commit; let that same turn release its reservation.
  await new Promise<void>((resolve) => setImmediate(resolve));

  return status;
}

async function approval(runId: string): Promise<Approval> {
  return waitEvent(
    (event): event is Approval => event.runId === runId && event.type === "approval-requested",
  );
}

async function replay(threadId: string) {
  const first = await conversations!.replay(threadId);
  const events = [...first.events];
  let cursor = first.cursor;

  while (cursor < first.watermark) {
    const page = await conversations!.replay(threadId, cursor);
    events.push(...page.events.filter((event) => event.sequence <= first.watermark));
    cursor = page.cursor;
  }

  return { thread: first.thread, events, watermark: first.watermark };
}

function assistantText(events: readonly ConversationEvent[], runId: string) {
  const messages = new Set(
    events
      .filter(
        (event) =>
          event.runId === runId && event.type === "message-start" && event.role === "assistant",
      )
      .map((event) => {
        assert.equal(event.type, "message-start");

        return event.messageId;
      }),
  );

  return events
    .filter(
      (event): event is Extract<ConversationEvent, { type: "message-delta" }> =>
        event.runId === runId && event.type === "message-delta" && messages.has(event.messageId),
    )
    .map((event) => event.text)
    .join("");
}

async function waitFile(file: string): Promise<string> {
  const pending = Promise.withResolvers<string>();
  const deadline = AbortSignal.timeout(15_000);
  let finished = false;
  const watcher = watch(path.dirname(file), () => void check());
  function finish() {
    if (finished) return false;

    finished = true;
    watcher.close();
    deadline.removeEventListener("abort", expired);

    return true;
  }

  function expired() {
    if (finish()) pending.reject(new Error("An owned native process did not reach its gate."));
  }

  function check() {
    return runPromise(
      attempt(() => readFile(file, "utf8")).pipe(
        noneOnErrorCode("ENOENT"),
        Effect.match({
          onFailure: (cause) => {
            if (finish()) pending.reject(cause);
          },
          onSuccess: (content) => {
            if (Option.isSome(content) && finish()) pending.resolve(content.value);
          },
        }),
      ),
    );
  }

  deadline.addEventListener("abort", expired, { once: true });
  void check();

  return pending.promise;
}

async function absent(file: string) {
  const content = await runPromise(attempt(() => readFile(file)).pipe(noneOnErrorCode("ENOENT")));

  return Option.isNone(content);
}

async function processIdentity(pid: number): Promise<ProcessIdentity | undefined> {
  const result = await runPromise(
    attempt(() =>
      execute("/bin/ps", ["-p", String(pid), "-o", "pid=,stat=,lstart=,command="], {
        env: { PATH: "/usr/bin:/bin", LC_ALL: "C" },
        timeout: 5000,
      }),
    ).pipe(
      Effect.asSome,
      Effect.catchIf(
        (cause) => isSystemError(cause) && cause.code === 1,
        () => Effect.succeedNone,
      ),
    ),
  );

  if (Option.isNone(result)) return undefined;

  const match = /^\s*(\d+)\s+(\S+)\s+((?:\S+\s+){4}\S+)\s+(.+)$/u.exec(result.value.stdout.trim());

  if (!match) return undefined;

  return { pid: Number(match[1]), state: match[2]!, birth: match[3]!, command: match[4]! };
}

function alive(entry: ProcessIdentity | undefined) {
  return entry !== undefined && !/^[ZX]/u.test(entry.state);
}

function sameProcess(previous: ProcessIdentity, current: ProcessIdentity | undefined) {
  return (
    alive(current) && previous.birth === current!.birth && previous.command === current!.command
  );
}

const ownedProcesses = new Map<number, ProcessIdentity>();

const gate = (name: string) =>
  writeFile(path.join(root, "gates", name), "released\n", { mode: 0o600 });

const filename = path.join(root, "chef.sqlite");
const dataDirectory = path.join(root, "Chef's private data");

function manager(accounts: AgentAccountManager) {
  return new ConversationManager(database!, dataDirectory, accounts, {
    publish(event) {
      published.push(event);
      notify();
    },
    snapshotChanged: async () => undefined,
    reportError(cause) {
      errors.push(cause);
      notify();
    },
  });
}

async function send(thread: Thread, scenario: string, prompt: string, gated = false) {
  process.env.CHEF_CODEX_FIXTURE_SCENARIO = scenario;
  process.env.CHEF_CODEX_FIXTURE_GATED = gated ? "1" : "0";
  const boundary = (await replay(thread.id)).watermark;
  await conversations!.send({
    type: "send-message",
    threadId: thread.id,
    prompt,
    repositoryIds: [],
  });

  const started = await waitEvent(
    (event): event is Status =>
      event.threadId === thread.id &&
      event.sequence > boundary &&
      event.type === "run-status" &&
      event.status === "preparing",
  );

  return started.runId;
}

function privateAnswersAbsent(serialized: string) {
  assert.equal(serialized.includes(secret), false);
}

async function awaitNative() {
  const records = await runPromise(
    attempt(() => readdir(path.join(root, "processes"))).pipe(noneOnErrorCode("ENOENT")),
  );

  for (const name of Option.getOrElse(records, () => [])) {
    const record = Schema.decodeSync(Schema.parseJson(ProcessRecord))(
      await readFile(path.join(root, "processes", name), "utf8"),
    );

    const entry = await processIdentity(record.pid);

    if (entry?.command.includes(root)) ownedProcesses.set(entry.pid, entry);
  }

  const readyFile = path.join(root, "observations", "command-ready.json");

  if (!(await absent(readyFile))) {
    const pids = Schema.decodeSync(Schema.parseJson(CommandProcesses))(
      await readFile(readyFile, "utf8"),
    );

    for (const pid of Object.values(pids)) {
      const entry = await processIdentity(pid);

      if (entry?.command.includes(root)) ownedProcesses.set(pid, entry);
    }
  }

  for (const previous of ownedProcesses.values()) {
    if (sameProcess(previous, await processIdentity(previous.pid))) {
      await runPromise(
        Effect.try({
          try: () => process.kill(previous.pid, "SIGKILL"),
          catch: (cause) => cause,
        }).pipe(
          Effect.catchIf(
            (cause) => hasErrorCode(cause, "ESRCH"),
            () => Effect.succeed(false),
          ),
        ),
      );
    }
  }

  const deadline = AbortSignal.timeout(5000);

  for (const previous of ownedProcesses.values()) {
    while (sameProcess(previous, await processIdentity(previous.pid))) {
      deadline.throwIfAborted();
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
  }
}

async function productRegression() {
  for (const directory of [
    "bin",
    "home",
    "codex-home",
    "tmp",
    "gates",
    "observations",
    "processes",
  ])
    await mkdir(path.join(root, directory), { mode: 0o700 });

  await mkdir(dataDirectory, { mode: 0o700 });
  await writeFile(
    path.join(root, ".chef-codex-fixture-owner"),
    "chef-controlled-codex-owned-root-v1\n",
    { mode: 0o600 },
  );

  const executable = path.join(root, "bin", "codex");
  await copyFile(source, executable);
  await chmod(executable, 0o700);
  await symlink(process.execPath, path.join(root, "bin", "node"));
  await symlink(
    await realpath(path.resolve(path.dirname(source), "../../../../node_modules")),
    path.join(root, "node_modules"),
    "dir",
  );

  await writeFile(
    path.join(root, "codex-home", "selected-provider.json"),
    JSON.stringify({ provider: "chatgpt-paid" }),
    { mode: 0o600 },
  );

  for (const key of Object.keys(process.env)) delete process.env[key];
  Object.assign(process.env, {
    PATH: `${path.join(root, "bin")}${path.delimiter}/usr/bin${path.delimiter}/bin`,
    HOME: path.join(root, "home"),
    CODEX_HOME: path.join(root, "codex-home"),
    TMPDIR: path.join(root, "tmp"),
    CHEF_CODEX_FIXTURE_ROOT: root,
    CHEF_CODEX_FIXTURE_SCENARIO: "text",
    CHEF_CODEX_FIXTURE_GATED: "1",
    LC_ALL: "C",
  });

  process.chdir(root);
  database = await openDatabase(filename);
  let accounts = new AgentAccountManager(database, dataDirectory);
  const account = (await database.snapshot()).agentAccounts.find(
    (item) => item.harnessId === "codex" && item.configDirectory === null,
  );

  assert.ok(account, "The persisted installed-default Codex account must be usable.");
  const status = await accounts.status(account.id);
  assert.equal(status.available, true);
  assert.equal(status.authentication, "ready");
  assert.equal(status.authKind, "subscription");
  const checkout = path.join(root, "Repository's checkout");
  const gitEnvironment = {
    PATH: "/usr/bin:/bin",
    HOME: path.join(root, "home"),
    XDG_CONFIG_HOME: path.join(root, "git-config"),
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    LC_ALL: "C",
  };

  await mkdir(checkout, { mode: 0o700 });
  const git = (...args: string[]) =>
    execute(
      "git",
      [
        "-c",
        "core.hooksPath=/dev/null",
        "-c",
        "core.fsmonitor=false",
        "-c",
        "commit.gpgsign=false",
        "-C",
        checkout,
        ...args,
      ],
      { env: gitEnvironment, timeout: 5000 },
    );

  await git("init", "-b", "owned/native");
  await writeFile(path.join(checkout, "seed.txt"), "Committed native workspace input.\n", {
    mode: 0o600,
  });

  await git("add", "seed.txt");
  await git(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "commit",
    "-m",
    "Owned native checkout",
  );

  const projectId = await database.createProject("Native repository Project", [
    await inspectRepository(checkout),
  ]);

  const repository = (await database.snapshot()).projects
    .find((item) => item.id === projectId)
    ?.repositories.find((item) => item.repositoryPath === checkout);

  assert.ok(repository, "The owned Git checkout must be registered in this Project.");
  await writeFile(
    path.join(root, "metadata-plan.json"),
    JSON.stringify({
      name: "Authorize work in the selected Repository",
      repositories: [{ repositoryId: repository.id, branch: null }],
    }),
    { mode: 0o600 },
  );

  conversations = manager(accounts);
  const thread = await conversations.start({
    type: "start-conversation",
    projectId,
    agentAccountId: account.id,
    mode: "checkout",
    prompt: "Inspect this Project and choose its Repository for the authorized work.",
    repositoryIds: [],
  });

  const initial = await waitEvent(
    (event): event is Status =>
      event.threadId === thread.id && event.type === "run-status" && event.status === "preparing",
  );

  await waitFile(path.join(root, "observations", "text-streamed.json"));
  await waitEvent(
    (event): event is Extract<ConversationEvent, { type: "message-delta" }> =>
      event.runId === initial.runId &&
      event.type === "message-delta" &&
      assistantText(published, initial.runId) === "Hello \u{1F9D1}\u200D\u{1F373} — ",
  );

  const live = await replay(thread.id);
  assert.equal(live.thread.agentAccountId, account.id);
  assert.equal(live.thread.harnessId, "codex");
  assert.equal(live.thread.projectId, projectId);
  const workspace = live.thread.workspaces.find((item) => item.repositoryId === repository.id);
  assert.ok(workspace, "The native plan must acquire the Repository's actual Thread workspace.");
  assert.equal(workspace.workspacePath, await realpath(checkout));
  assert.equal(assistantText(live.events, initial.runId), "Hello \u{1F9D1}\u200D\u{1F373} — ");
  assert.equal(
    live.events.some(
      (event) =>
        event.runId === initial.runId &&
        event.type === "run-status" &&
        Object.hasOwn(terminalStatuses, event.status),
    ),
    false,
  );

  const session = await database.conversationSession(thread.id);
  assert.ok(session);
  assert.equal(session.cwd, workspace.workspacePath);
  await gate("text-finish");
  assert.equal((await terminal(initial.runId)).status, "completed");
  assert.equal(
    assistantText((await replay(thread.id)).events, initial.runId),
    "Hello \u{1F9D1}\u200D\u{1F373} — café\nDone.",
  );

  const activityRun = await send(thread, "activity", "Inspect the native tool activity.", true);
  await waitFile(path.join(root, "observations", "activity-started.json"));
  await waitEvent(
    (event): event is Extract<ConversationEvent, { type: "tool-activity" }> =>
      event.runId === activityRun &&
      event.type === "tool-activity" &&
      event.callId === "native-file" &&
      event.status === "running",
  );

  assert.ok(
    (await replay(thread.id)).events.some(
      (event) =>
        event.runId === activityRun &&
        event.type === "tool-activity" &&
        event.callId === "native-command" &&
        event.status === "running",
    ),
  );

  await gate("activity-finish");
  assert.equal((await terminal(activityRun)).status, "completed");
  const activity = (await replay(thread.id)).events;
  assert.ok(
    activity.some(
      (event) =>
        event.runId === activityRun &&
        event.type === "tool-activity" &&
        event.callId === "native-command" &&
        event.status === "completed",
    ),
  );

  assert.ok(
    activity.some(
      (event) =>
        event.runId === activityRun &&
        event.type === "tool-activity" &&
        event.callId === "native-file" &&
        event.status === "failed",
    ),
  );

  const deniedRun = await send(thread, "write", "Decline the proposed native file write.");
  const denied = await approval(deniedRun);
  assert.equal(await absent(path.join(workspace.workspacePath, "writes", "approved.txt")), true);
  await conversations.respond(thread.id, denied.approvalId, "deny");
  assert.equal((await terminal(deniedRun)).status, "completed");
  assert.equal(await absent(path.join(workspace.workspacePath, "writes", "approved.txt")), true);
  assert.ok(
    (await replay(thread.id)).events.some(
      (event) =>
        event.runId === deniedRun && event.type === "tool-activity" && event.status === "failed",
    ),
  );

  await assert.rejects(conversations.respond(thread.id, denied.approvalId, "allow"));

  const acceptedRun = await send(thread, "write", "Authorize the proposed native file write.");
  const accepted = await approval(acceptedRun);
  assert.equal(await absent(path.join(workspace.workspacePath, "writes", "approved.txt")), true);
  await conversations.respond(thread.id, accepted.approvalId, "allow");
  assert.equal((await terminal(acceptedRun)).status, "completed");
  assert.equal(
    await readFile(path.join(workspace.workspacePath, "writes", "approved.txt"), "utf8"),
    "Approved native write.\n",
  );

  assert.ok(
    (await replay(thread.id)).events.some(
      (event) =>
        event.runId === acceptedRun &&
        event.type === "tool-activity" &&
        event.status === "completed",
    ),
  );

  const processesBeforeWithdrawal = new Set(await readdir(path.join(root, "processes")));
  const withdrawnRun = await send(
    thread,
    "withdrawal",
    "Hold an owned write approval, then withdraw it natively.",
  );

  const withdrawn = await approval(withdrawnRun);
  const withdrawnEffect = path.join(workspace.workspacePath, "writes", "withdrawn.txt");
  assert.equal(await absent(withdrawnEffect), true);
  await gate("withdraw");
  await waitFile(path.join(root, "observations", "withdrawn.json"));
  const withdrawalDecision = await waitEvent(
    (event): event is Extract<ConversationEvent, { type: "approval-resolved" }> =>
      event.runId === withdrawnRun &&
      event.type === "approval-resolved" &&
      event.approvalId === withdrawn.approvalId,
  );

  assert.equal(withdrawalDecision.decision, "deny");
  const withdrawalRunning = await waitEvent(
    (event): event is Status =>
      event.runId === withdrawnRun &&
      event.sequence > withdrawalDecision.sequence &&
      event.type === "run-status" &&
      event.status === "running",
  );

  const withdrawalInterval = await replay(thread.id);

  for (const events of [published, withdrawalInterval.events])
    assert.deepEqual(
      events.filter(
        (event) =>
          event.runId === withdrawnRun &&
          event.type === "approval-resolved" &&
          event.approvalId === withdrawn.approvalId,
      ),
      [withdrawalDecision],
    );

  assert.equal(
    withdrawalInterval.events.findLast(
      (event): event is Status => event.runId === withdrawnRun && event.type === "run-status",
    )?.status,
    "running",
  );

  assert.equal(
    withdrawalInterval.events.some(
      (event) =>
        event.runId === withdrawnRun &&
        event.type === "run-status" &&
        Object.hasOwn(terminalStatuses, event.status),
    ),
    false,
  );

  let withdrawalProvider: ProcessIdentity | undefined;

  for (const name of await readdir(path.join(root, "processes"))) {
    if (processesBeforeWithdrawal.has(name)) continue;
    const record = Schema.decodeSync(Schema.parseJson(ProcessRecord))(
      await readFile(path.join(root, "processes", name), "utf8"),
    );

    const entry = await processIdentity(record.pid);

    if (alive(entry) && entry!.command.includes(root)) {
      withdrawalProvider = entry;
      ownedProcesses.set(entry!.pid, entry!);
    }
  }

  assert.ok(withdrawalProvider, "Native withdrawal must leave the actual gated provider alive.");
  await assert.rejects(conversations.respond(thread.id, withdrawn.approvalId, "allow"));
  assert.deepEqual(await replay(thread.id), withdrawalInterval);
  assert.equal(await absent(withdrawnEffect), true);
  assert.equal(
    sameProcess(withdrawalProvider, await processIdentity(withdrawalProvider.pid)),
    true,
  );

  await gate("withdrawal-finish");
  assert.equal((await terminal(withdrawnRun)).status, "completed");
  const withdrawalCompleted = await replay(thread.id);
  assert.deepEqual(
    withdrawalCompleted.events.filter(
      (event) =>
        event.runId === withdrawnRun &&
        event.type === "approval-resolved" &&
        event.approvalId === withdrawn.approvalId,
    ),
    [withdrawalDecision],
  );

  assert.equal(
    withdrawalCompleted.events.some(
      (event) =>
        event.runId === withdrawnRun &&
        event.sequence > withdrawalRunning.sequence &&
        event.type === "run-status" &&
        event.status === "awaiting-approval",
    ),
    false,
  );

  assert.equal(await absent(withdrawnEffect), true);

  const questionRun = await send(thread, "questions", "Authorize the private native operation.");
  const question = await approval(questionRun);
  const questionEffect = path.join(workspace.workspacePath, "writes", "question-authorized.txt");
  assert.equal(await absent(questionEffect), true);
  const awaitingQuestion = await replay(thread.id);
  const incompleteAnswers: ReadonlyArray<Readonly<Record<string, string>>> = [
    { toString: "blue", ["__proto__"]: secret },
    { constructor: "blue", toString: secret },
  ];

  for (const answers of incompleteAnswers) {
    await assert.rejects(
      conversations.respond(thread.id, question.approvalId, "allow", answers),
      (cause: unknown) => {
        assert.ok(cause instanceof Error);
        assert.equal(cause instanceof TypeError, false);
        privateAnswersAbsent(String(cause));

        return true;
      },
    );

    assert.deepEqual(await replay(thread.id), awaitingQuestion);
    assert.equal(await absent(questionEffect), true);
  }

  await conversations.respond(thread.id, question.approvalId, "allow", {
    constructor: "blue",
    ["__proto__"]: secret,
  });

  assert.equal((await terminal(questionRun)).status, "completed");
  assert.equal(await readFile(questionEffect, "utf8"), "Blue route authorized.\n");

  privateAnswersAbsent(JSON.stringify(published));
  privateAnswersAbsent(JSON.stringify(errors));
  privateAnswersAbsent(JSON.stringify(await replay(thread.id)));

  const rememberedRun = await send(thread, "remember", "Remember a native-only marker.");
  assert.equal((await terminal(rememberedRun)).status, "completed");
  const preserved = await replay(thread.id);
  const marker = assistantText(preserved.events, rememberedRun).slice("Stored marker: ".length);
  assert.deepEqual(await database.conversationSession(thread.id), session);
  await conversations.close();
  await database.close();
  database = undefined;
  database = await openDatabase(filename);
  accounts = new AgentAccountManager(database, dataDirectory);
  conversations = manager(accounts);
  await assert.rejects(conversations.respond(thread.id, withdrawn.approvalId, "allow"));
  assert.deepEqual(await replay(thread.id), preserved);
  assert.equal(await absent(withdrawnEffect), true);
  assert.deepEqual(await database.conversationSession(thread.id), session);
  const restored = (await database.snapshot()).agentAccounts.find((item) => item.id === account.id);
  assert.deepEqual(restored, account);
  const recalledRun = await send(thread, "recall", "Recall the saved native marker.");
  assert.equal((await terminal(recalledRun)).status, "completed");
  const recalled = await replay(thread.id);
  assert.equal(assistantText(recalled.events, recalledRun), `Recalled marker: ${marker}`);
  assert.deepEqual(recalled.thread, preserved.thread);
  assert.deepEqual(await database.conversationSession(thread.id), session);
  assert.deepEqual(
    recalled.events.filter((event) => event.sequence <= preserved.watermark),
    preserved.events,
  );

  privateAnswersAbsent(JSON.stringify(recalled));

  const beforeIncompatible = await replay(thread.id);
  const incompatibleRun = await send(
    thread,
    "incompatible",
    "Attempt this conversation with an incompatible native CLI.",
  );

  assert.equal((await terminal(incompatibleRun)).status, "failed");
  const incompatible = await replay(thread.id);
  assert.deepEqual(incompatible.thread, beforeIncompatible.thread);
  assert.deepEqual(await database.conversationSession(thread.id), session);
  assert.deepEqual(
    incompatible.events.filter((event) => event.sequence <= beforeIncompatible.watermark),
    beforeIncompatible.events,
  );

  assert.equal(assistantText(incompatible.events, incompatibleRun), "");
  const recoveryRun = await send(thread, "recall", "Recover the existing native conversation.");
  assert.equal((await terminal(recoveryRun)).status, "completed");
  assert.equal(
    assistantText((await replay(thread.id)).events, recoveryRun),
    `Recalled marker: ${marker}`,
  );

  await rm(path.join(root, "gates", "withdraw"));
  const approvalStoppedRun = await send(
    thread,
    "withdrawal",
    "Stop while the owned native write still needs a decision.",
  );

  const stoppedApproval = await approval(approvalStoppedRun);
  const approvalStopBoundary = (await replay(thread.id)).watermark;
  await conversations.cancel(thread.id);
  assert.equal((await terminal(approvalStoppedRun)).status, "cancelled");
  await assert.rejects(conversations.respond(thread.id, stoppedApproval.approvalId, "allow"));
  assert.equal(await absent(withdrawnEffect), true);
  const approvalStopped = await replay(thread.id);

  for (const events of [published, approvalStopped.events]) {
    assert.equal(
      events.some(
        (event) =>
          event.runId === approvalStoppedRun &&
          event.sequence > approvalStopBoundary &&
          event.type === "run-status" &&
          (event.status === "preparing" ||
            event.status === "running" ||
            event.status === "awaiting-approval"),
      ),
      false,
      "Stopping a pending native request must not resurrect an active Run state.",
    );

    assert.deepEqual(
      events.filter(
        (event) =>
          event.runId === approvalStoppedRun &&
          event.type === "approval-resolved" &&
          event.approvalId === stoppedApproval.approvalId,
      ),
      [],
      "Stopping a Run must not invent a user decision for its unresolved request.",
    );
  }

  const stoppedRun = await send(thread, "command", "Run an owned bounded command, then stop it.");
  const commandApproval = await approval(stoppedRun);
  await conversations.respond(thread.id, commandApproval.approvalId, "allow");
  const commandProcesses = Schema.decodeSync(Schema.parseJson(CommandProcesses))(
    await waitFile(path.join(root, "observations", "command-ready.json")),
  );

  for (const pid of Object.values(commandProcesses)) {
    const entry = await processIdentity(pid);
    assert.ok(alive(entry), "Every owned command process must be genuinely running before Stop.");
    assert.ok(entry!.command.includes(root));
    ownedProcesses.set(pid, entry!);
  }

  await waitEvent(
    (event): event is Extract<ConversationEvent, { type: "tool-activity" }> =>
      event.runId === stoppedRun &&
      event.type === "tool-activity" &&
      event.callId === "bounded-command" &&
      event.status === "running",
  );

  await conversations.cancel(thread.id);
  assert.equal((await terminal(stoppedRun)).status, "cancelled");

  for (const entry of ownedProcesses.values())
    assert.equal(
      sameProcess(entry, await processIdentity(entry.pid)),
      false,
      "Stop must terminate the real shell and its detached descendant.",
    );

  const stopped = await replay(thread.id);
  assert.equal(assistantText(stopped.events, stoppedRun), "");
  assert.deepEqual(stopped.thread, preserved.thread);
  assert.deepEqual(
    stopped.events
      .filter(
        (event): event is Extract<ConversationEvent, { type: "approval-resolved" }> =>
          event.runId === stoppedRun &&
          event.type === "approval-resolved" &&
          event.approvalId === commandApproval.approvalId,
      )
      .map((event) => event.decision),
    ["allow"],
    "Native resolution and Stop must not duplicate the user's command decision.",
  );

  await conversations.close();
  await database.close();
  database = undefined;
  database = await openDatabase(filename);
  conversations = manager(new AgentAccountManager(database, dataDirectory));
  const durable = await replay(thread.id);
  assert.deepEqual(durable, stopped);
  assert.ok(
    durable.events.some(
      (event) =>
        event.runId === stoppedRun && event.type === "run-status" && event.status === "cancelled",
    ),
  );

  assert.ok(
    durable.events.some(
      (event) =>
        event.runId === activityRun &&
        event.type === "tool-activity" &&
        event.callId === "native-file" &&
        event.status === "failed",
    ),
  );

  assert.deepEqual(await database.conversationSession(thread.id), session);
  privateAnswersAbsent(JSON.stringify(durable));
  privateAnswersAbsent(JSON.stringify(published));
  privateAnswersAbsent(JSON.stringify(errors));
  assert.deepEqual(errors, []);
  console.log(
    "Controlled native Codex conversation: real repository plan, streamed replay, tool outcomes, owned file approvals, native withdrawal, private questions, cold continuation, incompatibility and process-tree Stop passed.",
  );
}

await runPromise(
  Effect.acquireUseRelease(
    Effect.void,
    () => attempt(productRegression),
    (_resource, useExit) =>
      Effect.gen(function* () {
        // Every cleanup stage runs even if another fails; never remove a live native producer's root.
        const gates = yield* Effect.forEach(
          [
            "text-finish",
            "activity-finish",
            "withdraw",
            "withdrawal-finish",
            "command-finish",
            "command-exit",
            "descendant-exit",
          ],
          (name) => Effect.exit(attempt(() => gate(name))),
        );

        const managerClosed = yield* Effect.exit(attempt(async () => conversations?.close()));
        const nativeStopped = yield* Effect.exit(attempt(awaitNative));
        const databaseClosed = yield* Effect.exit(attempt(async () => database?.close()));

        for (const result of [...gates, managerClosed, nativeStopped, databaseClosed]) {
          if (Exit.isFailure(result)) return yield* Effect.failCause(result.cause);
        }

        process.chdir(originalCwd);
        yield* attempt(() => rm(root, { recursive: true, force: true }));
      }).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            process.chdir(originalCwd);

            for (const key of Object.keys(process.env)) delete process.env[key];
            Object.assign(process.env, originalEnvironment);
          }),
        ),
        Effect.catchAllCause((cause) =>
          Exit.isFailure(useExit) ? Effect.void : Effect.failCause(cause),
        ),
        Effect.orDie,
      ),
  ),
);
