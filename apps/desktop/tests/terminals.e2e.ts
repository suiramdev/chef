import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, readFile, readdir, rename, symlink, unlink, writeFile } from "node:fs/promises";
import { createConnection } from "node:net";
import path from "node:path";

import type { TerminalEvent, TerminalSession, Thread } from "@chef/domain";
import { decodeResponse, type Command, type Reply, type TerminalReplay } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import { Effect, Schema } from "effect";
import type { Page } from "playwright";
import WebSocket from "ws";

import { withDesktop } from "./desktop-fixture";
import { runEffect, runEffectSync } from "./effect-runner";

type Desktop = Parameters<Parameters<typeof withDesktop>[0]>[0];

type TerminalFixture = Desktop & {
  window: Page;
  environment: Record<string, string>;
  repository: string;
  thread: Thread;
  workspacePath: string;
  pidFiles: Set<string>;
};

test.skip(process.platform !== "linux", "Requires Linux process sessions and a real /bin/sh");

function quote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

async function snapshot(window: Page) {
  const reply = await request(window, { type: "snapshot" });

  if (reply.type !== "snapshot") throw new Error(`Expected snapshot, received ${reply.type}`);
  return reply.snapshot;
}

async function replay(window: Page, sessionId: string, after = 0, through?: number) {
  const reply = await request(window, { type: "attach-terminal", sessionId, after, through });

  if (reply.type !== "terminal-replay") throw new Error(`Expected replay, received ${reply.type}`);
  return reply.replay;
}

async function allEvents(window: Page, sessionId: string): Promise<TerminalEvent[]> {
  let page = await replay(window, sessionId);
  const events = [...page.events];
  const { watermark } = page;

  while (page.cursor < watermark) {
    const previous = page.cursor;
    page = await replay(window, sessionId, previous, watermark);

    expect(page.cursor, "Replay must advance to the fixed watermark").toBeGreaterThan(previous);

    events.push(...page.events);
  }

  return events;
}

function output(events: readonly TerminalEvent[]): string {
  return events.flatMap((event) => (event.type === "data" ? [event.data] : [])).join("");
}

async function input(window: Page, command: string): Promise<void> {
  const textbox = window.getByRole("textbox", { name: "Terminal input", exact: true });

  await expect(textbox).toBeEnabled();

  await textbox.focus();
  await textbox.pressSequentially(command);
  await window.keyboard.press("Enter");
}

async function visibleOutput(window: Page, value: string): Promise<void> {
  await expect(window.locator(".xterm-accessibility-tree")).toContainText(value);
}

function terminalView(window: Page) {
  return window.getByRole("region", { name: "Terminal", exact: true });
}

function stopButton(window: Page) {
  return terminalView(window).getByRole("button", { name: "Stop terminal", exact: true });
}

async function confirmStop(window: Page): Promise<void> {
  await stopButton(window).click();
  const dialog = window.getByRole("alertdialog", { name: "Stop terminal?", exact: true });
  await dialog.getByRole("button", { name: "Stop terminal", exact: true }).click();

  await expect(dialog).toBeHidden();
}

async function pressCloseTab(window: Page, title: string): Promise<void> {
  const close = window.getByRole("button", { name: `Close tab: ${title}`, exact: true });

  await close.focus();
  await close.press("Enter");
}

async function closeTerminalTab(window: Page, title: string) {
  await pressCloseTab(window, title);

  return window.getByRole("alertdialog", { name: "Close terminal?", exact: true });
}

async function sessionFor(window: Page, threadId: string): Promise<TerminalSession> {
  const sessions = (await snapshot(window)).sessions.filter(
    (item): item is TerminalSession => item.kind === "terminal" && item.threadId === threadId,
  );

  expect(sessions).toHaveLength(1);

  const session = sessions[0];

  if (!session) throw new Error("Expected one terminal Session");
  return session;
}

function processes() {
  return execFileSync("ps", ["-eo", "pid=,ppid=,pgid=,sid=,stat="], { encoding: "utf8" })
    .trim()
    .split("\n")
    .map((line) => {
      const [pid, parent, group, session, state = ""] = line.trim().split(/\s+/);

      return {
        pid: Number(pid),
        parent: Number(parent),
        group: Number(group),
        session: Number(session),
        state,
      };
    });
}

function running(pids: readonly number[]): number[] {
  return processes()
    .filter((entry) => pids.includes(entry.pid) && !entry.state.startsWith("Z"))
    .map((entry) => entry.pid);
}

async function recordedPids(filename: string): Promise<number[]> {
  const text = await readFile(filename, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return "";
    throw error;
  });

  return text
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((value) => {
      const pid = Number(value);

      if (!Number.isSafeInteger(pid) || pid <= 1 || pid === process.pid) {
        throw new Error("Unsafe fixture process id");
      }

      return pid;
    });
}

async function cleanupShells(pidFiles: Set<string>): Promise<void> {
  const roots = new Set((await Promise.all([...pidFiles].map(recordedPids))).flat());
  const inventory = processes();
  const owned = new Set(roots);

  for (const entry of inventory) {
    if (roots.has(entry.session)) owned.add(entry.pid);
  }

  let previous = -1;

  while (previous !== owned.size) {
    previous = owned.size;

    for (const entry of inventory) if (owned.has(entry.parent)) owned.add(entry.pid);
  }

  for (const pid of [...owned].reverse()) {
    runEffectSync(
      Effect.try({ try: () => process.kill(pid, "SIGKILL"), catch: (error) => error }).pipe(
        Effect.catchAll((error) =>
          Schema.is(Schema.Struct({ code: Schema.Literal("ESRCH") }))(error)
            ? Effect.void
            : Effect.fail(error),
        ),
      ),
    );
  }

  await expect
    .poll(() => running([...owned]), {
      message: "No fixture shell or descendant may survive cleanup",
    })
    .toEqual([]);
}

async function withTerminal(
  run: (fixture: TerminalFixture) => Promise<void>,
  options: { unavailableShell?: boolean; inheritedGitCheckout?: boolean } = {},
): Promise<void> {
  await withDesktop(async (desktop) => {
    const environment: Record<string, string> = {
      SHELL: options.unavailableShell ? path.join(desktop.directory, "missing-shell") : "/bin/sh",
      ENV: "/dev/null",
      BASH_ENV: "/dev/null",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_SYSTEM: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_COUNT: "0",
    };

    const gitEnvironment: NodeJS.ProcessEnv = { ...process.env, ...environment };

    for (const key of Object.keys(gitEnvironment)) {
      if (key.startsWith("GIT_") && !Object.hasOwn(environment, key)) delete gitEnvironment[key];
    }

    const repository = path.join(desktop.directory, "repository");
    const git = (...args: string[]) => execFileSync("git", args, { env: gitEnvironment });
    git("init", "--initial-branch=main", repository);
    await writeFile(path.join(repository, "README.txt"), "Committed main content\n");
    git("-C", repository, "add", "README.txt");
    git(
      "-C",
      repository,
      "-c",
      "user.name=Chef test",
      "-c",
      "user.email=test@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "-c",
      "core.hooksPath=/dev/null",
      "commit",
      "-m",
      "Fixture",
    );

    await writeFile(path.join(repository, "README.txt"), "Dirty main must survive\n");

    if (options.inheritedGitCheckout) {
      environment.GIT_DIR = path.join(repository, ".git");
      environment.GIT_WORK_TREE = repository;
    }

    let window = await desktop.launch(environment);
    const pidFiles = new Set<string>();
    const project = await request(window, {
      type: "create-project",
      name: "Terminal product",
      sources: [{ type: "local", path: repository }],
    });

    if (project.type !== "project-created") throw new Error("Could not create fixture Project");
    const attached = project.snapshot.projects.find((item) => item.id === project.projectId)
      ?.repositories[0];

    if (!attached) throw new Error("Could not attach fixture Repository");
    const threadId = randomUUID();
    const workspacePath = path.join(desktop.dataDirectory, "worktrees", threadId);
    await mkdir(path.dirname(workspacePath), { recursive: true });
    git("-C", repository, "worktree", "add", "-b", "feature/terminal", workspacePath);
    await desktop.close();
    await desktop.stopDaemon();
    execFileSync("node", [
      "--input-type=module",
      "-e",
      `
      import { DatabaseSync } from 'node:sqlite';
      const [filename, threadId, projectId, repositoryId, workspacePath] = process.argv.slice(1);
      const db = new DatabaseSync(filename);
      db.exec('BEGIN');
      db.prepare('INSERT INTO threads (id, project_id, name, mode, harness_id) VALUES (?, ?, ?, ?, NULL)')
        .run(threadId, projectId, 'Terminal work', 'worktree');
      db.prepare('INSERT INTO thread_workspaces (thread_id, project_id, repository_id, branch, workspace_path) VALUES (?, ?, ?, ?, ?)')
        .run(threadId, projectId, repositoryId, 'feature/terminal', workspacePath);
      db.exec('COMMIT');
      db.close();
    `,
      path.join(desktop.dataDirectory, "chef.sqlite"),
      threadId,
      project.projectId,
      attached.id,
      workspacePath,
    ]);

    window = await desktop.launch(environment);
    const thread = (await snapshot(window)).threads.find((item) => item.id === threadId);

    if (!thread) throw new Error("Expected the historical fixture Thread");
    const fixture = {
      ...desktop,
      window,
      environment,
      repository,
      thread,
      workspacePath,
      pidFiles,
    };

    await runEffect(
      Effect.tryPromise({
        try: async () => {
          await window.evaluate((id) => {
            location.hash = `/threads/${id}`;
          }, thread.id);

          await expect(
            window.getByRole("heading", { name: thread.name, exact: true, level: 1 }),
          ).toBeVisible();

          await window.getByRole("button", { name: "Add pane", exact: true }).click();
          await window.getByRole("button", { name: "Add Terminal tab", exact: true }).click();

          await run(fixture);
        },
        catch: (error) => error,
      }).pipe(
        Effect.ensuring(
          Effect.promise(async () => {
            if (!fixture.window.isClosed()) {
              await test.info().attach("terminal-desktop", {
                body: await fixture.window.screenshot(),
                contentType: "image/png",
              });

              const state = await snapshot(fixture.window);
              const sessions = state.sessions.filter((item) => item.threadId === thread.id);
              await test.info().attach("terminal-sessions", {
                body: JSON.stringify({ thread, sessions }, null, 2),
                contentType: "application/json",
              });
            }
          }),
        ),
        Effect.ensuring(Effect.promise(() => cleanupShells(pidFiles))),
      ),
    );
  });
}

async function openTerminal(fixture: TerminalFixture): Promise<TerminalSession> {
  await fixture.window.getByRole("button", { name: "Open terminal", exact: true }).click();

  await expect(stopButton(fixture.window)).toBeEnabled();

  const pidFile = path.join(fixture.workspacePath, ".chef-shell.pid");
  fixture.pidFiles.add(pidFile);
  await input(
    fixture.window,
    `printf '%s\\n' "$$" > ${quote(pidFile)}; stty -echo; printf '%s%s\\n' 'CHEF_' 'READY'`,
  );

  await visibleOutput(fixture.window, "CHEF_READY");
  const session = await sessionFor(fixture.window, fixture.thread.id);

  expect(session.status).toBe("running");

  return session;
}

async function returnToThread(fixture: TerminalFixture): Promise<void> {
  await fixture.window.evaluate((id) => {
    location.hash = `/threads/${id}`;
  }, fixture.thread.id);

  await expect(stopButton(fixture.window)).toBeEnabled();
}

async function socketRequest(dataDirectory: string, command: Command): Promise<Reply> {
  const ws = new WebSocket("ws://localhost/", {
    createConnection: () => createConnection(path.join(dataDirectory, "daemon.sock")),
  });

  const id = randomUUID();

  return runEffect(
    Effect.tryPromise({
      try: () =>
        new Promise<Reply>((resolve, reject) => {
          const deadline = AbortSignal.timeout(10_000);
          const abort = () => reject(new Error("Timed out waiting for the detached daemon"));
          deadline.addEventListener("abort", abort, { once: true });
          ws.once("error", reject);
          ws.once("close", () => {
            deadline.removeEventListener("abort", abort);
            reject(new Error("Daemon closed before its response"));
          });

          ws.on("message", (bytes) => {
            Effect.try({
              try: () => decodeResponse(JSON.parse(bytes.toString())),
              catch: (error) => error,
            }).pipe(
              Effect.match({
                onFailure: reject,
                onSuccess: (reply) => {
                  if (
                    reply.type !== "terminal-event" &&
                    reply.type !== "snapshot-changed" &&
                    reply.type !== "conversation-event" &&
                    reply.type !== "agent-account-login-changed" &&
                    reply.id === id
                  ) {
                    deadline.removeEventListener("abort", abort);
                    resolve(reply);
                  }
                },
              }),
              Effect.runSync,
            );
          });

          ws.once("open", () => ws.send(JSON.stringify({ id, command })));
        }),
      catch: (error) => error,
    }).pipe(Effect.ensuring(Effect.sync(() => ws.terminate()))),
  );
}

test("terminal runs in its worktree, preserves shell state through navigation and desktop closure, and replays detached output", async () => {
  await withTerminal(
    async (fixture) => {
      const session = await openTerminal(fixture);
      const { workspacePath } = fixture;
      await mkdir(path.join(workspacePath, "nested"));
      await input(
        fixture.window,
        "printf '%s%s\\n' 'CHEF_' \"PWD=$PWD\"; printf '%s%s\\n' 'CHEF_' \"GIT=$(git rev-parse --show-toplevel)\"; printf 'Thread-only edit\\n' > README.txt; export CHEF_TEST_STATE=still-here; cd nested",
      );

      await visibleOutput(fixture.window, `CHEF_PWD=${workspacePath}`);
      await visibleOutput(fixture.window, `CHEF_GIT=${workspacePath}`);
      await fixture.window.keyboard.press("Shift+Escape");

      await expect(stopButton(fixture.window)).toBeFocused();

      await expect
        .poll(() => readFile(path.join(workspacePath, "README.txt"), "utf8"))
        .toBe("Thread-only edit\n");

      expect(await readFile(path.join(fixture.repository, "README.txt"), "utf8")).toBe(
        "Dirty main must survive\n",
      );

      await fixture.window.evaluate(() => {
        location.hash = "/settings/projects";
      });

      await expect(
        fixture.window.getByRole("heading", { name: "Projects", exact: true, level: 1 }),
      ).toBeVisible();

      await returnToThread(fixture);
      await input(fixture.window, "printf '%s%s:%s\\n' 'CHEF_' \"$CHEF_TEST_STATE\" \"$PWD\"");
      await visibleOutput(fixture.window, `CHEF_still-here:${workspacePath}/nested`);
      const [shellPid] = await recordedPids(path.join(workspacePath, ".chef-shell.pid"));

      if (!shellPid) throw new Error("Expected shell PID");
      await fixture.close();

      expect(running([shellPid])).toEqual([shellPid]);

      const detached = await socketRequest(fixture.dataDirectory, {
        type: "terminal-input",
        sessionId: session.id,
        data: "printf '%s%s:%s:%s\\n' 'CHEF_' 'DETACHED' \"$CHEF_TEST_STATE\" \"$$\"\r",
      });

      expect(detached.type).toBe("terminal-ack");
      await expect
        .poll(async () => {
          const response = await socketRequest(fixture.dataDirectory, {
            type: "attach-terminal",
            sessionId: session.id,
            after: 0,
          });

          if (response.type !== "terminal-replay") throw new Error("Expected detached replay");
          return output(response.replay.events);
        })
        .toContain(`CHEF_DETACHED:still-here:${shellPid}`);

      fixture.window = await fixture.launch(fixture.environment);
      await returnToThread(fixture);
      await visibleOutput(fixture.window, `CHEF_PWD=${workspacePath}`);
      await visibleOutput(fixture.window, `CHEF_DETACHED:still-here:${shellPid}`);

      expect(await sessionFor(fixture.window, fixture.thread.id)).toEqual(session);

      await input(
        fixture.window,
        'printf \'%s%s:%s:%s\\n\' \'CHEF_\' "$CHEF_TEST_STATE" "$PWD" "$$"',
      );

      await visibleOutput(fixture.window, `CHEF_still-here:${workspacePath}/nested:${shellPid}`);
      await fixture.window.reload();
      await visibleOutput(fixture.window, `CHEF_DETACHED:still-here:${shellPid}`);

      expect((await snapshot(fixture.window)).sessions).toEqual([session]);
    },
    { inheritedGitCheckout: true },
  );
});

async function foregroundTree(fixture: TerminalFixture, command = ""): Promise<number[]> {
  const filename = path.join(fixture.workspacePath, ".chef-foreground.pids");
  const script = path.join(fixture.workspacePath, "foreground.sh");
  fixture.pidFiles.add(filename);
  await writeFile(
    script,
    `#!/bin/sh\nsleep 600 &\nchild=$!\nprintf '%s %s\\n' "$$" "$child" > ${quote(filename)}\n${command}\nwait "$child"\n`,
  );

  await input(fixture.window, `/bin/sh ${quote(script)}`);

  await expect.poll(() => recordedPids(filename)).toHaveLength(2);

  const children = await recordedPids(filename);
  const [shell] = await recordedPids(path.join(fixture.workspacePath, ".chef-shell.pid"));
  const inventory = processes();
  const shellGroup = inventory.find((entry) => entry.pid === shell)?.group;
  const foregroundGroup = inventory.find((entry) => entry.pid === children[0])?.group;

  if (!shellGroup || !foregroundGroup)
    throw new Error("Expected live shell and foreground process groups");

  expect(
    foregroundGroup,
    "The regression requires a foreground job outside the shell's process group",
  ).not.toBe(shellGroup);

  expect(running(children).sort()).toEqual([...children].sort());

  if (!shell) throw new Error("Expected shell PID");
  return [shell, ...children];
}

async function expectStopped(
  fixture: TerminalFixture,
  session: TerminalSession,
  pids: readonly number[],
): Promise<void> {
  await expect
    .poll(() => running(pids), {
      message: "Stop must kill the shell and foreground process tree",
    })
    .toEqual([]);

  await expect
    .poll(async () => (await replay(fixture.window, session.id)).session.status)
    .toBe("interrupted");

  const retained = await replay(fixture.window, session.id);

  expect(retained.session).toEqual({ ...session, status: "interrupted", exitCode: null });
  expect(output(retained.events)).toContain("CHEF_READY");
  expect(retained.events.at(-1)).toMatchObject({
    type: "exit",
    status: "interrupted",
    exitCode: null,
  });

  const rejected = await request(fixture.window, {
    type: "terminal-input",
    sessionId: session.id,
    data: "echo should-not-run\r",
  });

  expect(rejected).toMatchObject({
    type: "error",
    message: "This terminal is no longer running. Open a new terminal.",
  });
}

test("Stop terminal asks for confirmation, Cancel keeps the shell, and confirming kills the foreground job and its descendants, retains replay, and rejects further input", async () => {
  await withTerminal(async (fixture) => {
    const session = await openTerminal(fixture);
    const [shellPid] = await recordedPids(path.join(fixture.workspacePath, ".chef-shell.pid"));

    if (!shellPid) throw new Error("Expected shell PID");
    await stopButton(fixture.window).click();
    const dialog = fixture.window.getByRole("alertdialog", {
      name: "Stop terminal?",
      exact: true,
    });

    await expect(dialog.getByRole("button", { name: "Keep running", exact: true })).toHaveCount(0);

    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();

    await expect(dialog).toBeHidden();
    await expect(terminalView(fixture.window).getByRole("status")).toContainText("Running");

    await input(fixture.window, "printf '%s%s:%s\\n' 'CHEF_' 'AFTER_CANCEL' \"$$\"");
    await visibleOutput(fixture.window, `CHEF_AFTER_CANCEL:${shellPid}`);

    expect(running([shellPid])).toEqual([shellPid]);
    expect(await sessionFor(fixture.window, fixture.thread.id)).toEqual(session);

    const pids = await foregroundTree(fixture);
    await confirmStop(fixture.window);
    await expectStopped(fixture, session, pids);

    await expect(
      fixture.window.getByRole("button", { name: "Open new terminal", exact: true }),
    ).toBeEnabled();

    await expect(terminalView(fixture.window).getByRole("status")).toContainText("Interrupted");
    await expect(stopButton(fixture.window)).toHaveCount(0);
  });
});

test("closing a running terminal tab asks first; Cancel keeps the tab and Keep running detaches a shell that Saved terminals restores with its output", async () => {
  await withTerminal(async (fixture) => {
    const session = await openTerminal(fixture);
    const [shellPid] = await recordedPids(path.join(fixture.workspacePath, ".chef-shell.pid"));

    if (!shellPid) throw new Error("Expected shell PID");
    await input(
      fixture.window,
      "export CHEF_TEST_STATE=kept; printf '%s%s\\n' 'CHEF_' 'BEFORE_CLOSE'",
    );

    await visibleOutput(fixture.window, "CHEF_BEFORE_CLOSE");
    const tab = fixture.window.getByRole("tab", { name: "Terminal 1", exact: true });
    let dialog = await closeTerminalTab(fixture.window, "Terminal 1");

    await expect(dialog).toBeVisible();

    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();

    await expect(dialog).toBeHidden();
    await expect(tab).toBeVisible();
    await expect(terminalView(fixture.window).getByRole("status")).toContainText("Running");

    dialog = await closeTerminalTab(fixture.window, "Terminal 1");
    await dialog.getByRole("button", { name: "Keep running", exact: true }).click();

    await expect(dialog).toBeHidden();
    await expect(tab).toHaveCount(0);
    await expect(terminalView(fixture.window)).toHaveCount(0);

    expect(running([shellPid])).toEqual([shellPid]);
    expect(await sessionFor(fixture.window, fixture.thread.id)).toEqual(session);

    const detached = await request(fixture.window, {
      type: "terminal-input",
      sessionId: session.id,
      data: "printf '%s%s:%s\\n' 'CHEF_' 'WHILE_DETACHED' \"$CHEF_TEST_STATE\"\r",
    });

    expect(detached.type).toBe("terminal-ack");

    const state = await snapshot(fixture.window);
    const repositoryName = state.projects
      .flatMap((project) => project.repositories)
      .find((repository) => repository.id === session.repositoryId)?.name;

    if (!repositoryName) throw new Error("Expected the terminal's Repository");
    await fixture.window.getByRole("button", { name: "Add Terminal tab", exact: true }).click();
    const actions = "Pane actions for Terminal 2";
    await fixture.window.getByRole("button", { name: actions, exact: true }).click();
    await fixture.window
      .getByRole("menu", { name: actions, exact: true })
      .getByRole("menuitem", { name: "Saved terminals", exact: true })
      .click();

    await fixture.window
      .getByRole("menuitem")
      .filter({ hasText: repositoryName })
      .filter({ hasText: "Running" })
      .click();

    await expect(tab).toBeVisible();
    await expect(tab).toHaveAttribute("aria-selected", "true");

    await visibleOutput(fixture.window, "CHEF_BEFORE_CLOSE");
    await visibleOutput(fixture.window, "CHEF_WHILE_DETACHED:kept");

    await input(
      fixture.window,
      "printf '%s%s:%s:%s\\n' 'CHEF_' 'RESTORED' \"$CHEF_TEST_STATE\" \"$$\"",
    );

    await visibleOutput(fixture.window, `CHEF_RESTORED:kept:${shellPid}`);

    expect(await sessionFor(fixture.window, fixture.thread.id)).toEqual(session);
  });
});

test("Stop terminal in the close-tab dialog kills the shell's process tree and closes the tab", async () => {
  await withTerminal(async (fixture) => {
    const session = await openTerminal(fixture);
    const pids = await foregroundTree(fixture);
    const dialog = await closeTerminalTab(fixture.window, "Terminal 1");

    await expect(dialog.getByRole("button", { name: "Keep running", exact: true })).toBeVisible();

    await dialog.getByRole("button", { name: "Stop terminal", exact: true }).click();

    await expect(dialog).toBeHidden();
    await expect(fixture.window.getByRole("tab", { name: "Terminal 1", exact: true })).toHaveCount(
      0,
    );

    await expectStopped(fixture, session, pids);
  });
});

test("closing exited and session-less terminal tabs closes them without a confirmation", async () => {
  await withTerminal(async (fixture) => {
    const session = await openTerminal(fixture);
    await input(fixture.window, "exit 0");
    const exited = { ...session, status: "exited", exitCode: 0 };

    await expect.poll(() => sessionFor(fixture.window, fixture.thread.id)).toEqual(exited);

    await fixture.window.reload();

    await expect(terminalView(fixture.window).getByRole("status")).toContainText("Exited (code 0)");

    await pressCloseTab(fixture.window, "Terminal 1");

    await expect(fixture.window.getByRole("tab", { name: "Terminal 1", exact: true })).toHaveCount(
      0,
    );

    await expect(fixture.window.getByRole("alertdialog")).toHaveCount(0);

    await fixture.window.getByRole("button", { name: "Add Terminal tab", exact: true }).click();

    await expect(
      fixture.window.getByRole("button", { name: "Open terminal", exact: true }),
    ).toBeEnabled();

    await pressCloseTab(fixture.window, "Terminal 2");

    await expect(fixture.window.getByRole("tab", { name: "Terminal 2", exact: true })).toHaveCount(
      0,
    );

    await expect(fixture.window.getByRole("alertdialog")).toHaveCount(0);
    expect((await snapshot(fixture.window)).sessions).toEqual([exited]);
  });
});

test("daemon shutdown terminates the foreground tree and restart retains an interrupted Session without silently opening a shell", async () => {
  await withTerminal(async (fixture) => {
    const session = await openTerminal(fixture);
    const pids = await foregroundTree(fixture);
    await fixture.close();
    await fixture.stopDaemon();

    await expect.poll(() => running(pids)).toEqual([]);

    fixture.window = await fixture.launch(fixture.environment);
    await fixture.window.evaluate((id) => {
      location.hash = `/threads/${id}`;
    }, fixture.thread.id);

    await expect(
      fixture.window.getByRole("button", { name: "Open new terminal", exact: true }),
    ).toBeEnabled();

    await expect(terminalView(fixture.window).getByRole("status")).toContainText("Interrupted");

    await expect(stopButton(fixture.window)).toHaveCount(0);

    await visibleOutput(fixture.window, "CHEF_READY");

    expect(await sessionFor(fixture.window, fixture.thread.id)).toEqual({
      ...session,
      status: "interrupted",
      exitCode: null,
    });

    await fixture.window.getByRole("button", { name: "Open new terminal", exact: true }).click();
    await input(
      fixture.window,
      `printf '%s\\n' "$$" > ${quote(path.join(fixture.workspacePath, ".chef-shell.pid"))}; printf '%s%s\\n' 'CHEF_' 'NEW_EXECUTION'`,
    );

    await visibleOutput(fixture.window, "CHEF_NEW_EXECUTION");
    const sessions = (await snapshot(fixture.window)).sessions.filter(
      (item): item is TerminalSession => item.kind === "terminal",
    );

    expect(sessions).toHaveLength(2);

    const replacement = sessions.find((item) => item.status === "running");

    if (!replacement) throw new Error("Expected a replacement live shell");

    expect(replacement.id).not.toBe(session.id);
    expect(replacement.executionId).not.toBe(session.executionId);
    expect(sessions.find((item) => item.id === session.id)).toEqual({
      ...session,
      status: "interrupted",
      exitCode: null,
    });
  });
});

test("a killed daemon recovers stale running Sessions as interrupted exactly once and preserves committed terminal output", async () => {
  await withTerminal(async (fixture) => {
    const session = await openTerminal(fixture);
    const pids = await foregroundTree(fixture);
    const persisted = await allEvents(fixture.window, session.id);
    const daemonPid = Number(
      await readFile(path.join(fixture.dataDirectory, "daemon.lock"), "utf8"),
    );

    if (!Number.isSafeInteger(daemonPid) || daemonPid <= 1 || daemonPid === process.pid) {
      throw new Error("Invalid fixture daemon PID");
    }

    await fixture.close();
    process.kill(daemonPid, "SIGKILL");

    await expect.poll(() => running([daemonPid])).toEqual([]);

    await cleanupShells(fixture.pidFiles);

    expect(running(pids)).toEqual([]);

    fixture.window = await fixture.launch(fixture.environment);
    await fixture.window.evaluate((id) => {
      location.hash = `/threads/${id}`;
    }, fixture.thread.id);

    await expect(terminalView(fixture.window).getByRole("status")).toContainText("Interrupted");

    await expect(
      fixture.window.getByRole("button", { name: "Open new terminal", exact: true }),
    ).toBeEnabled();

    await visibleOutput(fixture.window, "CHEF_READY");

    expect(await sessionFor(fixture.window, fixture.thread.id)).toEqual({
      ...session,
      status: "interrupted",
      exitCode: null,
    });

    const recovered = await allEvents(fixture.window, session.id);

    expect(recovered.slice(0, persisted.length)).toEqual(persisted);
    expect(recovered.filter((event) => event.type === "exit")).toEqual([
      {
        sessionId: session.id,
        executionId: session.executionId,
        sequence: recovered.length,
        type: "exit",
        status: "interrupted",
        exitCode: null,
      },
    ]);

    await fixture.close();
    await fixture.stopDaemon();
    fixture.window = await fixture.launch(fixture.environment);

    expect(await allEvents(fixture.window, session.id)).toEqual(recovered);
    expect((await snapshot(fixture.window)).sessions).toEqual([
      { ...session, status: "interrupted", exitCode: null },
    ]);
  });
});

for (const failure of [
  {
    name: "missing shell executable",
    unavailableShell: true,
    message: "Couldn't start the terminal shell. Check your shell configuration and try again.",
  },
  {
    name: "unavailable Thread workspace",
    unavailableShell: false,
    message: "This Thread's workspace is unavailable. Restore it before opening a terminal.",
  },
]) {
  test(`${failure.name} surfaces a safe error without a fake running Session`, async () => {
    await withTerminal(
      async (fixture) => {
        const moved = path.join(fixture.directory, "temporarily-unavailable-workspace");

        if (!failure.unavailableShell) await rename(fixture.workspacePath, moved);
        await runEffect(
          Effect.tryPromise({
            try: async () => {
              await fixture.window
                .getByRole("button", { name: "Open terminal", exact: true })
                .click();

              await expect(
                fixture.window
                  .getByRole("region", { name: "Terminal 1 pane", exact: true })
                  .getByRole("alert"),
              ).toHaveText(failure.message);

              expect((await snapshot(fixture.window)).sessions).toEqual([]);
              await expect(
                fixture.window.getByRole("button", { name: "Open terminal", exact: true }),
              ).toBeEnabled();

              await fixture.window.reload();

              await expect(
                fixture.window.getByRole("button", { name: "Open terminal", exact: true }),
              ).toBeEnabled();

              expect((await snapshot(fixture.window)).sessions).toEqual([]);
            },
            catch: (error) => error,
          }).pipe(
            Effect.ensuring(
              Effect.promise(async () => {
                if (!failure.unavailableShell) await rename(moved, fixture.workspacePath);
              }),
            ),
          ),
        );
      },
      { unavailableShell: failure.unavailableShell },
    );
  });
}

test("a stored worktree redirected to the primary checkout is rejected without a Session or primary-checkout writes", async () => {
  await withTerminal(async (fixture) => {
    const moved = path.join(fixture.directory, "original-thread-workspace");
    const originalContent = await readFile(path.join(fixture.repository, "README.txt"));
    const originalEntries = (await readdir(fixture.repository)).sort();
    await rename(fixture.workspacePath, moved);
    let linked = false;

    await runEffect(
      Effect.tryPromise({
        try: async () => {
          await symlink(fixture.repository, fixture.workspacePath, "dir");
          linked = true;
          await fixture.window.getByRole("button", { name: "Open terminal", exact: true }).click();

          await expect(
            fixture.window
              .getByRole("region", { name: "Terminal 1 pane", exact: true })
              .getByRole("alert"),
          ).toHaveText(
            "This Thread's workspace is unavailable. Restore it before opening a terminal.",
          );

          expect((await snapshot(fixture.window)).sessions).toEqual([]);
          expect(await readFile(path.join(fixture.repository, "README.txt"))).toEqual(
            originalContent,
          );

          expect((await readdir(fixture.repository)).sort()).toEqual(originalEntries);

          await fixture.window.reload();

          await expect(
            fixture.window.getByRole("button", { name: "Open terminal", exact: true }),
          ).toBeEnabled();

          expect((await snapshot(fixture.window)).sessions).toEqual([]);
        },
        catch: (error) => error,
      }).pipe(
        Effect.ensuring(
          Effect.promise(async () => {
            if (linked) await unlink(fixture.workspacePath);
          }),
        ),
        Effect.ensuring(Effect.promise(() => rename(moved, fixture.workspacePath))),
      ),
    );
  });
});

test("resize changes the real PTY dimensions and a natural shell exit preserves its exit code and final output", async () => {
  await withTerminal(async (fixture) => {
    const session = await openTerminal(fixture);
    await fixture.window.evaluate(() => {
      location.hash = "/settings/projects";
    });

    await expect(
      fixture.window.getByRole("heading", { name: "Projects", exact: true, level: 1 }),
    ).toBeVisible();

    for (const [rows, cols] of [
      [19, 73],
      [31, 101],
    ] as const) {
      const resized = await request(fixture.window, {
        type: "terminal-resize",
        sessionId: session.id,
        rows,
        cols,
      });

      expect(resized.type).toBe("terminal-ack");

      await request(fixture.window, {
        type: "terminal-input",
        sessionId: session.id,
        data: `printf 'SIZE_%s\\n' "$(stty size)"\r`,
      });

      await expect
        .poll(async () => output(await allEvents(fixture.window, session.id)))
        .toContain(`SIZE_${rows} ${cols}`);
    }

    const backgroundPids = path.join(fixture.workspacePath, ".chef-background.pids");
    const backgroundScript = path.join(fixture.workspacePath, "background.sh");
    fixture.pidFiles.add(backgroundPids);
    await writeFile(
      backgroundScript,
      `#!/bin/sh\ntrap '' HUP\nsleep 600 &\nchild=$!\nprintf '%s %s\\n' "$$" "$child" > ${quote(backgroundPids)}\nwait "$child"\n`,
    );

    await request(fixture.window, {
      type: "terminal-input",
      sessionId: session.id,
      data: `/bin/sh ${quote(backgroundScript)} &\r`,
    });

    await expect.poll(() => recordedPids(backgroundPids)).toHaveLength(2);

    const children = await recordedPids(backgroundPids);

    expect(running(children).sort()).toEqual([...children].sort());

    await request(fixture.window, {
      type: "terminal-input",
      sessionId: session.id,
      data: "printf '%s%s\\n' 'CHEF_' 'FINAL_OUTPUT'; exit 23\r",
    });

    await expect
      .poll(async () => (await replay(fixture.window, session.id)).session.status)
      .toBe("exited");

    await expect
      .poll(() => running(children), {
        message: "Natural shell exit must also kill background descendants that ignore SIGHUP",
      })
      .toEqual([]);

    const events = await allEvents(fixture.window, session.id);

    expect(output(events)).toContain("CHEF_FINAL_OUTPUT");
    expect(events.at(-1)).toMatchObject({ type: "exit", status: "exited", exitCode: 23 });

    await fixture.window.evaluate((id) => {
      location.hash = `/threads/${id}`;
    }, fixture.thread.id);

    await visibleOutput(fixture.window, "CHEF_FINAL_OUTPUT");

    await expect(terminalView(fixture.window).getByRole("status")).toContainText(
      "Exited (code 23)",
    );

    await expect(
      fixture.window.getByRole("button", { name: "Open new terminal", exact: true }),
    ).toBeEnabled();
  });
});

test("large real shell output replays completely across bounded pages with a stable watermark and no duplicate sequence", async () => {
  test.setTimeout(120_000);
  await withTerminal(async (fixture) => {
    const session = await openTerminal(fixture);
    await fixture.window.evaluate(() => {
      location.hash = "/settings/projects";
    });

    await expect(
      fixture.window.getByRole("heading", { name: "Projects", exact: true, level: 1 }),
    ).toBeVisible();

    const before = (await replay(fixture.window, session.id)).watermark;
    const bytes = 270 * 16384;
    const sent = await request(fixture.window, {
      type: "terminal-input",
      sessionId: session.id,
      data: "printf 'BULK_BEGIN\\n'; dd if=/dev/zero bs=16384 count=270 2>/dev/null | tr '\\000' x; printf '\\nBULK_END\\n'\r",
    });

    expect(sent.type).toBe("terminal-ack");

    const collected: TerminalEvent[] = [];
    let cursor = before;

    await expect
      .poll(
        async () => {
          const page = await replay(fixture.window, session.id, cursor);
          collected.push(...page.events);
          cursor = page.cursor;

          return output(collected).includes("BULK_END");
        },
        { timeout: 60_000, message: "All large-output data must become durably replayable" },
      )
      .toBe(true);

    const first = await replay(fixture.window, session.id, before);

    expect(first.events).toHaveLength(256);
    expect(first.cursor).toBeLessThan(first.watermark);

    await request(fixture.window, {
      type: "terminal-input",
      sessionId: session.id,
      data: "printf 'AFTER_WATERMARK\\n'\r",
    });

    const pages: TerminalReplay[] = [first];
    let page = first;

    while (page.cursor < first.watermark) {
      const previous = page.cursor;
      page = await replay(fixture.window, session.id, previous, first.watermark);

      expect(page.watermark).toBe(first.watermark);
      expect(page.cursor).toBeGreaterThan(previous);
      expect(page.events.length).toBeLessThanOrEqual(256);

      pages.push(page);
    }

    const events = pages.flatMap((item) => item.events);

    expect(events.map((event) => event.sequence)).toEqual(
      Array.from({ length: first.watermark - before }, (_, index) => before + index + 1),
    );

    for (const event of events) {
      expect(event.sessionId).toBe(session.id);
      expect(event.executionId).toBe(session.executionId);
    }

    const transcript = output(events);

    expect(transcript).toContain(`BULK_BEGIN\r\n${"x".repeat(bytes)}\r\nBULK_END\r\n`);
    expect(transcript).not.toContain("AFTER_WATERMARK");
    await expect
      .poll(async () => output((await replay(fixture.window, session.id, first.watermark)).events))
      .toContain("AFTER_WATERMARK");

    await test.info().attach("terminal-replay-pages", {
      body: JSON.stringify(
        {
          bytes,
          sessionId: session.id,
          pages: pages.map((item) => ({
            cursor: item.cursor,
            watermark: item.watermark,
            events: item.events.length,
          })),
        },
        null,
        2,
      ),
      contentType: "application/json",
    });
  });
});

test("a large control-character paste preserves every PTY byte without disconnecting the terminal", async () => {
  await withTerminal(async (fixture) => {
    const session = await openTerminal(fixture);
    const filename = path.join(fixture.workspacePath, "pasted-control-bytes");
    const byteCount = 20_000;
    await input(
      fixture.window,
      `stty raw -echo; printf '\\033[?2004l%s%s\\n' 'CHEF_' 'PASTE_READY'; dd bs=1 count=${byteCount} of=${quote(filename)} 2>/dev/null; stty sane; printf '\\n%s%s\\n' 'CHEF_' 'PASTE_DONE'`,
    );

    await visibleOutput(fixture.window, "CHEF_PASTE_READY");
    await fixture.window
      .getByRole("textbox", { name: "Terminal input", exact: true })
      .evaluate((element, count) => {
        const clipboardData = new DataTransfer();
        clipboardData.setData("text/plain", "\u0001".repeat(count));
        element.dispatchEvent(
          new ClipboardEvent("paste", {
            clipboardData,
            bubbles: true,
            cancelable: true,
          }),
        );
      }, byteCount);

    await visibleOutput(fixture.window, "CHEF_PASTE_DONE");

    expect(await readFile(filename)).toEqual(Buffer.alloc(byteCount, 1));
    expect(await sessionFor(fixture.window, fixture.thread.id)).toEqual(session);

    await input(fixture.window, "printf '%s%s\\n' 'CHEF_' 'AFTER_PASTE'");
    await visibleOutput(fixture.window, "CHEF_AFTER_PASTE");
  });
});

test("a real SQLite write lock stops the terminal with an explicit history failure and restart repairs its durable status once", async () => {
  test.setTimeout(90_000);
  await withTerminal(async (fixture) => {
    const session = await openTerminal(fixture);
    const pids = await foregroundTree(
      fixture,
      "read -r trigger; printf '%s%s\\n' 'CHEF_' 'UNSAVED_OUTPUT'",
    );

    const committed = await allEvents(fixture.window, session.id);
    const lock = spawn(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `
        import { DatabaseSync } from 'node:sqlite';
        const db = new DatabaseSync(process.argv[1]);
        db.exec('PRAGMA busy_timeout=10000');
        db.exec('BEGIN IMMEDIATE');
        process.once('message', () => {
          db.exec('ROLLBACK');
          db.close();
          process.disconnect();
        });
        process.send('locked');
      `,
        path.join(fixture.dataDirectory, "chef.sqlite"),
      ],
      {
        stdio: ["ignore", "ignore", "pipe", "ipc"],
        timeout: 45_000,
        killSignal: "SIGKILL",
      },
    );

    const locked = once(lock, "message");
    const exited = once(lock, "exit");
    const failure =
      "The terminal has stopped, but its saved history may be incomplete. Check local storage before opening another terminal.";

    let diagnostics = "";
    lock.stderr?.on("data", (chunk: Buffer) => {
      diagnostics += chunk.toString();
    });

    await runEffect(
      Effect.tryPromise({
        try: async () => {
          const ready = await Promise.race([
            locked.then(([message]) => message),
            exited.then(([code, signal]) => {
              throw new Error(
                `SQLite lock fixture exited before acquiring its lock (${code}, ${signal}): ${diagnostics}`,
              );
            }),
          ]);

          expect(ready).toBe("locked");

          await request(fixture.window, {
            type: "terminal-input",
            sessionId: session.id,
            data: "\r",
          });

          await expect
            .poll(() => running(pids), {
              timeout: 30_000,
              message:
                "A durable-write failure must terminate the actual shell and all descendants",
            })
            .toEqual([]);

          const terminal = fixture.window.getByRole("region", { name: "Terminal", exact: true });

          await expect(terminal.getByRole("alert")).toHaveText(failure, { timeout: 30_000 });
          await expect(terminal.getByRole("status")).toContainText("Interrupted");

          const stopped = { ...session, status: "interrupted", exitCode: null, failure };

          expect(await sessionFor(fixture.window, fixture.thread.id)).toEqual(stopped);

          const retained = await replay(fixture.window, session.id);
          const events = await allEvents(fixture.window, session.id);

          expect(retained.session).toEqual(stopped);
          expect(events.slice(0, committed.length)).toEqual(committed);
          expect(output(events)).not.toContain("CHEF_UNSAVED_OUTPUT");
          expect(events.filter((event) => event.type === "exit")).toEqual([]);

          await test.info().attach("terminal-persistence-failure", {
            body: JSON.stringify({ session: retained.session, events }, null, 2),
            contentType: "application/json",
          });
        },
        catch: (error) => error,
      }).pipe(
        Effect.ensuring(
          Effect.promise(async () => {
            if (lock.connected) lock.send("release");
            else if (lock.exitCode === null && lock.signalCode === null) lock.kill("SIGKILL");

            await exited;
          }),
        ),
      ),
    );

    await fixture.close();
    await fixture.stopDaemon();
    fixture.window = await fixture.launch(fixture.environment);
    const recovered = await allEvents(fixture.window, session.id);

    expect(await sessionFor(fixture.window, fixture.thread.id)).toEqual({
      ...session,
      status: "interrupted",
      exitCode: null,
    });

    expect(recovered.slice(0, committed.length)).toEqual(committed);
    expect(output(recovered)).not.toContain("CHEF_UNSAVED_OUTPUT");
    expect(recovered.filter((event) => event.type === "exit")).toEqual([
      {
        sessionId: session.id,
        executionId: session.executionId,
        sequence: recovered.length,
        type: "exit",
        status: "interrupted",
        exitCode: null,
      },
    ]);

    await fixture.close();
    await fixture.stopDaemon();
    fixture.window = await fixture.launch(fixture.environment);

    expect(await allEvents(fixture.window, session.id)).toEqual(recovered);
  });
});
