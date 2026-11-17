import { execFileSync, spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  access,
  mkdir,
  readFile,
  readdir,
  realpath,
  rename,
  rmdir,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

import type {
  ThreadEvent,
  DiffSession,
  Project,
  TerminalSession,
  MissionLayout,
} from "@chef/domain";
import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import { Effect, Exit, Schema } from "effect";
import type { Locator, Page } from "playwright";

import {
  expectNoPaneScrollAbove,
  expectReachableWithoutScrolling,
  setApprovalMode,
  withDesktop,
} from "./desktop-fixture";
import { runEffect } from "./effect-runner";
import { legacyNamesScript } from "./legacy-names";
import { fixtureGenerations, fixtureReply, piAccount, withPiDesktop } from "./pi-fixture";
import {
  failAfterPartial,
  failBeforeStream,
  firstUserText,
  isResumed,
  lastToolResult,
  messageText,
  stepOf,
  steps,
  submit,
  toolResults,
  type PiMatch,
  type PiModelRequest,
  type PiModelServer,
  type PiScript,
  type PiToolCall,
  type PiTurn,
} from "./pi-model-server";

function git(repository: string, ...args: string[]) {
  return execFileSync("git", ["-C", repository, ...args], {
    encoding: "utf8",
    env: {
      ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))),
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_SYSTEM: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
    },
  }).trim();
}

function commit(repository: string, message: string) {
  git(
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
    message,
  );
}

async function commitFixture(repository: string, content = "Committed content\n") {
  await mkdir(repository, { recursive: true });
  git(repository, "init", "--initial-branch=main");
  await writeFile(path.join(repository, "README.txt"), content);
  git(repository, "add", "README.txt");
  commit(repository, "Fixture");
}

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

async function snapshot(window: Page) {
  const reply = await request(window, { type: "snapshot" });

  if (reply.type !== "snapshot") throw new Error("Expected snapshot");
  return reply.snapshot;
}

async function project(window: Page, repositories: string[]): Promise<Project> {
  const reply = await request(window, {
    type: "create-project",
    name: "Product",
    sources: repositories.map((repository) => ({ type: "local", path: repository })),
  });

  if (reply.type !== "project-created") throw new Error("Expected Project creation");
  const created = reply.snapshot.projects.find((item) => item.id === reply.projectId);

  if (!created) throw new Error("Expected registered Project");
  return created;
}

async function events(
  window: Page,
  missionId: string,
  threadId = missionId,
): Promise<ThreadEvent[]> {
  const collected: ThreadEvent[] = [];
  let cursor = 0;

  for (;;) {
    const reply = await request(window, {
      type: "thread",
      missionId,
      threadId,
      after: cursor,
    });

    if (reply.type !== "thread-state") throw new Error("Expected thread replay");

    expect(reply.events.length).toBeLessThanOrEqual(128);

    collected.push(...reply.events);

    if (reply.cursor >= reply.watermark) return collected;

    expect(reply.cursor).toBeGreaterThan(cursor);

    cursor = reply.cursor;
  }
}

async function finished(window: Page, missionId: string, status = "completed", threadId?: string) {
  await expect
    .poll(
      async () =>
        (await events(window, missionId, threadId))
          .filter((event) => event.type === "run-status")
          .at(-1)?.status,
      { timeout: 20000 },
    )
    .toBe(status);

  return (await snapshot(window)).missions.find((item) => item.id === missionId)!;
}

async function pendingApprovals(window: Page, missionId: string) {
  const transcript = await events(window, missionId);
  const resolved = new Set(
    transcript.flatMap((event) => (event.type === "approval-resolved" ? [event.approvalId] : [])),
  );

  return transcript.flatMap((event) =>
    event.type === "approval-requested" && !resolved.has(event.approvalId) ? [event] : [],
  );
}

async function decideApproval(window: Page, missionId: string, decision: "allow" | "deny") {
  await expect
    .poll(async () => (await pendingApprovals(window, missionId)).length, { timeout: 20000 })
    .toBe(1);

  const [approval] = await pendingApprovals(window, missionId);
  const reply = await request(window, {
    type: "respond-approval",
    missionId,
    approvalId: approval!.approvalId,
    decision,
  });

  expect(reply.type).toBe("thread-ack");

  return approval!;
}

const directoryProbe = "pwd -P; git rev-parse --show-toplevel";

function probeDirectory(server: PiModelServer, match: PiMatch) {
  const probe = server.script(match, (turn, step) =>
    [{ toolCall: { name: "bash", arguments: { command: directoryProbe } } }, fixtureReply(turn)].at(
      step,
    ),
  );

  return () =>
    probe.requests
      .filter((turn) => stepOf(turn) === 1)
      .map((turn) => lastToolResult(turn)?.trim().split("\n"));
}

function approvalScript(command: string): PiScript {
  return (turn, step) =>
    [
      { toolCall: { name: "bash", arguments: { command } } },
      {
        text: lastToolResult(turn)?.includes("denied")
          ? "Fixture approval denied."
          : "Fixture approval allowed.",
      },
    ].at(step);
}

function delegateScript(
  server: PiModelServer,
  match: PiMatch,
  delegations: readonly { readonly task: string; readonly tools?: readonly string[] }[],
) {
  return server.script(match, (turn, step) =>
    [
      {
        toolCalls: delegations.map(({ task, tools }): PiToolCall => ({
          name: "delegate",
          arguments: tools ? { task, tools } : { task },
        })),
      },
      {
        text: `Delegations: ${toolResults(turn)
          .map((result, index) => `${index}=${result}`)
          .join(" | ")}`,
      },
    ].at(step),
  );
}

// SAFETY: a running delegated mission is a collapsed disclosure; its output is shown only once the reader opens it, and it is closed again so later steps find it as a reader would.
async function expectLiveDelegatedOutput(region: Locator, text: string) {
  await region.getByRole("button", { expanded: false }).click();

  await expect(region.getByText(text, { exact: true })).toBeVisible();

  await region.getByRole("button", { expanded: true }).click();

  await expect(region.getByRole("button", { expanded: false })).toBeVisible();
}

async function start(
  window: Page,
  selected: Project,
  prompt: string,
  repositoryIds: string[],
  mode: "worktree" | "checkout" = "worktree",
) {
  const account = await piAccount(window);

  const names = repositoryIds.map(
    (id) => `@${selected.repositories.find((repository) => repository.id === id)!.name}`,
  );

  const text = [...names.filter((name) => !prompt.includes(name)), prompt].join(" ");
  const reply = await request(window, {
    type: "start-mission",
    projectId: selected.id,
    agentAccountId: account.id,
    mode,
    prompt: text,
    context: {
      mentions: repositoryIds
        .map((repositoryId, index) => {
          const start = text.indexOf(names[index]!);

          return {
            start,
            end: start + names[index]!.length,
            target: { type: "repository" as const, repositoryId },
          };
        })
        .sort((left, right) => left.start - right.start),
      attachmentIds: [],
    },
    model: null,
    effort: null,
    approvalMode: "ask",
  });

  if (reply.type !== "mission-started")
    throw new Error("Expected durable thread reservation: " + JSON.stringify(reply));

  expect(reply.snapshot.missions.find((mission) => mission.id === reply.missionId)?.projectId).toBe(
    selected.id,
  );

  return reply.missionId;
}

function workspaceEntries(directory: string) {
  return runEffect(
    Effect.tryPromise({
      try: () => readdir(path.join(directory, "worktrees")),
      catch: (error) => error,
    }).pipe(
      Effect.catchIf(Schema.is(Schema.Struct({ code: Schema.Literal("ENOENT") })), () =>
        Effect.succeed<string[]>([]),
      ),
    ),
  );
}

async function addPane(window: Page, title: string) {
  await window.getByRole("button", { name: "Add pane", exact: true }).click();

  if (title.startsWith("Reopen ")) {
    await window.getByRole("button", { name: "Reopen closed tab", exact: true }).click();
    await window.getByRole("menuitem", { name: title, exact: true }).click();
  } else {
    await window.getByRole("button", { name: `Add ${title} tab`, exact: true }).click();
  }
}

async function paneAction(window: Page, title: string, action: string) {
  const menuName = `Pane actions for ${title}`;
  await window.getByRole("button", { name: menuName, exact: true }).click();
  const menu = window.getByRole("menu", { name: menuName, exact: true });
  await menu.getByRole("menuitem", { name: action, exact: true }).click();

  await expect(menu).toBeHidden();
}

function fileDisclosure(scope: Locator, filename: string, staged = false) {
  const trigger = scope.getByRole("button", {
    name: `${filename} — ${staged ? "Staged" : "Working tree"}`,
    exact: true,
  });

  const row = trigger.locator("xpath=ancestor::li[1]");
  const diff = row.getByRole("region", { name: "File diff", exact: true });

  return { trigger, row, diff };
}

async function openFileDiff(scope: Locator, filename: string, staged = false) {
  const { trigger, diff } = fileDisclosure(scope, filename, staged);

  await expect(trigger).toHaveAttribute("aria-expanded", /^(true|false)$/);

  if ((await trigger.getAttribute("aria-expanded")) === "false") await trigger.click();

  await expect(trigger).toHaveAttribute("aria-expanded", "true");

  return diff;
}

async function expectFileCounts(
  scope: Locator,
  filename: string,
  additions: number,
  deletions: number,
  staged = false,
) {
  const { row } = fileDisclosure(scope, filename, staged);
  const counts = row.getByRole("img", {
    name: `${additions} added lines, ${deletions} removed lines`,
    exact: true,
  });

  await expect(counts).toBeVisible();
  await expect(counts.getByText(`+${additions}`, { exact: true })).toBeVisible();
  await expect(counts.getByText(`−${deletions}`, { exact: true })).toBeVisible();
}

async function workspaceChanges(window: Page, missionId: string, repositoryId: string) {
  const reply = await request(window, { type: "workspace-changes", missionId, repositoryId });

  if (reply.type !== "workspace-changes")
    throw new Error("Expected workspace listing: " + JSON.stringify(reply));

  return reply.changes.files;
}

async function terminalInput(pane: Locator, command: string) {
  const textbox = pane.getByRole("textbox", { name: "Terminal input", exact: true });

  await expect(textbox).toBeEnabled();

  await textbox.focus();
  await textbox.pressSequentially(command);
  await textbox.press("Enter");
}

async function startNewShell(scope: Locator) {
  await expect(scope.locator(".xterm-accessibility-tree")).toContainText(
    "Press Enter to start a new shell.",
  );

  await scope.getByRole("textbox", { name: "Terminal input", exact: true }).press("Enter");
}

async function stopTerminal(window: Page, scope: Locator) {
  const sessionId = await scope.locator("[data-session-id]").getAttribute("data-session-id");

  if (!sessionId) throw new Error("Expected a terminal Session in this pane");

  expect(await request(window, { type: "terminate-terminal", sessionId })).toMatchObject({
    type: "terminal-ack",
  });
}

async function beginPaneDrag(window: Page, title: string) {
  const handle = window.getByRole("button", { name: `Drag pane: ${title}`, exact: true });
  await handle.scrollIntoViewIfNeeded();
  const bounds = await handle.boundingBox();

  if (!bounds) throw new Error("Expected a visible pane drag handle");
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  await window.mouse.move(x, y);
  await window.mouse.down();
  await window.mouse.move(x + 12, y, { steps: 3 });
}

async function isolatedBin(directory: string) {
  const bin = path.join(directory, "isolated-bin");

  await mkdir(bin);
  await symlink(process.execPath, path.join(bin, "node"));

  return bin;
}

async function gatedGit(directory: string, name: string) {
  const realGit = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
  const gitDirectory = path.join(directory, `${name}-git`);
  const gate = path.join(directory, `${name}-gate`);

  await mkdir(gitDirectory);
  await writeFile(
    path.join(gitDirectory, "git"),
    `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const gate = ${JSON.stringify(gate)};
(async () => {
  const args = process.argv.slice(2);
  if (args.includes("--show-current") && fs.existsSync(gate + ".armed")) {
    fs.writeFileSync(gate + ".waiting", String(process.pid));
    if (!fs.existsSync(gate + ".released")) {
      const { promise, resolve } = Promise.withResolvers();
      const watcher = fs.watch(path.dirname(gate), () => {
        if (fs.existsSync(gate + ".released")) { watcher.close(); resolve(); }
      });
      if (fs.existsSync(gate + ".released")) { watcher.close(); resolve(); }
      await promise;
    }
  }
  const child = spawn(${JSON.stringify(realGit)}, args, { stdio: "inherit" });
  child.on("error", () => process.exit(1));
  child.on("exit", (code, signal) => {
    if (signal) process.kill(process.pid, signal);
    else process.exit(code ?? 1);
  });
})().catch(() => process.exit(1));
`,
    { mode: 0o755 },
  );

  return { directory: gitDirectory, gate };
}

test("Mission header identifies only its actual workspaces, never its Project as a branch", async () => {
  test.skip(process.platform === "win32", "Uses an isolated POSIX controlled CLI");
  await withPiDesktop(async (desktop) => {
    const bin = await isolatedBin(desktop.directory);
    await symlink(
      execFileSync("which", ["git"], { encoding: "utf8" }).trim(),
      path.join(bin, "git"),
    );

    const repositories = ["engine", "docs"].map((name) => path.join(desktop.directory, name));

    for (const repository of repositories) await commitFixture(repository);

    const window = await desktop.launch({
      PATH: bin,
      CHEF_NODE_EXECUTABLE: process.execPath,
    });

    const selected = await project(window, repositories);
    const empty = await project(window, []);

    for (const [target, count] of [
      [empty, 0],
      [selected, 1],
      [selected, 2],
    ] as const) {
      const id = await start(
        window,
        target,
        count === 0 ? "Discuss the product" : "Review the selected code",
        target.repositories.slice(0, count).map((repository) => repository.id),
      );

      const mission = await finished(window, id);

      expect(mission.workspaces).toHaveLength(count);

      await window.evaluate((missionId) => {
        location.hash = `/missions/${missionId}`;
      }, id);

      const header = window.locator("header").filter({
        has: window.getByRole("heading", { name: mission.name, exact: true }),
      });

      const workspaces = window.getByRole("region", {
        name: "Mission workspaces",
        exact: true,
      });

      const stop = header.getByRole("button", {
        name: "Stop agent",
        exact: true,
      });

      await expect(header).toBeVisible();
      await expect(header.getByRole("link", { name: target.name, exact: true })).toBeVisible();
      await expect(stop).toHaveCount(0);

      if (count === 0) {
        await expect(
          header.getByText("This Project has no repositories.", { exact: true }),
        ).toBeVisible();
      } else {
        await header.getByRole("button", { name: /^Mission workspaces:/ }).click();

        for (const workspace of mission.workspaces) {
          const branch = git(workspace.workspacePath, "branch", "--show-current");
          const repository = target.repositories.find(
            (item) => item.id === workspace.repositoryId,
          )!;

          expect(workspace.branch).toBe(branch);
          await expect(workspaces.getByText(repository.name, { exact: true })).toBeVisible();
          await expect(workspaces.getByText(branch, { exact: true })).toHaveCount(
            mission.workspaces.filter((item) => item.branch === branch).length,
          );
        }

        await window.keyboard.press("Escape");

        await expect(workspaces).toHaveCount(0);
      }

      await desktop.screenshot(test.info().outputPath(`mission-header-${count}-workspaces.png`));
      await header.getByRole("link", { name: target.name, exact: true }).focus();
      await window.keyboard.press("Enter");

      await expect(window).toHaveURL(new RegExp(`/settings/projects/${target.id}$`));
      await expect(
        window.getByRole("heading", {
          name: target.name,
          exact: true,
          level: 1,
        }),
      ).toBeVisible();

      const projectRepositories = window.getByRole("list", {
        name: "Project repositories",
        exact: true,
      });

      for (const repository of target.repositories) {
        await expect(projectRepositories.getByText(repository.name, { exact: true })).toBeVisible();
      }

      await window.goBack();

      await expect(header).toBeVisible();
    }
  });
});

test("Mission header offers Stop agent only while no Thread composer is visible, and stops the run once", async () => {
  test.skip(process.platform === "win32", "Uses an isolated POSIX controlled CLI");
  await withPiDesktop(async (desktop, pi) => {
    const hanging = pi.server.script("Keep working until stopped", () => ({
      chunks: ["Working until stopped."],
      end: "hangUntilAborted",
    }));

    const window = await desktop.launch();

    const selected = await project(window, []);
    const missionId = await start(window, selected, "Keep working until stopped", []);

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, missionId);

    const header = window.locator("header").filter({
      has: window.getByRole("button", { name: "Add pane", exact: true }),
    });

    const headerStop = header.getByRole("button", { name: "Stop agent", exact: true });
    const stops = window.getByRole("button", { name: "Stop agent", exact: true });
    const thread = window.getByRole("region", { name: "Mission thread", exact: true });
    const composerStop = thread.getByRole("button", { name: "Stop agent", exact: true });
    const addPaneButton = header.getByRole("button", { name: "Add pane", exact: true });
    const shot = (name: string) => desktop.screenshot(test.info().outputPath(`${name}.png`));
    const expectHeaderStop = async () => {
      await expect(headerStop).toBeEnabled();
      await expect(stops).toHaveCount(1);
      await expect
        .poll(() =>
          headerStop.evaluate((node) => {
            const wrapper = getComputedStyle(node.parentElement!);

            return [wrapper.opacity, wrapper.transitionProperty, wrapper.transitionDuration];
          }),
        )
        .toEqual(["1", "all", "0.15s"]);
    };

    const expectComposerStop = async () => {
      await expect(composerStop).toBeEnabled();
      await expect(headerStop).toHaveCount(0);
      await expect(stops).toHaveCount(1);
    };

    await expect(thread).toBeVisible();

    await expectComposerStop();
    await shot("header-stop-thread-open");

    const anchor = await addPaneButton.boundingBox();
    const fade = header
      .getByRole("button", { name: "Stop agent", exact: true, includeHidden: true })
      .locator("..");

    const watchFade = () =>
      fade.evaluate((node) => {
        node.dataset.fade = "";
        node.addEventListener("transitionrun", (event) => {
          // SAFETY: the DOM dispatches transitionrun as a TransitionEvent.
          node.dataset.fade += ` ${(event as TransitionEvent).propertyName}`;
        });
      });

    await watchFade();

    const closeChat = window.getByRole("button", { name: "Close tab: Thread", exact: true });

    await closeChat.focus();
    await closeChat.press("Enter");

    await expect(thread).toHaveCount(0);

    await expectHeaderStop();

    await expect(fade).toHaveAttribute("data-fade", /\bopacity\b/);
    expect(await addPaneButton.boundingBox()).toEqual(anchor);

    await shot("header-stop-thread-closed");
    await watchFade();
    await window.getByRole("button", { name: "Reopen closed tab", exact: true }).click();
    await window.getByRole("menuitem", { name: "Reopen Thread", exact: true }).click();
    await expectComposerStop();

    await expect(fade).toHaveAttribute("data-fade", /\bopacity\b/);
    expect(await addPaneButton.boundingBox()).toEqual(anchor);

    await paneAction(window, "Thread", "Split right");

    await expect(window.getByRole("region", { name: /pane$/ })).toHaveCount(2);

    await expectComposerStop();
    await shot("header-stop-split");
    await paneAction(window, "Thread", "Close pane");

    await expect(window.getByRole("region", { name: /pane$/ })).toHaveCount(1);
    await expect(thread).toHaveCount(0);

    await expectHeaderStop();
    await shot("header-stop-pane-closed");

    await headerStop.click({ clickCount: 3 });

    await finished(window, missionId, "cancelled");

    await expect.poll(() => hanging.requests.map((item) => item.aborted)).toEqual([true]);

    await expect(stops).toHaveCount(0);
    expect(
      (await events(window, missionId)).filter(
        (event) => event.type === "run-status" && event.status === "cancelled",
      ),
    ).toHaveLength(1);

    await window.getByRole("button", { name: "Reopen closed tab", exact: true }).click();
    await window.getByRole("menuitem", { name: "Reopen Thread", exact: true }).click();

    await expect(stops).toHaveCount(0);
    await expect(thread.getByRole("button", { name: "Send message", exact: true })).toBeVisible();
  });
});

test("a Mission holds independent threads that are named, renamed, run, stop and survive closing, reopening and a restart", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    const userTexts = (request: PiModelRequest) =>
      request.messages.filter((message) => message.role === "user").map(messageText);

    pi.server.script(
      (request) =>
        request.kind === "conversation" &&
        /Remember marker: \w+|Repeat marker/.test(userTexts(request).at(-1) ?? ""),
      (request) => {
        const marker = userTexts(request)
          .map((text) => /Remember marker: (\w+)/.exec(text)?.[1])
          .findLast((found) => found !== undefined);

        return { text: `Native stored marker: ${marker}` };
      },
    );

    pi.server.script("fixture:wait", () => ({ chunks: ["Working "], end: "hangUntilAborted" }));
    pi.server.generate("title", (request) => {
      const marker = /Remember marker: (\w+)/.exec(messageText(request.messages.at(-1)))?.[1];

      return submit({ title: `Marker ${marker}`, type: "test", branch: "marker" });
    });

    let window = await desktop.launch();
    const selected = await project(window, []);
    const missionId = await start(window, selected, "Remember marker: alpha", []);

    await finished(window, missionId);

    const openMission = () =>
      window.evaluate((id) => {
        location.hash = `/missions/${id}`;
      }, missionId);

    const pane = (title: string) =>
      window.getByRole("region", { name: `${title} pane`, exact: true });

    const tab = (title: string) =>
      window
        .getByRole("tablist", { name: /^Tabs for / })
        .getByRole("tab", { name: title, exact: true });

    const transcript = (title: string) =>
      pane(title).getByRole("region", { name: "Thread transcript", exact: true });

    const renameDialog = () => window.getByRole("dialog", { name: "Rename thread", exact: true });

    const send = async (title: string, text: string) => {
      await pane(title).getByLabel("Message", { exact: true }).fill(text);
      await pane(title).getByRole("button", { name: "Send message", exact: true }).click();
    };

    const chats = async () =>
      (await snapshot(window)).missions
        .find((mission) => mission.id === missionId)!
        .layout.panes.filter((item) => item.kind === "thread");

    await openMission();

    await expect(transcript("Thread")).toContainText("Native stored marker: alpha");

    await window.getByRole("button", { name: "Add tab to Thread", exact: true }).click();
    await window.getByRole("button", { name: "Add Thread tab", exact: true }).click();

    await expect(tab("Thread 2")).toHaveAttribute("aria-selected", "true");
    await expect(tab("Thread 1")).toHaveAttribute("aria-selected", "false");
    await expect(
      pane("Thread 2").getByText("Send a message to continue this thread.", { exact: true }),
    ).toBeVisible();

    await expect(transcript("Thread 2")).not.toContainText("Native stored marker: alpha");
    await expect.poll(async () => (await chats()).length).toBe(2);

    const secondId = (await chats())[1]!.threadId!;

    expect(secondId).not.toBe(missionId);

    await send("Thread 2", "Remember marker: beta");
    await finished(window, missionId, "completed", secondId);

    await expect(tab("Marker beta")).toHaveAttribute("aria-selected", "true");
    expect((await snapshot(window)).missions.find((item) => item.id === missionId)?.name).toBe(
      "Marker alpha",
    );

    await tab("Marker beta").click({ button: "right" });
    await window.getByRole("menuitem", { name: "Rename", exact: true }).click();

    await expect(renameDialog().getByLabel("Name", { exact: true })).toHaveValue("Marker beta");

    await renameDialog().getByLabel("Name", { exact: true }).fill("  Beta work  ");
    await renameDialog().getByRole("button", { name: "Save", exact: true }).click();

    await expect(renameDialog()).toBeHidden();
    await expect(tab("Beta work")).toHaveAttribute("aria-selected", "true");

    await send("Beta work", "Repeat marker");

    await expect(
      transcript("Beta work").getByText("Native stored marker: beta", { exact: true }),
    ).toHaveCount(2);

    await expect(transcript("Beta work")).not.toContainText("alpha");

    await send("Beta work", "fixture:wait");

    await expect
      .poll(async () =>
        (await snapshot(window)).activity.map((entry) => [entry.threadId, entry.status]),
      )
      .toEqual([[secondId, "running"]]);

    await tab("Thread 1").click();
    await send("Thread 1", "Repeat marker");

    await expect(
      transcript("Thread 1").getByText("Native stored marker: alpha", { exact: true }),
    ).toHaveCount(2);

    await expect(transcript("Thread 1")).not.toContainText("beta");
    await expect(
      pane("Thread 1").getByRole("button", { name: "Stop agent", exact: true }),
    ).toHaveCount(0);

    await window.getByRole("button", { name: "Stop agent in Beta work", exact: true }).click();
    await finished(window, missionId, "cancelled", secondId);

    expect(
      (await events(window, missionId)).filter(
        (event) => event.type === "run-status" && event.status === "cancelled",
      ),
    ).toHaveLength(0);

    await tab("Beta work").click();
    await window.getByRole("button", { name: "Close tab: Beta work", exact: true }).click();

    await expect(tab("Beta work")).toHaveCount(0);

    await window.getByRole("button", { name: "Add tab to Thread 1", exact: true }).click();
    await window.getByRole("button", { name: "Reopen closed tab", exact: true }).click();
    await window.getByRole("menuitem", { name: "Reopen Beta work", exact: true }).click();

    await expect(
      transcript("Beta work").getByText("Native stored marker: beta", { exact: true }),
    ).toHaveCount(2);

    await desktop.close();
    await desktop.stopDaemon();
    window = await desktop.launch();
    await openMission();

    await expect(tab("Thread 1")).toBeVisible();
    await expect(
      transcript("Beta work").getByText("Native stored marker: beta", { exact: true }),
    ).toHaveCount(2);

    await tab("Thread 1").click();

    await expect(
      transcript("Thread 1").getByText("Native stored marker: alpha", { exact: true }),
    ).toHaveCount(2);

    expect((await chats()).map((item) => item.threadId)).toEqual([undefined, secondId]);

    await window.getByRole("button", { name: "Pane actions for Thread 1", exact: true }).click();
    await window.getByRole("menuitem", { name: "Rename thread", exact: true }).click();

    await expect(renameDialog().getByLabel("Name", { exact: true })).toHaveValue("Thread 1");

    await renameDialog().getByLabel("Name", { exact: true }).fill("Alpha work");
    await renameDialog().getByLabel("Name", { exact: true }).press("Enter");

    await expect(renameDialog()).toBeHidden();
    await expect(tab("Alpha work")).toHaveAttribute("aria-selected", "true");
    await expect(tab("Beta work")).toBeVisible();
    expect((await snapshot(window)).missions.find((item) => item.id === missionId)?.name).toBe(
      "Marker alpha",
    );
  });
});

test("reopening a closed Mission tab shows the Thread history it already read without restoring it again", async () => {
  await withPiDesktop(async (desktop) => {
    const window = await desktop.launch();
    const selected = await project(window, []);
    const first = await start(window, selected, "First mission marker", []);

    await finished(window, first);

    const second = await start(window, selected, "Second mission marker", []);

    await finished(window, second);

    const open = (missionId: string) =>
      window.evaluate((id) => {
        location.hash = `/missions/${id}`;
      }, missionId);

    const transcript = window
      .getByRole("region", { name: "Thread pane", exact: true })
      .getByRole("region", { name: "Thread transcript", exact: true });

    await open(first);

    await expect(transcript).toContainText("First mission marker");

    await open(second);

    await expect(transcript).toContainText("Second mission marker");

    const pageTabs = window.getByRole("tablist", { name: "Open pages", exact: true });

    await pageTabs.getByRole("tab", { selected: true }).click({ button: "right" });
    await window.getByRole("menuitem", { name: "Close other tabs", exact: true }).click();

    await expect(pageTabs.getByRole("tab")).toHaveCount(1);

    await window.evaluate(() => {
      new MutationObserver(() => {
        if (document.body.textContent?.includes("Restoring thread…"))
          document.body.dataset.restoringShown = "true";
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
    });

    await open(first);

    await expect(transcript).toContainText("First mission marker");
    expect(await window.evaluate(() => document.body.dataset.restoringShown)).toBeUndefined();

    await expect(transcript).not.toContainText("Second mission marker");
    await expect(transcript.getByText("First mission marker", { exact: true })).toHaveCount(1);

    const pane = window.getByRole("region", { name: "Thread pane", exact: true });

    await pane.getByLabel("Message", { exact: true }).fill("Follow-up marker");
    await pane.getByRole("button", { name: "Send message", exact: true }).click();
    await finished(window, first);

    await expect(transcript.getByText("Follow-up marker", { exact: true })).toHaveCount(1);
    await expect(transcript.getByText("First mission marker", { exact: true })).toHaveCount(1);
  });
});

test("Mission changes read external edits from the selected workspace and never retain another Mission's diff", async () => {
  await withPiDesktop(async (desktop) => {
    const repositories = ["frontend", "backend"].map((name) => path.join(desktop.directory, name));

    for (const repository of repositories)
      await commitFixture(
        repository,
        repository.endsWith("backend") ? "Original line\nUnchanged line\n" : undefined,
      );

    const window = await desktop.launch();

    const remoteRequests: string[] = [];
    await window.route(/^https?:\/\//, async (route) => {
      remoteRequests.push(route.request().url());
      await route.abort();
    });

    const selected = await project(window, repositories);
    const missionId = await start(
      window,
      selected,
      "Review the mentioned Repository workspaces",
      selected.repositories.map((item) => item.id),
    );

    const mission = await finished(window, missionId);
    const frontend = selected.repositories.find((item) => item.name === "frontend")!;
    const backend = selected.repositories.find((item) => item.name === "backend")!;
    const frontendWorkspace = mission.workspaces.find((item) => item.repositoryId === frontend.id)!;
    const backendWorkspace = mission.workspaces.find((item) => item.repositoryId === backend.id)!;
    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, mission.id);

    await addPane(window, "Changes");
    const changes = window.getByRole("region", {
      name: `${frontend.name} changes`,
      exact: true,
    });

    const backendChanges = window.getByRole("region", {
      name: `${backend.name} changes`,
      exact: true,
    });

    await expect(window.getByRole("combobox", { name: "Workspace for Changes 1" })).toHaveCount(0);

    await window.getByRole("tab", { name: new RegExp(`^${backend.name}`) }).click();

    await expect(
      backendChanges.getByText("No changes in this workspace.", { exact: true }),
    ).toBeVisible();

    await window.getByRole("tab", { name: new RegExp(`^${frontend.name}`) }).click();

    await expect(changes.getByText("No changes in this workspace.", { exact: true })).toBeVisible();

    await writeFile(
      path.join(frontendWorkspace.workspacePath, "README.txt"),
      "Edited outside Chef\n",
    );

    await writeFile(
      path.join(backendWorkspace.workspacePath, "backend.txt"),
      "Backend-only change\n",
    );

    await changes.getByRole("button", { name: "Refresh changes", exact: true }).click();

    await expect(fileDisclosure(changes, "README.txt").trigger).toHaveAttribute(
      "aria-expanded",
      "false",
    );

    await expectFileCounts(changes, "README.txt", 1, 1);

    await expect(
      fileDisclosure(changes, "README.txt").row.getByRole("img", {
        name: "Modified",
        exact: true,
      }),
    ).toBeVisible();

    expect(
      (await workspaceChanges(window, missionId, frontend.id)).find(
        (file) => file.path === "README.txt" && !file.staged,
      )?.lineChanges,
    ).toEqual({ additions: 1, deletions: 1 });

    let diff = await openFileDiff(changes, "README.txt");

    await expect(diff).toContainText(/Committed\scontent/);
    await expect(diff).toContainText(/Edited\soutside\sChef/);
    await expect(
      changes.getByRole("button", { name: "backend.txt — Working tree", exact: true }),
    ).toHaveCount(0);

    await diff.scrollIntoViewIfNeeded();
    await desktop.screenshot(test.info().outputPath("mission-tracked-file-diff.png"));

    await writeFile(
      path.join(frontendWorkspace.workspacePath, "comparison.txt"),
      "Companion diff before refresh\n",
    );

    await changes.getByRole("button", { name: "Refresh changes", exact: true }).click();
    const readmeDisclosure = fileDisclosure(changes, "README.txt");
    const comparisonDisclosure = fileDisclosure(changes, "comparison.txt");
    await expectFileCounts(changes, "comparison.txt", 1, 0);

    await expect(
      comparisonDisclosure.row.getByRole("img", { name: "Untracked", exact: true }),
    ).toBeVisible();

    await openFileDiff(changes, "comparison.txt");

    await expect(readmeDisclosure.trigger).toHaveAttribute("aria-expanded", "true");
    await expect(readmeDisclosure.diff).toBeVisible();
    await expect(readmeDisclosure.diff).toContainText(/Edited\soutside\sChef/);
    await expect(comparisonDisclosure.diff).toBeVisible();
    await expect(comparisonDisclosure.diff).toContainText(/Companion\sdiff\sbefore\srefresh/);
    await expect(readmeDisclosure.diff).not.toContainText(/Companion\sdiff/);
    await expect(comparisonDisclosure.diff).not.toContainText(/Edited\soutside\sChef/);

    for (const { disclosure, other, key, reopen, content } of [
      {
        disclosure: readmeDisclosure,
        other: comparisonDisclosure,
        key: "Space",
        reopen: "Enter",
        content: /Companion\sdiff\sbefore\srefresh/,
      },
      {
        disclosure: comparisonDisclosure,
        other: readmeDisclosure,
        key: "Enter",
        reopen: "Space",
        content: /Edited\soutside\sChef/,
      },
    ]) {
      await disclosure.trigger.focus();
      await disclosure.trigger.press(key);

      await expect(disclosure.trigger).toHaveAttribute("aria-expanded", "false");
      await expect(disclosure.trigger).toBeFocused();
      await expect(disclosure.diff).toHaveCount(0);
      await expect(other.trigger).toHaveAttribute("aria-expanded", "true");
      await expect(other.diff).toBeVisible();
      await expect(other.diff).toContainText(content);

      await disclosure.trigger.press(reopen);

      await expect(disclosure.trigger).toHaveAttribute("aria-expanded", "true");
      await expect(disclosure.trigger).toBeFocused();
      await expect(disclosure.diff).toBeVisible();
      await expect(other.diff).toBeVisible();
    }

    await readmeDisclosure.trigger.click();
    await writeFile(
      path.join(frontendWorkspace.workspacePath, "README.txt"),
      "Edited outside Chef\nTracked refresh from disk\n",
    );

    await writeFile(
      path.join(frontendWorkspace.workspacePath, "comparison.txt"),
      "Companion diff refreshed from disk\n",
    );

    await openFileDiff(changes, "README.txt");

    await expect(readmeDisclosure.diff).toContainText(/Edited\soutside\sChef/);
    await expect(readmeDisclosure.diff).not.toContainText(/Tracked\srefresh\sfrom\sdisk/);

    await expectFileCounts(changes, "README.txt", 1, 1);

    const readyRegion = await readmeDisclosure.diff.elementHandle();

    if (!readyRegion) throw new Error("Expected a mounted readable file diff");
    const readyContent = await readyRegion.evaluateHandle((region) => {
      function renderedText(node: Node): string {
        if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
        const light = Array.from(node.childNodes, renderedText).join("");

        return (
          light + (node instanceof Element && node.shadowRoot ? renderedText(node.shadowRoot) : "")
        );
      }

      if (!region.isConnected || !/Edited\soutside\sChef/.test(renderedText(region)))
        throw new Error("Expected ready diff content before monitoring Refresh");

      const state = { lostReadableContent: false };
      const observer = new MutationObserver(() => {
        if (!region.isConnected || !/Edited\soutside\sChef/.test(renderedText(region)))
          state.lostReadableContent = true;
      });

      observer.observe(document.body, { childList: true, subtree: true, characterData: true });

      return { state, observer };
    });

    await changes.getByRole("button", { name: "Refresh changes", exact: true }).click();

    await expect(readmeDisclosure.trigger).toHaveAttribute("aria-expanded", "true");
    await expect(comparisonDisclosure.trigger).toHaveAttribute("aria-expanded", "true");
    await expect(readmeDisclosure.diff).toContainText(/Tracked\srefresh\sfrom\sdisk/);
    await expect(comparisonDisclosure.diff).toContainText(/Companion\sdiff\srefreshed\sfrom\sdisk/);
    await expect(comparisonDisclosure.diff).not.toContainText(/Companion\sdiff\sbefore\srefresh/);
    expect(
      await readyContent.evaluate(({ state, observer }) => {
        observer.disconnect();

        return state.lostReadableContent;
      }),
    ).toBe(false);

    await readyContent.dispose();
    await readyRegion.dispose();
    await expectFileCounts(changes, "README.txt", 2, 1);

    expect(
      (await workspaceChanges(window, missionId, frontend.id)).find(
        (file) => file.path === "README.txt" && !file.staged,
      )?.lineChanges,
    ).toEqual({ additions: 2, deletions: 1 });

    await comparisonDisclosure.trigger.click();
    await writeFile(
      path.join(frontendWorkspace.workspacePath, "comparison.txt"),
      "Companion diff refreshed from disk\nClosed row refreshed before reopening\n",
    );

    await changes.getByRole("button", { name: "Refresh changes", exact: true }).click();

    await expect(
      changes.getByRole("button", { name: "Refresh changes", exact: true }),
    ).toBeEnabled();

    await expect(comparisonDisclosure.trigger).toHaveAttribute("aria-expanded", "false");
    await expect(comparisonDisclosure.diff).toHaveCount(0);
    await expect(readmeDisclosure.trigger).toHaveAttribute("aria-expanded", "true");
    await expect(readmeDisclosure.diff).toContainText(/Tracked\srefresh\sfrom\sdisk/);

    await expectFileCounts(changes, "comparison.txt", 2, 0);

    await changes.getByRole("button", { name: "Expand all", exact: true }).click();

    await expect(readmeDisclosure.trigger).toHaveAttribute("aria-expanded", "true");
    await expect(comparisonDisclosure.trigger).toHaveAttribute("aria-expanded", "true");
    await expect(readmeDisclosure.diff).toBeVisible();
    await expect(comparisonDisclosure.diff).toBeVisible();
    await expect(readmeDisclosure.diff).toContainText(/Tracked\srefresh\sfrom\sdisk/);
    await expect(comparisonDisclosure.diff).toContainText(/Companion\sdiff\srefreshed\sfrom\sdisk/);
    await expect(comparisonDisclosure.diff).toContainText(
      /Closed\srow\srefreshed\sbefore\sreopening/,
    );

    await changes.getByRole("button", { name: "Collapse all", exact: true }).click();
    await changes.getByRole("button", { name: "Refresh changes", exact: true }).click();

    await expect(
      changes.getByRole("button", { name: "Refresh changes", exact: true }),
    ).toBeEnabled();

    for (const disclosure of [readmeDisclosure, comparisonDisclosure]) {
      await expect(disclosure.trigger).toHaveAttribute("aria-expanded", "false");
      await expect(disclosure.diff).toHaveCount(0);
    }

    await writeFile(
      path.join(frontendWorkspace.workspacePath, "README.txt"),
      "Edited outside Chef\n",
    );

    await changes.getByRole("button", { name: "Refresh changes", exact: true }).click();
    diff = await openFileDiff(changes, "README.txt");

    await writeFile(
      path.join(frontendWorkspace.workspacePath, "scroll-boundary.txt"),
      Array.from({ length: 80 }, (_, index) => `Workspace review line ${index + 1}`).join("\n") +
        "\nLast workspace review line.\n",
    );

    await changes.getByRole("button", { name: "Refresh changes", exact: true }).click();
    diff = await openFileDiff(changes, "scroll-boundary.txt");

    const changesPane = window.getByRole("region", { name: "Changes 1 pane", exact: true });
    const gitChanges = changesPane.getByRole("region", { name: "Git changes", exact: true });
    const chatPane = window.getByRole("region", { name: "Thread pane", exact: true });
    const transcript = chatPane.getByRole("region", {
      name: "Thread transcript",
      exact: true,
    });

    const draft = chatPane.getByLabel("Message", { exact: true });
    const send = chatPane.getByRole("button", { name: "Send message", exact: true });
    const longCode = diff.getByRole("region", {
      name: "Before and after changes to scroll-boundary.txt",
      exact: true,
    });

    await expect(longCode).toContainText(/Last\sworkspace\sreview\sline/);

    for (const viewport of [
      { width: 720, height: 600, zoom: 1, name: "short-narrow" },
      { width: 1280, height: 1100, zoom: 2, name: "200-percent" },
    ]) {
      await desktop.resize(viewport.width, viewport.height, viewport.zoom);
      await expectNoPaneScrollAbove(gitChanges, changesPane);
      await expectNoPaneScrollAbove(transcript, chatPane);
      await expectReachableWithoutScrolling(draft);
      await expectReachableWithoutScrolling(send);

      await expect
        .poll(() => gitChanges.evaluate((element) => element.scrollHeight - element.clientHeight))
        .toBeGreaterThan(100);

      expect(
        await longCode.evaluate((element) => element.scrollHeight - element.clientHeight),
      ).toBeLessThan(2);

      await longCode.focus();
      await longCode.press("Control+End");

      await expect
        .poll(() =>
          gitChanges.evaluate(
            (element) => element.scrollHeight - element.scrollTop - element.clientHeight,
          ),
        )
        .toBeLessThan(2);

      await expectReachableWithoutScrolling(draft);
      await expectReachableWithoutScrolling(send);
      await desktop.screenshot(
        test.info().outputPath(`mission-thread-changes-single-scroll-${viewport.name}.png`),
      );

      await longCode.press("Control+Home");

      await expect.poll(() => gitChanges.evaluate((element) => element.scrollTop)).toBeLessThan(2);
    }

    await desktop.resize(1200, 800);
    await unlink(path.join(frontendWorkspace.workspacePath, "scroll-boundary.txt"));
    await changes.getByRole("button", { name: "Refresh changes", exact: true }).click();
    await changes.getByRole("button", { name: "Collapse all", exact: true }).click();
    diff = await openFileDiff(changes, "README.txt");

    for (const theme of ["Light", "Dark"]) {
      await window.evaluate(() => {
        location.hash = "/settings/appearance";
      });

      await window
        .getByRole("group", { name: "Color theme" })
        .getByRole("button", { name: theme, exact: true })
        .click();

      await window.evaluate((id) => {
        location.hash = `/missions/${id}`;
      }, mission.id);

      await desktop.resize(1800, 1000);

      await expect(diff).toContainText(/Committed\scontent/);
      await expect(diff).toContainText(/Edited\soutside\sChef/);

      await diff.scrollIntoViewIfNeeded();
      await desktop.screenshot(test.info().outputPath(`mission-diff-${theme.toLowerCase()}.png`));

      await openFileDiff(changes, "comparison.txt");

      await expect(readmeDisclosure.diff).toBeVisible();
      await expect(comparisonDisclosure.diff).toBeVisible();
      await expect(comparisonDisclosure.diff).toContainText(
        /Companion\sdiff\srefreshed\sfrom\sdisk/,
      );

      await readmeDisclosure.trigger.scrollIntoViewIfNeeded();

      await expect(readmeDisclosure.trigger).toBeInViewport();
      await expect(comparisonDisclosure.trigger).toBeInViewport();

      await desktop.screenshot(
        test.info().outputPath(`mission-diff-multifile-${theme.toLowerCase()}.png`),
      );

      await changes.getByRole("button", { name: "Collapse all", exact: true }).click();

      await expect(readmeDisclosure.diff).toHaveCount(0);
      await expect(comparisonDisclosure.diff).toHaveCount(0);

      await expectFileCounts(changes, "README.txt", 1, 1);
      await expectFileCounts(changes, "comparison.txt", 2, 0);

      await desktop.screenshot(
        test.info().outputPath(`mission-changes-headers-${theme.toLowerCase()}.png`),
        changes,
      );

      for (const viewport of [
        { name: "narrow", width: 720, height: 600, zoom: 1 },
        { name: "reflow-200", width: 720, height: 600, zoom: 2 },
      ]) {
        await desktop.resize(viewport.width, viewport.height, viewport.zoom);

        for (const file of [
          { filename: "README.txt", additions: 1, deletions: 1 },
          { filename: "comparison.txt", additions: 2, deletions: 0 },
        ]) {
          const disclosure = fileDisclosure(changes, file.filename);
          await disclosure.trigger.scrollIntoViewIfNeeded();
          await expectReachableWithoutScrolling(disclosure.trigger);
          await expectFileCounts(changes, file.filename, file.additions, file.deletions);

          await expect(
            disclosure.row.getByRole("img", {
              name: `${file.additions} added lines, ${file.deletions} removed lines`,
              exact: true,
            }),
          ).toBeInViewport();

          expect(
            await changes.evaluate((element) => element.scrollWidth <= element.clientWidth),
          ).toBe(true);

          await desktop.screenshot(
            test
              .info()
              .outputPath(
                `mission-changes-headers-${theme.toLowerCase()}-${viewport.name}-${file.filename}.png`,
              ),
            changes,
          );
        }
      }

      await desktop.resize(1800, 1000);
      diff = await openFileDiff(changes, "README.txt");
    }

    await desktop.resize(720, 600, 2);
    const code = diff.getByRole("region", { name: "Before and after changes to README.txt" });

    await code.focus();

    await expect(code).toBeFocused();
    await expect(code).toContainText(/Committed\scontent/);
    await expect(code).toContainText(/Edited\soutside\sChef/);
    expect(await window.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );

    await desktop.screenshot(test.info().outputPath("mission-diff-narrow-200.png"));
    await desktop.resize(1200, 800);

    await window.reload();

    await expect(diff).toContainText(/Edited\soutside\sChef/);
    await expect(
      changes.getByRole("button", { name: "README.txt — Working tree", exact: true }),
    ).toHaveAttribute("aria-expanded", "true");

    await expect(comparisonDisclosure.trigger).toHaveAttribute("aria-expanded", "false");
    await expect(comparisonDisclosure.diff).toHaveCount(0);

    await changes.getByRole("button", { name: "Refresh changes", exact: true }).click();

    await expect(diff).toContainText(/Edited\soutside\sChef/);

    await unlink(path.join(frontendWorkspace.workspacePath, "comparison.txt"));
    await changes.getByRole("button", { name: "Refresh changes", exact: true }).click();

    await writeFile(
      path.join(frontendWorkspace.workspacePath, "example.ts"),
      'export const greeting: string = "Offline syntax highlighting";\n',
    );

    await changes.getByRole("button", { name: "Refresh changes", exact: true }).click();
    diff = await openFileDiff(changes, "example.ts");

    await expect(diff).toContainText("Offline syntax highlighting");

    await diff.scrollIntoViewIfNeeded();
    await desktop.screenshot(test.info().outputPath("mission-diff-typescript-offline.png"));
    git(frontendWorkspace.workspacePath, "add", "example.ts");
    await changes.getByRole("button", { name: "Refresh changes", exact: true }).click();
    diff = await openFileDiff(changes, "example.ts", true);

    await expect(diff).toContainText("Offline syntax highlighting");

    await unlink(path.join(frontendWorkspace.workspacePath, "example.ts"));
    await changes.getByRole("button", { name: "Refresh changes", exact: true }).click();
    diff = await openFileDiff(changes, "example.ts");

    await expect(diff).toContainText("Offline syntax highlighting");

    await diff.scrollIntoViewIfNeeded();
    await desktop.screenshot(test.info().outputPath("mission-diff-deleted.png"));

    await window.getByRole("tab", { name: new RegExp(`^${backend.name}`) }).click();

    await expect(
      backendChanges.getByRole("button", { name: /^README\.txt — (Staged|Working tree)$/ }),
    ).toHaveCount(0);

    await backendChanges.getByRole("button", { name: "Refresh changes", exact: true }).click();
    diff = await openFileDiff(backendChanges, "backend.txt");

    await expect(diff).toContainText(/Backend-only\schange/);
    await expect(diff).not.toContainText(/Edited\soutside\sChef/);

    await diff.scrollIntoViewIfNeeded();

    await desktop.screenshot(test.info().outputPath("mission-workspace-diff.png"));

    await writeFile(
      path.join(backendWorkspace.workspacePath, "README.txt"),
      "Edited line\r\nUnchanged line\r\n",
    );

    await backendChanges.getByRole("button", { name: "Refresh changes", exact: true }).click();
    diff = await openFileDiff(backendChanges, "README.txt");

    await expect(diff).toContainText(/Original\sline/);
    await expect(diff).toContainText(/Edited\sline/);
    await expect(diff).toContainText(/Unchanged\sline/);

    const crlfDiff = await request(window, {
      type: "workspace-file-diff",
      missionId,
      repositoryId: backend.id,
      path: "README.txt",
      staged: false,
    });

    expect(crlfDiff).toMatchObject({
      type: "workspace-file-diff",
      diff: {
        original: "Original line\nUnchanged line\n",
        modified: "Edited line\r\nUnchanged line\r\n",
      },
    });

    await diff.scrollIntoViewIfNeeded();
    await desktop.screenshot(test.info().outputPath("mission-crlf-file-diff.png"));

    const outside = path.join(desktop.directory, "outside.txt");
    await writeFile(
      outside,
      "Outside contents must not be read\nSecond outside line\nThird outside line\n",
    );

    await symlink(outside, path.join(backendWorkspace.workspacePath, "link.txt"));
    await writeFile(
      path.join(backendWorkspace.workspacePath, "binary.dat"),
      Buffer.from([0, 1, 2]),
    );

    const redirected = path.join(backendWorkspace.workspacePath, "redirected");
    const externalDirectory = path.join(desktop.directory, "external-directory");
    const originalOddPath = "original\tname\n.txt";
    const renamedOddPath = "renamed\tname\n.txt";
    await mkdir(redirected);
    await mkdir(externalDirectory);
    await writeFile(path.join(redirected, "inside.txt"), "Repository content\n");
    await writeFile(
      path.join(externalDirectory, "inside.txt"),
      "External one\nExternal two\nExternal three\n",
    );

    await writeFile(
      path.join(backendWorkspace.workspacePath, originalOddPath),
      "Unchanged rename\n",
    );

    git(backendWorkspace.workspacePath, "add", "--", "redirected/inside.txt", originalOddPath);
    commit(backendWorkspace.workspacePath, "Track safe-parent and unusual-path fixtures");
    git(backendWorkspace.workspacePath, "mv", "--", originalOddPath, renamedOddPath);
    await unlink(path.join(redirected, "inside.txt"));
    await rmdir(redirected);
    await symlink(externalDirectory, redirected);
    const redirectedListing = await workspaceChanges(window, missionId, backend.id);

    expect(
      redirectedListing.find((file) => file.path === "redirected/inside.txt")?.lineChanges,
    ).toBeNull();

    expect(redirectedListing.find((file) => file.path === renamedOddPath && file.staged)).toEqual({
      path: renamedOddPath,
      originalPath: originalOddPath,
      status: "renamed",
      staged: true,
      lineChanges: { additions: 0, deletions: 0 },
    });

    expect(redirectedListing.find((file) => file.path === "backend.txt")?.lineChanges).toEqual({
      additions: 1,
      deletions: 0,
    });

    await unlink(redirected);
    await mkdir(redirected);
    await writeFile(path.join(redirected, "inside.txt"), "Repository content\n");
    const boundaries = [
      { path: "empty.txt", content: "", additions: 0, staged: false },
      { path: "empty-staged.txt", content: "", additions: 0, staged: true },
      { path: "trailing-newline.txt", content: "First\nSecond\n", additions: 2, staged: false },
      { path: "no-final-newline.txt", content: "First\nSecond", additions: 2, staged: false },
      { path: "blank-lines.txt", content: "\n\n", additions: 2, staged: true },
      { path: "tab\tname.txt", content: "One", additions: 1, staged: true },
      { path: "newline\nname.txt", content: "One\nTwo\nThree", additions: 3, staged: true },
    ];

    for (const file of boundaries) {
      await writeFile(path.join(backendWorkspace.workspacePath, file.path), file.content);

      if (file.staged) git(backendWorkspace.workspacePath, "add", "--", file.path);
    }

    const boundaryListing = await workspaceChanges(window, missionId, backend.id);

    for (const file of boundaries) {
      expect(
        boundaryListing.find((entry) => entry.path === file.path && entry.staged === file.staged),
        `Actual line count for ${JSON.stringify(file.path)}`,
      ).toEqual({
        path: file.path,
        originalPath: null,
        status: file.staged ? "added" : "untracked",
        staged: file.staged,
        lineChanges: { additions: file.additions, deletions: 0 },
      });
    }

    expect(boundaryListing.find((file) => file.path === "link.txt")?.lineChanges).toEqual({
      additions: 1,
      deletions: 0,
    });

    expect(boundaryListing.find((file) => file.path === "binary.dat")?.lineChanges).toBeNull();

    const linkDiff = await request(window, {
      type: "workspace-file-diff",
      missionId,
      repositoryId: backend.id,
      path: "link.txt",
      staged: false,
    });

    expect(linkDiff).toMatchObject({
      type: "workspace-file-diff",
      diff: { original: "", modified: outside },
    });

    const forbidden = await request(window, {
      type: "workspace-file-diff",
      missionId,
      repositoryId: backend.id,
      path: "../outside.txt",
      staged: false,
    });

    expect(forbidden).toMatchObject({ type: "error" });

    await backendChanges.getByRole("button", { name: "Refresh changes", exact: true }).click();

    for (const file of boundaries)
      await expectFileCounts(backendChanges, file.path, file.additions, 0, file.staged);

    await expectFileCounts(backendChanges, "link.txt", 1, 0);
    const binaryCounts = fileDisclosure(backendChanges, "binary.dat").row.getByRole("img", {
      name: "Line counts unavailable",
      exact: true,
    });

    await expect(binaryCounts).toBeVisible();
    await expect(binaryCounts).toHaveText("—");

    diff = await openFileDiff(backendChanges, "binary.dat");

    await expect(diff).toContainText("This file contains binary or non-UTF-8 data.");

    git(backendWorkspace.workspacePath, "add", "binary.dat");

    expect(
      (await workspaceChanges(window, missionId, backend.id)).find(
        (file) => file.path === "binary.dat" && file.staged,
      )?.lineChanges,
    ).toBeNull();

    git(backendWorkspace.workspacePath, "rm", "--cached", "binary.dat");

    for (const file of boundaries) {
      if (file.staged) git(backendWorkspace.workspacePath, "rm", "--cached", "--", file.path);
      await unlink(path.join(backendWorkspace.workspacePath, file.path));
    }

    await writeFile(
      path.join(backendWorkspace.workspacePath, "large.txt"),
      Buffer.alloc(2 * 1024 * 1024 + 1, 65),
    );

    git(backendWorkspace.workspacePath, "add", "large.txt");
    const largeDiff = await request(window, {
      type: "workspace-file-diff",
      missionId,
      repositoryId: backend.id,
      path: "large.txt",
      staged: true,
    });

    expect(largeDiff).toMatchObject({
      type: "error",
      message: "This file is too large to display (maximum 2 MiB). Review it in your local editor.",
    });

    await backendChanges.getByRole("button", { name: "Refresh changes", exact: true }).click();

    expect(
      (await workspaceChanges(window, missionId, backend.id)).find(
        (file) => file.path === "large.txt" && file.staged,
      )?.lineChanges,
    ).toEqual({ additions: 1, deletions: 0 });

    await expectFileCounts(backendChanges, "large.txt", 1, 0, true);
    diff = await openFileDiff(backendChanges, "large.txt", true);

    await expect(diff.getByRole("alert")).toContainText("This file is too large to display");

    await desktop.screenshot(test.info().outputPath("mission-diff-file-error.png"));

    git(backendWorkspace.workspacePath, "rm", "--cached", "large.txt");

    expect(
      (await workspaceChanges(window, missionId, backend.id)).find(
        (file) => file.path === "large.txt" && !file.staged,
      )?.lineChanges,
    ).toBeNull();

    await backendChanges.getByRole("button", { name: "Refresh changes", exact: true }).click();
    const largeCounts = fileDisclosure(backendChanges, "large.txt").row.getByRole("img", {
      name: "Line counts unavailable",
      exact: true,
    });

    await expect(largeCounts).toHaveText("—");

    const readableDiff = await openFileDiff(backendChanges, "backend.txt");

    await expect(readableDiff).toContainText(/Backend-only\schange/);

    git(frontendWorkspace.workspacePath, "add", "README.txt");
    await writeFile(
      path.join(frontendWorkspace.workspacePath, "README.txt"),
      "Working-tree-only change\nOnly working tree extra\n",
    );

    await window.getByRole("tab", { name: new RegExp(`^${frontend.name}`) }).click();
    await changes.getByRole("button", { name: "Refresh changes", exact: true }).click();

    await expect(
      changes.getByRole("button", { name: /^README\.txt — (Staged|Working tree)$/ }),
    ).toHaveCount(2);

    await expectFileCounts(changes, "README.txt", 1, 1, true);
    await expectFileCounts(changes, "README.txt", 2, 1);

    expect(
      (await workspaceChanges(window, missionId, frontend.id))
        .filter((file) => file.path === "README.txt")
        .sort((left, right) => Number(right.staged) - Number(left.staged))
        .map((file) => ({ staged: file.staged, lineChanges: file.lineChanges })),
    ).toEqual([
      { staged: true, lineChanges: { additions: 1, deletions: 1 } },
      { staged: false, lineChanges: { additions: 2, deletions: 1 } },
    ]);

    diff = await openFileDiff(changes, "README.txt", true);
    const stagedReadme = fileDisclosure(changes, "README.txt", true);

    await expect(diff).toContainText(/Committed\scontent/);
    await expect(diff).toContainText(/Edited\soutside\sChef/);
    await expect(diff).not.toContainText(/Working-tree-only\schange/);

    await diff.scrollIntoViewIfNeeded();
    await desktop.screenshot(test.info().outputPath("mission-diff-staged.png"));

    diff = await openFileDiff(changes, "README.txt");
    const workingReadme = fileDisclosure(changes, "README.txt");

    await expect(diff).toContainText(/Edited\soutside\sChef/);
    await expect(diff).toContainText(/Working-tree-only\schange/);
    await expect(diff).not.toContainText(/Committed\scontent/);
    await expect(stagedReadme.trigger).toHaveAttribute("aria-expanded", "true");
    await expect(stagedReadme.diff).toBeVisible();
    await expect(stagedReadme.diff).toContainText(/Committed\scontent/);
    await expect(stagedReadme.diff).not.toContainText(/Working-tree-only\schange/);

    await stagedReadme.trigger.focus();
    await stagedReadme.trigger.press("Space");

    await expect(stagedReadme.trigger).toHaveAttribute("aria-expanded", "false");
    await expect(stagedReadme.trigger).toBeFocused();
    await expect(stagedReadme.diff).toHaveCount(0);

    await expectFileCounts(changes, "README.txt", 1, 1, true);
    await expectFileCounts(changes, "README.txt", 2, 1);

    await expect(workingReadme.trigger).toHaveAttribute("aria-expanded", "true");
    await expect(workingReadme.diff).toBeVisible();
    await expect(workingReadme.diff).toContainText(/Working-tree-only\schange/);

    await stagedReadme.trigger.press("Enter");

    await expect(stagedReadme.trigger).toHaveAttribute("aria-expanded", "true");
    await expect(stagedReadme.trigger).toBeFocused();
    await expect(stagedReadme.diff).toContainText(/Committed\scontent/);
    await expect(workingReadme.diff).toContainText(/Working-tree-only\schange/);

    await writeFile(
      path.join(frontendWorkspace.workspacePath, "README.txt"),
      "Working-tree-only change\nOnly working tree extra\nRefreshed working tree without staging\n",
    );

    await changes.getByRole("button", { name: "Refresh changes", exact: true }).click();

    await expect(stagedReadme.trigger).toHaveAttribute("aria-expanded", "true");
    await expect(workingReadme.trigger).toHaveAttribute("aria-expanded", "true");
    await expect(stagedReadme.diff).toBeVisible();
    await expect(workingReadme.diff).toBeVisible();
    await expect(stagedReadme.diff).toContainText(/Committed\scontent/);
    await expect(stagedReadme.diff).toContainText(/Edited\soutside\sChef/);
    await expect(stagedReadme.diff).not.toContainText(/Refreshed\sworking\stree/);
    await expect(workingReadme.diff).toContainText(/Refreshed\sworking\stree\swithout\sstaging/);
    await expect(workingReadme.diff).not.toContainText(/Committed\scontent/);

    await expectFileCounts(changes, "README.txt", 1, 1, true);
    await expectFileCounts(changes, "README.txt", 3, 1);

    expect(
      (await workspaceChanges(window, missionId, frontend.id))
        .filter((file) => file.path === "README.txt")
        .sort((left, right) => Number(right.staged) - Number(left.staged))
        .map((file) => ({ staged: file.staged, lineChanges: file.lineChanges })),
    ).toEqual([
      { staged: true, lineChanges: { additions: 1, deletions: 1 } },
      { staged: false, lineChanges: { additions: 3, deletions: 1 } },
    ]);

    await diff.scrollIntoViewIfNeeded();
    await desktop.screenshot(test.info().outputPath("mission-diff-working-tree.png"));

    const stagedDiff = await request(window, {
      type: "workspace-file-diff",
      missionId,
      repositoryId: frontend.id,
      path: "README.txt",
      staged: true,
    });

    expect(stagedDiff).toMatchObject({
      type: "workspace-file-diff",
      diff: { original: "Committed content\n", modified: "Edited outside Chef\n" },
    });

    await writeFile(
      path.join(frontendWorkspace.workspacePath, "README.txt"),
      "Committed content\n",
    );

    git(frontendWorkspace.workspacePath, "add", "README.txt");
    git(frontendWorkspace.workspacePath, "mv", "README.txt", "renamed.txt");
    const renamed = await request(window, {
      type: "workspace-file-diff",
      missionId,
      repositoryId: frontend.id,
      path: "renamed.txt",
      staged: true,
    });

    expect(renamed).toMatchObject({
      type: "workspace-file-diff",
      diff: {
        file: { path: "renamed.txt", originalPath: "README.txt", status: "renamed", staged: true },
        original: "Committed content\n",
        modified: "Committed content\n",
      },
    });

    await changes.getByRole("button", { name: "Refresh changes", exact: true }).click();

    expect(
      (await workspaceChanges(window, missionId, frontend.id)).find(
        (file) => file.path === "renamed.txt" && file.staged,
      ),
    ).toEqual({
      path: "renamed.txt",
      originalPath: "README.txt",
      status: "renamed",
      staged: true,
      lineChanges: { additions: 0, deletions: 0 },
    });

    await expectFileCounts(changes, "renamed.txt", 0, 0, true);

    await expect(
      fileDisclosure(changes, "renamed.txt", true).row.getByRole("img", {
        name: "Renamed",
        exact: true,
      }),
    ).toBeVisible();

    diff = await openFileDiff(changes, "renamed.txt", true);

    await expect(diff).toContainText("README.txt → renamed.txt");
    await expect(diff).toContainText(/Committed\scontent/);

    const backendBranch = git(backendWorkspace.workspacePath, "symbolic-ref", "--short", "HEAD");

    await writeFile(
      path.join(backendWorkspace.workspacePath, "README.txt"),
      "Original line\nUnchanged line\n",
    );

    await mkdir(path.join(backendWorkspace.workspacePath, "nested"));
    git(backendWorkspace.workspacePath, "mv", "README.txt", "nested/README.txt");
    commit(backendWorkspace.workspacePath, "Move the conflicted file into a directory");

    git(backendWorkspace.workspacePath, "checkout", "-b", "fixture-delete");
    git(backendWorkspace.workspacePath, "rm", "nested/README.txt");
    commit(backendWorkspace.workspacePath, "Delete on the other branch");
    git(backendWorkspace.workspacePath, "checkout", backendBranch);
    await writeFile(
      path.join(backendWorkspace.workspacePath, "nested/README.txt"),
      "Ours survives in the index\n",
    );

    git(backendWorkspace.workspacePath, "add", "nested/README.txt");
    commit(backendWorkspace.workspacePath, "Modify on the Mission branch");
    const merge = spawnSync(
      "git",
      [
        "-C",
        backendWorkspace.workspacePath,
        "-c",
        "user.name=Chef test",
        "-c",
        "user.email=test@example.invalid",
        "merge",
        "--no-edit",
        "fixture-delete",
      ],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_CONFIG_SYSTEM: "/dev/null",
          GIT_CONFIG_NOSYSTEM: "1",
        },
      },
    );

    expect(merge.status).toBe(1);

    await unlink(path.join(backendWorkspace.workspacePath, "nested/README.txt"));
    await rmdir(path.join(backendWorkspace.workspacePath, "nested"));
    const conflict = await request(window, {
      type: "workspace-file-diff",
      missionId,
      repositoryId: backend.id,
      path: "nested/README.txt",
      staged: false,
    });

    expect(conflict).toMatchObject({
      type: "workspace-file-diff",
      diff: {
        file: { status: "conflicted", staged: false },
        original: "Ours survives in the index\n",
        modified: "",
      },
    });

    const cleanId = await start(
      window,
      selected,
      "Review the unchanged checkout",
      [frontend.id],
      "checkout",
    );

    const clean = await finished(window, cleanId);
    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, clean.id);

    await addPane(window, "Changes");

    const cleanChanges = window.getByRole("region", { name: "Git changes", exact: true });

    await expect(
      cleanChanges.getByText("No changes in this workspace.", { exact: true }),
    ).toBeVisible();

    await expect(cleanChanges.getByRole("region", { name: "File diff", exact: true })).toHaveCount(
      0,
    );

    const empty = await project(window, []);
    const emptyId = await start(window, empty, "Discuss the product", []);
    await finished(window, emptyId);
    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, emptyId);

    await addPane(window, "Changes");

    await expect(
      cleanChanges.getByText(
        "This mission has no prepared workspace. Git changes need a Repository workspace.",
        { exact: true },
      ),
    ).toBeVisible();

    await expect(cleanChanges.getByRole("region", { name: "File diff", exact: true })).toHaveCount(
      0,
    );

    expect(remoteRequests).toEqual([]);
  });
});

for (const repositoryCount of [1, 2]) {
  test(`thread Missions expose terminal opening with ${repositoryCount} prepared workspaces`, async () => {
    test.skip(process.platform === "win32", "Uses a real POSIX shell");
    await withPiDesktop(async (desktop) => {
      const repositories = Array.from({ length: repositoryCount }, (_, index) =>
        path.join(desktop.directory, `terminal-repository-${index}`),
      );

      for (const repository of repositories) await commitFixture(repository);
      const environment = {
        SHELL: "/bin/sh",
        ENV: "/dev/null",
      };

      let window = await desktop.launch(environment);
      const selected = await project(window, repositories);
      const missionId = await start(
        window,
        selected,
        "Open a shell in the mentioned Repositories",
        selected.repositories.map((item) => item.id),
      );

      const mission = await finished(window, missionId);
      const workspace = mission.workspaces.at(-1)!;
      const repository = selected.repositories.find((item) => item.id === workspace.repositoryId)!;
      await window.evaluate((id) => {
        location.hash = `/missions/${id}`;
      }, mission.id);

      await expect(window.getByRole("heading", { name: mission.name, exact: true })).toBeVisible();

      async function showTerminal() {
        const pane = window.getByRole("region", { name: "Terminal 1 pane", exact: true });

        await expect(pane).toBeVisible();

        const choice = pane.getByRole("combobox", {
          name: "Workspace for Terminal 1",
          exact: true,
        });

        if (repositoryCount > 1 && (await choice.isEnabled())) {
          await choice.click();
          await window.getByRole("option", { name: repository.name, exact: true }).click();
        }
      }

      async function input(command: string) {
        const textbox = window.getByRole("textbox", { name: "Terminal input", exact: true });

        await expect(textbox).toBeEnabled();

        await textbox.focus();
        await textbox.pressSequentially(command);
        await textbox.press("Enter");
      }

      await addPane(window, "Terminal");
      await showTerminal();
      const terminal = () => window.getByRole("textbox", { name: "Terminal input", exact: true });
      const terminalPane = () =>
        window.getByRole("region", { name: "Terminal 1 pane", exact: true });

      await expect(terminal()).toBeEnabled();

      await input("CHEF_TASK_STATE=terminal-alive; printf 'workspace:%s\\n' \"$PWD\"");

      await expect(window.locator(".xterm-accessibility-tree")).toContainText(
        `workspace:${workspace.workspacePath}`,
      );

      const terminalSessions = async () =>
        (await snapshot(window)).sessions.filter(
          (item): item is TerminalSession =>
            item.kind === "terminal" && item.missionId === mission.id,
        );

      const [session] = await terminalSessions();

      expect(session?.repositoryId).toBe(repository.id);
      expect(session?.status).toBe("running");

      await addPane(window, "Changes");

      await expect(window.getByRole("region", { name: "Git changes", exact: true })).toBeVisible();
      await expect(
        window.getByRole("textbox", { name: "Terminal input", exact: true }),
      ).toBeEnabled();

      expect(await terminalSessions()).toEqual([session]);

      await showTerminal();

      await expect(terminal()).toBeEnabled();

      await input("printf 'tab-restored:%s\\n' \"$CHEF_TASK_STATE\"");

      await expect(window.locator(".xterm-accessibility-tree")).toContainText(
        "tab-restored:terminal-alive",
      );

      await window.getByRole("link", { name: "New mission", exact: true }).click();
      await window.getByRole("link", { name: mission.name, exact: true }).click();
      await showTerminal();

      await expect(terminal()).toBeEnabled();
      await expect(window.locator(".xterm-accessibility-tree")).toContainText(
        `workspace:${workspace.workspacePath}`,
      );

      await window.reload();
      await showTerminal();

      await expect(terminal()).toBeEnabled();

      await input("printf 'restored:%s\\n' \"$CHEF_TASK_STATE\"");

      await expect(window.locator(".xterm-accessibility-tree")).toContainText(
        "restored:terminal-alive",
      );

      if (repositoryCount === 1) {
        await desktop.resize(720, 600);
        await window.getByLabel("Message", { exact: true }).scrollIntoViewIfNeeded();

        await expect(window.getByLabel("Message", { exact: true })).toBeInViewport();
        await expect
          .poll(() =>
            window
              .getByRole("region", { name: "Thread transcript", exact: true })
              .evaluate((element) => element.clientHeight),
          )
          .toBeGreaterThan(0);

        await window
          .getByRole("textbox", { name: "Terminal input", exact: true })
          .scrollIntoViewIfNeeded();

        await expect(
          window.getByRole("textbox", { name: "Terminal input", exact: true }),
        ).toBeInViewport();

        await desktop.screenshot(test.info().outputPath("thread-terminal-narrow.png"));
        await desktop.resize(1280, 900, 2);
        await terminal().scrollIntoViewIfNeeded();

        await expect(terminal()).toBeInViewport();

        await expect
          .poll(() => window.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
          .toBe(true);

        await desktop.screenshot(test.info().outputPath("thread-terminal-zoom.png"));
        await desktop.resize(1280, 900);
      }

      await desktop.close();
      window = await desktop.launch(environment);
      await window.evaluate((id) => {
        location.hash = `/missions/${id}`;
      }, mission.id);

      await showTerminal();

      await expect(terminal()).toBeEnabled();

      await input("printf 'desktop-restored:%s\\n' \"$CHEF_TASK_STATE\"");

      await expect(window.locator(".xterm-accessibility-tree")).toContainText(
        "desktop-restored:terminal-alive",
      );

      expect(await terminalSessions()).toEqual([
        expect.objectContaining({ id: session!.id, executionId: session!.executionId }),
      ]);

      expect((await terminalSessions())[0]?.status).toBe("running");

      await stopTerminal(window, terminalPane());

      await startNewShell(terminalPane());

      await expect(terminal()).toBeEnabled();

      // SAFETY: the terminal input stays enabled while the new shell starts, so the replacement Session is awaited rather than read once.
      await expect.poll(async () => (await terminalSessions()).at(-1)?.id).not.toBe(session!.id);

      const replacement = (await terminalSessions()).at(-1)!;

      expect(replacement.repositoryId).toBe(repository.id);
      await expect(terminalPane().locator("[data-session-id]")).toHaveAttribute(
        "data-session-id",
        replacement.id,
      );

      await stopTerminal(window, terminalPane());
    });
  });
}

test("Mission workspace keeps independent shells and thread while splitting, moving, closing and restoring panes", async () => {
  test.skip(process.platform === "win32", "Uses a real POSIX shell");
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop) => {
    const repositories = ["engine", "docs"].map((name) => path.join(desktop.directory, name));

    for (const repository of repositories) await commitFixture(repository);
    const environment = {
      SHELL: "/bin/sh",
      ENV: "/dev/null",
    };

    let window = await desktop.launch(environment);
    await desktop.resize(1600, 760);
    const selected = await project(window, repositories);
    const engine = selected.repositories.find((item) => item.name === "engine")!;
    const docs = selected.repositories.find((item) => item.name === "docs")!;
    const first = await finished(
      window,
      await start(window, selected, "Work in @engine and @docs", [engine.id, docs.id]),
    );

    const second = await finished(window, await start(window, selected, "Only @docs", [docs.id]));
    const layoutOf = async (missionId = first.id) =>
      (await snapshot(window)).missions.find((item) => item.id === missionId)!.layout;

    const pane = (title: string) =>
      window.getByRole("region", { name: `${title} pane`, exact: true });

    const output = (title: string) => pane(title).locator(".xterm-accessibility-tree");
    const choose = async (title: string, repository: string) => {
      await pane(title)
        .getByRole("combobox", { name: `Workspace for ${title}`, exact: true })
        .click();

      await window.getByRole("option", { name: repository, exact: true }).click();
    };

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, first.id);

    await expect(pane("Thread")).toBeVisible();

    await paneAction(window, "Thread", "Split below");
    await window.getByRole("button", { name: "Add Terminal tab", exact: true }).click();

    await expect(
      pane("Terminal 1").getByRole("textbox", { name: "Terminal input", exact: true }),
    ).toHaveCount(0);

    await choose("Terminal 1", "engine");
    await terminalInput(
      pane("Terminal 1"),
      'CHEF_PANEL=first; printf \'identity:%s:%s\\n\' "$$" "$CHEF_PANEL"',
    );

    await expect(output("Terminal 1")).toContainText(/identity:\d+:first/);

    const firstPid = /identity:(\d+):first/.exec(await output("Terminal 1").innerText())![1]!;

    await paneAction(window, "Terminal 1", "Split right");
    await window.getByRole("button", { name: "Add Terminal tab", exact: true }).click();
    await choose("Terminal 2", "engine");
    await terminalInput(
      pane("Terminal 2"),
      'printf \'inherited:%s\\n\' "${CHEF_PANEL:-unset}"; CHEF_PANEL=second; printf \'identity:%s:%s\\n\' "$$" "$CHEF_PANEL"',
    );

    await expect(output("Terminal 2")).toContainText("inherited:unset");
    await expect(output("Terminal 2")).toContainText(/identity:\d+:second/);

    const secondPid = /identity:(\d+):second/.exec(await output("Terminal 2").innerText())![1]!;

    expect(secondPid).not.toBe(firstPid);

    await paneAction(window, "Terminal 2", "Split below");
    await window.getByRole("button", { name: "Add Terminal tab", exact: true }).click();
    await choose("Terminal 3", "docs");
    await terminalInput(pane("Terminal 3"), "printf 'workspace:%s\\n' \"$PWD\"");

    await expect(output("Terminal 3")).toContainText(
      `workspace:${first.workspaces.find((item) => item.repositoryId === docs.id)!.workspacePath}`,
    );

    const terminals = (await snapshot(window)).sessions.filter(
      (item): item is TerminalSession => item.kind === "terminal" && item.missionId === first.id,
    );

    expect(terminals).toHaveLength(3);
    expect(new Set(terminals.map((item) => item.id)).size).toBe(3);
    expect(new Set(terminals.map((item) => item.executionId)).size).toBe(3);
    expect(terminals.filter((item) => item.repositoryId === engine.id)).toHaveLength(2);
    expect(terminals.filter((item) => item.repositoryId === docs.id)).toHaveLength(1);
    await expect
      .poll(async () => new Set((await layoutOf()).splits.map((split) => split.orientation)).size)
      .toBe(2);

    const left = await pane("Terminal 1").boundingBox();
    const right = await pane("Terminal 2").boundingBox();
    const below = await pane("Terminal 3").boundingBox();

    expect(right!.x).toBeGreaterThan(left!.x);
    expect(below!.y).toBeGreaterThan(right!.y);

    await terminalInput(pane("Terminal 1"), "printf 'size-before:%s\\n' \"$(stty size)\"");

    await expect(output("Terminal 1")).toContainText(/size-before:\d+ \d+/);

    const beforeSize = /size-before:(\d+ \d+)/.exec(await output("Terminal 1").innerText())![1]!;
    const divider = window
      .getByRole("separator", { name: "Resize panes", exact: true })
      .and(window.locator('[aria-orientation="vertical"]'));

    const dividerBounds = await divider.boundingBox();
    const dividerX = dividerBounds!.x + dividerBounds!.width / 2;
    const dividerY = dividerBounds!.y + dividerBounds!.height / 2;
    const pointerLayout = await layoutOf();
    await window.mouse.move(dividerX, dividerY);
    await window.mouse.down();
    await window.mouse.move(dividerX + 100, dividerY, { steps: 6 });
    await window.mouse.up();

    await expect
      .poll(async () => (await layoutOf()).splits.map((split) => split.ratio))
      .not.toEqual(pointerLayout.splits.map((split) => split.ratio));

    await terminalInput(pane("Terminal 1"), "printf 'size-after:%s\\n' \"$(stty size)\"");

    await expect(output("Terminal 1")).toContainText(/size-after:\d+ \d+/);
    expect(/size-after:(\d+ \d+)/.exec(await output("Terminal 1").innerText())![1]).not.toBe(
      beforeSize,
    );

    const draft = "Keep this unsent draft while rearranging";
    await pane("Thread").getByLabel("Message", { exact: true }).fill(draft);
    const beforeDrag = await layoutOf();
    await beginPaneDrag(window, "Thread");
    await window.mouse.move(1, 1);
    await window.mouse.up();

    expect(await layoutOf()).toEqual(beforeDrag);
    await expect(pane("Thread").getByLabel("Message", { exact: true })).toHaveText(draft);

    await beginPaneDrag(window, "Thread");
    const ownBounds = await pane("Thread").boundingBox();
    await window.mouse.move(
      ownBounds!.x + ownBounds!.width - 24,
      ownBounds!.y + ownBounds!.height / 2,
    );

    await window.mouse.up();

    expect(await layoutOf()).toEqual(beforeDrag);

    await beginPaneDrag(window, "Thread");
    let targetBounds = await pane("Terminal 1").boundingBox();
    await window.mouse.move(
      targetBounds!.x + targetBounds!.width - 24,
      targetBounds!.y + targetBounds!.height / 2,
      { steps: 6 },
    );

    await window.mouse.move(
      targetBounds!.x + targetBounds!.width - 25,
      targetBounds!.y + targetBounds!.height / 2,
    );

    const movement = window.getByRole("status", { name: "Pane movement", exact: true });

    await expect(movement).toHaveText(
      "Thread: right of Terminal 1. Enter to drop, Escape to cancel.",
    );

    await window.keyboard.press("Escape");
    await window.mouse.up();

    expect(await layoutOf()).toEqual(beforeDrag);

    await beginPaneDrag(window, "Thread");
    targetBounds = await pane("Terminal 1").boundingBox();
    await window.mouse.move(
      targetBounds!.x + targetBounds!.width - 24,
      targetBounds!.y + targetBounds!.height / 2,
      { steps: 6 },
    );

    await window.mouse.move(
      targetBounds!.x + targetBounds!.width - 25,
      targetBounds!.y + targetBounds!.height / 2,
    );

    await expect(movement).toHaveText(
      "Thread: right of Terminal 1. Enter to drop, Escape to cancel.",
    );

    await desktop.screenshot(test.info().outputPath("mission-workspace-drag-preview.png"));
    const preview = pane("Terminal 1").getByText("Drop right", { exact: true });

    await expect(preview).toBeInViewport();

    const previewBounds = await preview.boundingBox();

    expect(previewBounds!.y).toBeGreaterThanOrEqual(targetBounds!.y);
    expect(previewBounds!.y + previewBounds!.height).toBeLessThanOrEqual(
      targetBounds!.y + targetBounds!.height,
    );

    await window.mouse.up();

    await expect
      .poll(async () => (await pane("Thread").boundingBox())!.x)
      .toBeGreaterThan((await pane("Terminal 1").boundingBox())!.x);

    expect(await layoutOf()).not.toEqual(beforeDrag);
    await expect(pane("Thread").getByLabel("Message", { exact: true })).toHaveText(draft);

    await paneAction(window, "Thread", "Close pane");

    await expect(pane("Thread")).toHaveCount(0);

    await addPane(window, "Reopen Thread");

    await expect(pane("Thread").getByLabel("Message", { exact: true })).toHaveText(draft);

    const dragHandle = window.getByRole("button", { name: "Drag pane: Thread", exact: true });
    const beforeKeyboard = await layoutOf();
    await dragHandle.focus();
    await dragHandle.press("Space");
    await dragHandle.press("ArrowRight");

    await expect(movement).toHaveText(
      "Thread: above of Terminal 1. Enter to drop, Escape to cancel.",
    );

    await dragHandle.press("Escape");

    await expect(dragHandle).toBeFocused();
    expect(await layoutOf()).toEqual(beforeKeyboard);

    await dragHandle.press("Space");
    await dragHandle.press("ArrowRight");
    await dragHandle.press("Enter");

    await expect
      .poll(async () => (await pane("Thread").boundingBox())!.y)
      .toBeLessThan((await pane("Terminal 1").boundingBox())!.y);

    await expect(dragHandle).toBeFocused();

    await expect(pane("Thread").getByLabel("Message", { exact: true })).toHaveText(draft);

    await paneAction(window, "Terminal 2", "Close pane");

    await expect(pane("Terminal 2")).toHaveCount(0);
    expect((await snapshot(window)).sessions.filter((item) => item.missionId === first.id)).toEqual(
      terminals,
    );

    await addPane(window, "Reopen Terminal 2");
    await terminalInput(pane("Terminal 2"), 'printf \'reopened:%s:%s\\n\' "$$" "$CHEF_PANEL"');

    await expect(output("Terminal 2")).toContainText(`reopened:${secondPid}:second`);

    await terminalInput(pane("Terminal 1"), 'printf \'independent:%s:%s\\n\' "$$" "$CHEF_PANEL"');

    await expect(output("Terminal 1")).toContainText(`independent:${firstPid}:first`);

    await window.keyboard.press("Shift+Escape");

    await expect(
      pane("Terminal 1").getByRole("region", { name: "Terminal", exact: true }),
    ).toBeFocused();

    const separator = window.getByRole("separator", { name: "Resize panes", exact: true }).first();
    const before = await layoutOf();
    const beforeValue = await separator.getAttribute("aria-valuenow");
    await separator.focus();
    await separator.press(
      (await separator.getAttribute("aria-orientation")) === "vertical"
        ? "ArrowRight"
        : "ArrowDown",
    );

    await expect(separator).not.toHaveAttribute("aria-valuenow", beforeValue!);
    await expect
      .poll(async () => (await layoutOf()).splits.map((split) => split.ratio))
      .not.toEqual(before.splits.map((split) => split.ratio));

    await writeFile(
      path.join(
        first.workspaces.find((item) => item.repositoryId === engine.id)!.workspacePath,
        "README.txt",
      ),
      "Panel edit\n",
    );

    await addPane(window, "Changes");
    const engineChanges = pane("Changes 1").getByRole("region", {
      name: "engine changes",
      exact: true,
    });

    const docsChanges = pane("Changes 1").getByRole("region", {
      name: "docs changes",
      exact: true,
    });

    const diff = () =>
      fileDisclosure(
        pane("Changes 1").getByRole("region", { name: "engine changes", exact: true }),
        "README.txt",
      ).diff;

    const tab = (name: string) =>
      pane("Changes 1").getByRole("tab", { name: new RegExp(`^${name}`) });

    await tab("engine").click();
    await openFileDiff(engineChanges, "README.txt");

    await expect(diff()).toContainText(/Panel\sedit/);

    await tab("docs").click();

    await expect(diff()).toBeHidden();
    await expect(fileDisclosure(docsChanges, "README.txt").diff).toHaveCount(0);
    await expect(
      docsChanges.getByText("No changes in this workspace.", { exact: true }),
    ).toBeVisible();

    await tab("engine").click();

    await expect(diff()).toContainText(/Panel\sedit/);
    await expect(
      pane("Terminal 1").getByRole("combobox", { name: "Workspace for Terminal 1", exact: true }),
    ).toHaveText("engine");

    const reviewTrigger = fileDisclosure(engineChanges, "README.txt").trigger;
    await openFileDiff(engineChanges, "README.txt");
    await reviewTrigger.click();

    await expect(reviewTrigger).toHaveAttribute("aria-expanded", "false");

    await openFileDiff(engineChanges, "README.txt");

    const review = (await snapshot(window)).sessions.find(
      (item): item is DiffSession =>
        item.kind === "diff" && item.missionId === first.id && item.repositoryId === engine.id,
    )!;

    expect(review.file).toEqual({ path: "README.txt", staged: false });

    await paneAction(window, "Changes 1", "Close pane");
    await addPane(window, "Reopen Changes 1");

    await expect(diff()).toContainText(/Panel\sedit/);

    const saved = await layoutOf();
    await desktop.screenshot(test.info().outputPath("mission-workspace-split.png"));

    for (const [width, height, zoom] of [
      [720, 600, 1],
      [1280, 900, 2],
    ] as const) {
      await desktop.resize(width, height, zoom);

      for (const title of ["Thread", "Terminal 1", "Terminal 2", "Terminal 3", "Changes 1"]) {
        await expect
          .poll(() => pane(title).evaluate((element) => element.scrollWidth <= element.clientWidth))
          .toBe(true);

        const controls = [
          pane(title).getByRole("button", { name: `Drag pane: ${title}`, exact: true }),
          pane(title).getByRole("button", { name: `Pane actions for ${title}`, exact: true }),
        ];

        for (const control of controls) {
          await control.scrollIntoViewIfNeeded();

          await expect(control).toBeInViewport();
          await expect
            .poll(() =>
              control.evaluate((element) => {
                const rect = element.getBoundingClientRect();

                return element.contains(
                  document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2),
                );
              }),
            )
            .toBe(true);
        }
      }

      expect(await layoutOf()).toEqual(saved);

      await desktop.screenshot(
        test.info().outputPath(`mission-workspace-${zoom === 2 ? "zoom" : "narrow"}.png`),
      );
    }

    await desktop.resize(1600, 760);

    expect(await layoutOf()).toEqual(saved);

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, second.id);

    await expect(window.getByRole("heading", { name: second.name, exact: true })).toBeVisible();
    await expect(window.locator(".xterm")).toHaveCount(0);
    await expect(pane("Terminal 2")).toHaveCount(0);

    await addPane(window, "Changes");

    await expect(
      pane("Changes 1").getByText("No changes in this workspace.", { exact: true }),
    ).toBeVisible();

    await expect(diff()).toHaveCount(0);

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, first.id);

    await expect(diff()).toContainText(/Panel\sedit/);
    expect(await layoutOf()).toEqual(saved);

    await window.reload();

    await expect(diff()).toContainText(/Panel\sedit/);
    expect(await layoutOf()).toEqual(saved);

    await desktop.close();
    window = await desktop.launch(environment);

    await expect(window).toHaveURL(new RegExp(`#/missions/${first.id}$`));
    await expect(diff()).toContainText(/Panel\sedit/);
    expect(await layoutOf()).toEqual(saved);

    for (const [title, pid, variable] of [
      ["Terminal 1", firstPid, "first"],
      ["Terminal 2", secondPid, "second"],
    ] as const) {
      await terminalInput(pane(title), 'printf \'restored:%s:%s\\n\' "$$" "$CHEF_PANEL"');

      await expect(output(title)).toContainText(`restored:${pid}:${variable}`);
    }

    expect(
      (await snapshot(window)).sessions.filter(
        (item) => item.kind === "terminal" && item.missionId === first.id,
      ),
    ).toEqual(terminals);

    await stopTerminal(window, pane("Terminal 2"));

    await expect(pane("Terminal 2").locator(".xterm-accessibility-tree")).toContainText(
      "Press Enter to start a new shell.",
    );

    await terminalInput(pane("Terminal 1"), "printf 'sibling:%s\\n' \"$CHEF_PANEL\"");

    await expect(output("Terminal 1")).toContainText("sibling:first");

    await window.getByRole("link", { name: "New mission", exact: true }).click();

    await expect(window).toHaveURL(/#\/(\?.*)?$/);

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, first.id);

    await expect(pane("Thread")).toBeVisible();

    await window.evaluate(() => {
      location.hash = "/settings/general";
    });

    await window.reload();

    await expect(window).toHaveURL(/#\/settings\/general$/);

    await desktop.close();
    await desktop.stopDaemon();
    window = await desktop.launch(environment);

    await expect(window).toHaveURL(new RegExp(`#/missions/${first.id}$`));
    await expect(output("Terminal 1")).toContainText("sibling:first");

    let history = "";
    let cursor = 0;
    let watermark: number | undefined;

    do {
      const replay = await request(window, {
        type: "attach-terminal",
        sessionId: terminals[0]!.id,
        after: cursor,
        through: watermark,
      });

      if (replay.type !== "terminal-replay") throw new Error("Expected durable shell history");
      watermark ??= replay.replay.watermark;
      cursor = replay.replay.cursor;
      history += replay.replay.events
        .flatMap((event) => (event.type === "data" ? [event.data] : []))
        .join("");
    } while (cursor < watermark);

    expect(history).toContain(`independent:${firstPid}:first`);
    expect(
      (await snapshot(window)).sessions.find(
        (item): item is TerminalSession => item.kind === "terminal" && item.id === terminals[0]!.id,
      )?.status,
    ).toBe("interrupted");

    await startNewShell(pane("Terminal 1"));

    await terminalInput(
      pane("Terminal 1"),
      'printf \'fresh:%s:%s\\n\' "$$" "${CHEF_PANEL:-unset}"',
    );

    await expect(output("Terminal 1")).toContainText(/fresh:\d+:unset/);
    await expect(output("Terminal 1")).not.toContainText(`fresh:${firstPid}:`);

    await stopTerminal(window, pane("Terminal 1"));
  });
});

test("Mission layout rejects malformed trees and foreign workspace or Session references without changing the saved workspace", async () => {
  test.skip(process.platform === "win32", "Uses a real POSIX shell");
  await withPiDesktop(async (desktop) => {
    const repositories = ["engine", "docs"].map((name) => path.join(desktop.directory, name));

    for (const repository of repositories) await commitFixture(repository);
    const window = await desktop.launch({
      SHELL: "/bin/sh",
      ENV: "/dev/null",
    });

    const selected = await project(window, repositories);
    const [engine, docs] = selected.repositories;
    const first = await finished(
      window,
      await start(window, selected, "Both workspaces", [engine!.id, docs!.id]),
    );

    const second = await finished(
      window,
      await start(window, selected, "Only engine", [engine!.id]),
    );

    const opened = await request(window, {
      type: "open-terminal",
      missionId: first.id,
      repositoryId: engine!.id,
      rows: 24,
      cols: 80,
    });

    if (opened.type !== "terminal-opened") throw new Error("Expected real terminal");
    const baseline: MissionLayout = {
      rootId: "split",
      panes: [
        { id: "thread", kind: "thread", repositoryId: null, sessionId: null },
        {
          id: "terminal",
          kind: "terminal",
          repositoryId: engine!.id,
          sessionId: opened.session.id,
        },
      ],
      groups: [
        { id: "thread", tabIds: ["thread"], activeTabId: "thread" },
        { id: "terminal", tabIds: ["terminal"], activeTabId: "terminal" },
      ],
      splits: [
        { id: "split", orientation: "horizontal", first: "thread", second: "terminal", ratio: 55 },
      ],
    };

    const saved = await request(window, {
      type: "set-mission-layout",
      missionId: first.id,
      layout: baseline,
    });

    expect(saved.type).not.toBe("error");

    const malformed: MissionLayout[] = [
      { ...baseline, rootId: "missing" },
      { ...baseline, splits: [{ ...baseline.splits[0]!, second: "split" }] },
      { ...baseline, splits: [{ ...baseline.splits[0]!, second: "thread" }] },
      {
        ...baseline,
        splits: [
          ...baseline.splits,
          { id: "orphan", orientation: "vertical", first: "thread", second: "terminal", ratio: 50 },
        ],
      },
      {
        ...baseline,
        panes: [...baseline.panes, { ...baseline.panes[1]!, id: "another-terminal" }],
      },
      { ...baseline, panes: [...baseline.panes, { ...baseline.panes[0]!, id: "second-thread" }] },
      {
        ...baseline,
        panes: [
          ...baseline.panes,
          { id: "thread", kind: "terminal", repositoryId: null, sessionId: null },
        ],
      },
      { ...baseline, splits: [{ ...baseline.splits[0]!, ratio: 0 }] },
      {
        ...baseline,
        panes: [
          ...baseline.panes,
          ...Array.from({ length: 31 }, (_, index) => ({
            id: `extra-${index}`,
            kind: "terminal" as const,
            repositoryId: null,
            sessionId: null,
          })),
        ],
      },
      {
        ...baseline,
        panes: [
          ...baseline.panes,
          { id: "changes-a", kind: "changes", repositoryId: engine!.id, sessionId: null },
          { id: "changes-b", kind: "changes", repositoryId: engine!.id, sessionId: null },
        ],
      },
    ];

    for (const layout of malformed) {
      await expect(
        request(window, { type: "set-mission-layout", missionId: first.id, layout }),
      ).rejects.toThrow();

      expect(
        (await snapshot(window)).missions.find((item) => item.id === first.id)!.layout,
      ).toEqual(baseline);
    }

    const foreignSession = await request(window, {
      type: "set-mission-layout",
      missionId: second.id,
      layout: baseline,
    });

    expect(foreignSession).toMatchObject({ type: "error" });

    const wrongRepository = await request(window, {
      type: "set-mission-layout",
      missionId: first.id,
      layout: {
        ...baseline,
        panes: baseline.panes.map((pane) =>
          pane.kind === "terminal" ? { ...pane, repositoryId: docs!.id } : pane,
        ),
      },
    });

    expect(wrongRepository).toMatchObject({ type: "error" });

    const foreignWorkspace = await request(window, {
      type: "set-mission-layout",
      missionId: second.id,
      layout: {
        ...baseline,
        panes: baseline.panes.map((pane) =>
          pane.kind === "terminal" ? { ...pane, repositoryId: docs!.id, sessionId: null } : pane,
        ),
      },
    });

    expect(foreignWorkspace).toMatchObject({ type: "error" });
    expect((await snapshot(window)).missions.find((item) => item.id === second.id)!.layout).toEqual(
      second.layout,
    );

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, first.id);

    await window.reload();

    expect((await snapshot(window)).missions.find((item) => item.id === first.id)!.layout).toEqual(
      baseline,
    );

    await expect(
      window
        .getByRole("region", { name: "Terminal 1 pane", exact: true })
        .getByRole("textbox", { name: "Terminal input", exact: true }),
    ).toBeEnabled();
  });
});

test("previous fixed Mission layout migrates its selected Changes, size and older terminal histories once", async () => {
  test.skip(process.platform === "win32", "Uses a real POSIX shell");
  await withPiDesktop(async (desktop) => {
    const repositories = ["engine", "docs"].map((name) => path.join(desktop.directory, name));

    for (const repository of repositories) await commitFixture(repository);
    const environment = {
      SHELL: "/bin/sh",
      ENV: "/dev/null",
    };

    let window = await desktop.launch(environment);
    const selected = await project(window, repositories);
    const engine = selected.repositories.find((item) => item.name === "engine")!;
    const mission = await finished(
      window,
      await start(
        window,
        selected,
        "Both workspaces",
        selected.repositories.map((item) => item.id),
      ),
    );

    const sessionIds: string[] = [];

    for (const marker of ["older-shell", "latest-shell"]) {
      const opened = await request(window, {
        type: "open-terminal",
        missionId: mission.id,
        repositoryId: engine.id,
        rows: 24,
        cols: 80,
      });

      if (opened.type !== "terminal-opened") throw new Error("Expected real terminal");
      sessionIds.push(opened.session.id);
      await request(window, {
        type: "terminal-input",
        sessionId: opened.session.id,
        data: `printf '%s%s\\n' '${marker.split("-")[0]}-' 'shell'\r`,
      });

      await expect
        .poll(async () => {
          const replay = await request(window, {
            type: "attach-terminal",
            sessionId: opened.session.id,
            after: 0,
          });

          if (replay.type !== "terminal-replay") throw new Error("Expected replay");
          return replay.replay.events
            .filter((event) => event.type === "data")
            .map((event) => event.data)
            .join("");
        })
        .toContain(marker);

      await request(window, { type: "terminate-terminal", sessionId: opened.session.id });
    }

    await writeFile(
      path.join(
        mission.workspaces.find((item) => item.repositoryId === engine.id)!.workspacePath,
        "README.txt",
      ),
      "Migrated diff\n",
    );

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, mission.id);

    await addPane(window, "Changes");
    await window.getByRole("tab", { name: /^engine/ }).click();
    const changes = () => window.getByRole("region", { name: "engine changes", exact: true });
    const diff = () => fileDisclosure(changes(), "README.txt").diff;
    const reviewTrigger = fileDisclosure(changes(), "README.txt").trigger;
    await openFileDiff(changes(), "README.txt");
    await reviewTrigger.click();

    await expect(reviewTrigger).toHaveAttribute("aria-expanded", "false");

    await openFileDiff(changes(), "README.txt");

    await expect(diff()).toContainText(/Migrated\sdiff/);

    await desktop.close();
    await desktop.stopDaemon();
    execFileSync("node", [
      "--input-type=module",
      "-e",
      `
      import { DatabaseSync } from 'node:sqlite';
      const [filename, missionId, repositoryId] = process.argv.slice(1);
      const db = new DatabaseSync(filename);
      ${legacyNamesScript}
      db.exec('BEGIN; ALTER TABLE threads DROP COLUMN layout_json;');
      db.exec("ALTER TABLE threads ADD COLUMN layout_panel TEXT NOT NULL DEFAULT 'terminal';");
      db.exec('ALTER TABLE threads ADD COLUMN layout_size REAL NOT NULL DEFAULT 40;');
      db.exec('ALTER TABLE threads ADD COLUMN layout_repository_id TEXT;');
      db.prepare("UPDATE threads SET layout_panel = 'changes', layout_size = 37, layout_repository_id = ? WHERE id = ?").run(repositoryId, missionId);
      db.exec('COMMIT'); db.close();
      `,
      path.join(desktop.dataDirectory, "chef.sqlite"),
      mission.id,
      engine.id,
    ]);

    window = await desktop.launch(environment);

    await expect(window).toHaveURL(new RegExp(`#/missions/${mission.id}$`));
    await expect(diff()).toContainText(/Migrated\sdiff/);

    const migrated = (await snapshot(window)).missions.find(
      (item) => item.id === mission.id,
    )!.layout;

    expect(migrated.splits).toEqual([
      expect.objectContaining({ orientation: "vertical", ratio: 63 }),
    ]);

    expect(
      migrated.panes
        .filter((pane) => pane.kind === "terminal")
        .map((pane) => pane.sessionId)
        .sort(),
    ).toEqual([...sessionIds].sort());

    await addPane(window, "Reopen Terminal 1");

    await expect(
      window
        .getByRole("region", { name: "Terminal 1 pane", exact: true })
        .locator(".xterm-accessibility-tree"),
    ).toContainText("latest-shell");

    await addPane(window, "Reopen Terminal 2");

    await expect(
      window
        .getByRole("region", { name: "Terminal 2 pane", exact: true })
        .locator(".xterm-accessibility-tree"),
    ).toContainText("older-shell");

    const restored = (await snapshot(window)).missions.find(
      (item) => item.id === mission.id,
    )!.layout;

    await desktop.close();
    await desktop.stopDaemon();
    window = await desktop.launch(environment);

    await expect(
      window
        .getByRole("region", { name: "Terminal 2 pane", exact: true })
        .locator(".xterm-accessibility-tree"),
    ).toContainText("older-shell");

    expect(
      (await snapshot(window)).missions.find((item) => item.id === mission.id)!.layout,
    ).toEqual(restored);

    expect(
      (await snapshot(window)).sessions
        .filter((item) => item.kind === "terminal" && item.missionId === mission.id)
        .map((item) => item.id)
        .sort(),
    ).toEqual([...sessionIds].sort());
  });
});

test("controlled CLI: multiple mentions acquire distinct real worktrees, preserve dirty original checkouts and resume the same thread", async () => {
  await withPiDesktop(async (desktop, pi) => {
    const unrelated = spawn("/bin/sleep", ["3600"], { detached: true, stdio: "ignore" });
    const unrelatedExit = once(unrelated, "exit");
    const unrelatedPid = unrelated.pid;

    if (unrelatedPid === undefined) throw new Error("Unrelated native process did not start");

    await runEffect(
      Effect.tryPromise({
        try: async () => {
          const environment = {
            SHELL: "/bin/sh",
            ENV: "/dev/null",
          };

          const frontend = path.join(desktop.directory, "frontend");
          const backend = path.join(desktop.directory, "backend");
          await commitFixture(frontend);
          await commitFixture(backend);
          await writeFile(path.join(frontend, "README.txt"), "Dirty frontend\n");
          await writeFile(path.join(backend, "untracked.txt"), "Dirty backend\n");
          const originals = [frontend, backend].map((repository) => ({
            repository,
            head: git(repository, "rev-parse", "HEAD"),
            status: git(repository, "status", "--porcelain=v1"),
          }));

          let window = await desktop.launch(environment);
          const selected = await project(window, [frontend, backend]);
          const missionId = await start(
            window,
            selected,
            "Work in @frontend and @backend",
            selected.repositories.map((repository) => repository.id),
          );

          const mission = await finished(window, missionId);

          expect(mission.harnessId).toBe("pi");
          expect(mission.name).toBe("Fixture conversation");
          expect(mission.workspaces).toHaveLength(2);
          expect(new Set(mission.workspaces.map((workspace) => workspace.workspacePath)).size).toBe(
            2,
          );

          for (const workspace of mission.workspaces) {
            const registered = selected.repositories.find(
              (repository) => repository.id === workspace.repositoryId,
            )!;

            expect(workspace.workspacePath).not.toBe(registered.repositoryPath);
            expect(git(workspace.workspacePath, "rev-parse", "--show-toplevel")).toBe(
              workspace.workspacePath,
            );

            expect(git(workspace.workspacePath, "branch", "--show-current")).toBe(workspace.branch);
            expect(git(workspace.workspacePath, "rev-parse", "HEAD")).toBe(
              git(registered.repositoryPath, "rev-parse", "HEAD"),
            );

            expect(await readFile(path.join(workspace.workspacePath, "README.txt"), "utf8")).toBe(
              "Committed content\n",
            );
          }

          const ambiguous = await request(window, {
            type: "open-terminal",
            missionId,
            cols: 80,
            rows: 24,
          });

          expect(ambiguous.type).toBe("error");

          if (ambiguous.type === "error")
            expect(ambiguous.message).toContain("Choose a Repository workspace");

          const opened = await request(window, {
            type: "open-terminal",
            missionId,
            repositoryId: mission.workspaces[1]!.repositoryId,
            cols: 80,
            rows: 24,
          });

          expect(opened).toMatchObject({ type: "terminal-opened" });

          if (opened.type === "terminal-opened") {
            expect(opened.session.repositoryId).toBe(mission.workspaces[1]!.repositoryId);

            const stopped = await request(window, {
              type: "terminate-terminal",
              sessionId: opened.session.id,
            });

            expect(stopped.type).toBe("terminal-ack");

            expect(
              (await snapshot(window)).sessions.find(
                (session): session is TerminalSession =>
                  session.kind === "terminal" && session.id === opened.session.id,
              )?.status,
            ).toBe("interrupted");

            expect(process.kill(unrelatedPid, 0)).toBe(true);
          }

          const before = await events(window, missionId);
          const probe = pi.server.script("Continue the same thread", (_request, step) =>
            [
              {
                toolCall: {
                  name: "bash",
                  arguments: { command: "pwd -P; git rev-parse --show-toplevel" },
                },
              },
              ...originals.map(({ repository }) => ({
                toolCall: {
                  name: "read",
                  arguments: { path: path.join(repository, "README.txt") },
                },
              })),
              { toolCall: { name: "read", arguments: { path: "README.txt" } } },
              { text: "Fixture resumed reply." },
            ].at(step),
          );

          const followUp = await request(window, {
            type: "send-message",
            missionId,
            prompt: "Continue the same thread",
            context: { mentions: [], attachmentIds: [] },
            model: null,
            effort: null,
            approvalMode: "ask",
          });

          expect(followUp.type).toBe("thread-ack");

          const asked = [
            await decideApproval(window, missionId, "allow"),
            await decideApproval(window, missionId, "deny"),
            await decideApproval(window, missionId, "deny"),
          ];

          expect(asked.map((approval) => approval.toolName)).toEqual(["Bash", "Read", "Read"]);

          for (const [index, original] of originals.entries())
            expect(JSON.parse(asked[index + 1]!.input)).toMatchObject({
              path: path.join(original.repository, "README.txt"),
            });

          const after = await finished(window, missionId);

          expect(after.workspaces).toEqual(mission.workspaces);
          expect(after.id).toBe(mission.id);

          const transcript = await events(window, missionId);

          expect(
            transcript
              .filter((event) => event.type === "message-delta")
              .map((event) => event.text)
              .join(""),
          ).toContain("Fixture resumed reply.");

          expect(transcript.slice(0, before.length)).toEqual(before);

          const turns = pi.server.conversationRequests();

          expect(turns).toHaveLength(1 + probe.requests.length);
          expect(probe.requests).toHaveLength(5);
          expect(isResumed(turns[0]!)).toBe(false);

          for (const turn of probe.requests) {
            expect(isResumed(turn)).toBe(true);
            expect(firstUserText(turn)).toBe(firstUserText(turns[0]!));
          }

          const first = mission.workspaces.find(
            (workspace) =>
              workspace.repositoryId ===
              selected.repositories.find((repository) => repository.name === "frontend")!.id,
          )!.workspacePath;

          expect(lastToolResult(probe.requests[1]!)?.trim().split("\n")).toEqual([first, first]);

          for (const turn of probe.requests.slice(2, 4))
            expect(lastToolResult(turn)).toBe("The user denied this request.");

          expect(lastToolResult(probe.requests[4]!)).toContain("Committed content");
          expect(firstUserText(turns[0]!)).toContain(
            `"workingDirectory":{"path":${JSON.stringify(first)}`,
          );

          for (const original of originals) {
            expect(git(original.repository, "rev-parse", "HEAD")).toBe(original.head);
            expect(git(original.repository, "status", "--porcelain=v1")).toBe(original.status);
          }

          await window.evaluate((id) => {
            location.hash = `/missions/${id}`;
          }, missionId);

          await expect(window.getByText("Fixture resumed reply.", { exact: false })).toBeVisible();

          const url = window.url();
          await window.reload();

          await expect(window).toHaveURL(url);
          expect(await events(window, missionId)).toEqual(transcript);

          await desktop.close();
          await desktop.stopDaemon();

          expect(process.kill(unrelatedPid, 0)).toBe(true);

          window = await desktop.launch(environment);
          await window.evaluate((id) => {
            location.hash = `/missions/${id}`;
          }, missionId);

          await expect(
            window.getByRole("heading", { name: mission.name, exact: true }),
          ).toBeVisible();

          expect(await events(window, missionId)).toEqual(transcript);

          const resumed = (await snapshot(window)).missions.find((item) => item.id === missionId);

          expect({ ...resumed, lastReadAt: after.lastReadAt }).toEqual(after);
        },
        catch: (error) => error,
      }).pipe(
        Effect.ensuring(
          Effect.promise(async () => {
            unrelated.kill("SIGKILL");
            await unrelatedExit;
          }),
        ),
      ),
    );
  });
});

test("controlled CLI: a new worktree starts from the base branch chosen under the composer", async () => {
  test.skip(process.platform === "win32", "Uses an isolated POSIX controlled CLI");
  await withPiDesktop(async (desktop) => {
    const repository = path.join(desktop.directory, "engine");

    await commitFixture(repository);
    git(repository, "checkout", "-b", "release");
    await writeFile(path.join(repository, "RELEASE.txt"), "Release work\n");
    git(repository, "add", "RELEASE.txt");
    commit(repository, "Release work");
    const releaseHead = git(repository, "rev-parse", "HEAD");
    git(repository, "checkout", "main");

    const window = await desktop.launch();

    await project(window, [repository]);
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    await window
      .getByRole("combobox", { name: "Base branch for engine: main", exact: true })
      .click();

    await window
      .getByRole("combobox", { name: "Search base branches for engine", exact: true })
      .fill("rel");

    await expect(window.getByRole("option", { name: "main", exact: true })).toBeHidden();

    await window.getByRole("option", { name: "release", exact: true }).click();

    await expect(
      window.getByRole("combobox", { name: "Base branch for engine: release", exact: true }),
    ).toBeVisible();

    await window.getByRole("combobox", { name: "Prompt", exact: true }).fill("Discuss the product");
    await window.getByRole("button", { name: "Start thread", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\/[0-9a-f-]+$/);

    const missionId = new URL(window.url()).hash.split("/").at(-1)!;
    const mission = await finished(window, missionId);
    const workspace = mission.workspaces[0]!;

    expect(git(workspace.workspacePath, "rev-parse", "HEAD")).toBe(releaseHead);
    expect(git(repository, "branch", "--show-current")).toBe("main");
  });
});

test("controlled CLI: a thread opens an existing branch in its own worktree", async () => {
  test.skip(process.platform === "win32", "Uses an isolated POSIX controlled CLI");
  await withPiDesktop(async (desktop) => {
    const repository = path.join(desktop.directory, "engine");

    await commitFixture(repository);
    git(repository, "checkout", "-b", "failing-ci");
    await writeFile(path.join(repository, "BROKEN.txt"), "Broken work\n");
    git(repository, "add", "BROKEN.txt");
    commit(repository, "Broken work");
    const failingHead = git(repository, "rev-parse", "HEAD");
    git(repository, "checkout", "main");
    const heads = () => git(repository, "for-each-ref", "--format=%(refname:short)", "refs/heads");
    const branchesBefore = heads();

    const window = await desktop.launch();

    await project(window, [repository]);
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    await window.getByRole("button", { name: "Workspace: New worktree", exact: true }).click();
    await window.getByRole("menuitemradio", { name: "Existing branch", exact: true }).click();
    await window.getByRole("combobox", { name: "Prompt", exact: true }).fill("Fix the build");
    await window.getByRole("button", { name: "Start thread", exact: true }).click();

    await expect(window.getByText("Choose the branch to open for engine.")).toBeVisible();

    await window
      .getByRole("combobox", { name: "Branch for engine: choose a branch", exact: true })
      .click();

    const checkedOut = window.getByRole("option", { name: /^main/ });

    await expect(window.getByRole("option")).toHaveText([/^main/, "failing-ci"]);
    await expect(checkedOut).toHaveAttribute("aria-disabled", "true");
    await expect(checkedOut).toContainText("checked out");

    const option = (await checkedOut.boundingBox())!;

    await window.mouse.move(option.x + 8, option.y - 20);
    await window.mouse.move(option.x + 24, option.y + option.height / 2, { steps: 5 });

    await expect(
      window.getByText("Already checked out elsewhere. Use Existing checkout instead."),
    ).toBeVisible();

    await window
      .getByRole("combobox", { name: "Search branches for engine", exact: true })
      .fill("main");

    await window.keyboard.press("Enter");

    await expect(
      window.getByRole("combobox", { name: "Branch for engine: choose a branch", exact: true }),
    ).toBeVisible();

    await window
      .getByRole("combobox", { name: "Search branches for engine", exact: true })
      .fill("fail");

    await window.getByRole("option", { name: "failing-ci", exact: true }).click();
    await window.getByRole("button", { name: "Start thread", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\/[0-9a-f-]+$/);

    const missionId = new URL(window.url()).hash.split("/").at(-1)!;
    const mission = await finished(window, missionId);
    const workspace = mission.workspaces[0]!;

    expect(workspace.branch).toBe("failing-ci");
    expect(git(workspace.workspacePath, "rev-parse", "HEAD")).toBe(failingHead);
    expect(git(workspace.workspacePath, "branch", "--show-current")).toBe("failing-ci");
    expect(git(repository, "branch", "--show-current")).toBe("main");
    expect(heads()).toBe(branchesBefore);
  });
});

test("controlled CLI: branch pickers list origin's branches that were never checked out", async () => {
  test.skip(process.platform === "win32", "Uses an isolated POSIX controlled CLI");
  await withPiDesktop(async (desktop) => {
    const repository = path.join(desktop.directory, "engine");
    const remote = path.join(desktop.directory, "engine-remote.git");
    const teammate = path.join(desktop.directory, "teammate");

    await commitFixture(repository);
    git(desktop.directory, "init", "--bare", "--initial-branch=main", remote);
    git(repository, "remote", "add", "origin", remote);
    git(repository, "push", "--quiet", "origin", "main");
    git(desktop.directory, "clone", "--quiet", remote, teammate);
    git(teammate, "checkout", "-b", "remote-only");
    await writeFile(path.join(teammate, "REMOTE.txt"), "Remote work\n");
    git(teammate, "add", "REMOTE.txt");
    commit(teammate, "Remote work");
    git(teammate, "push", "--quiet", "origin", "remote-only");
    const remoteHead = git(teammate, "rev-parse", "HEAD");

    const window = await desktop.launch();

    const created = await project(window, [repository]);
    await window.evaluate((id) => {
      location.hash = `/settings/projects/${id}`;
    }, created.id);

    const base = window.getByRole("combobox", { name: "Base branch of engine", exact: true });

    await expect(base).toBeEnabled();

    await base.click();
    await window
      .getByRole("combobox", { name: "Search base branches of engine", exact: true })
      .fill("remote");

    await expect(window.getByRole("option", { name: "remote-only", exact: true })).toBeVisible();

    await window.keyboard.press("Escape");

    await window.evaluate(() => {
      location.hash = "/";
    });

    await window
      .getByRole("combobox", { name: "Base branch for engine: main", exact: true })
      .click();

    await window.getByRole("option", { name: "remote-only", exact: true }).click();
    await window.getByRole("combobox", { name: "Prompt", exact: true }).fill("Discuss the product");
    await window.getByRole("button", { name: "Start thread", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\/[0-9a-f-]+$/);

    const missionId = new URL(window.url()).hash.split("/").at(-1)!;
    const mission = await finished(window, missionId);

    expect(git(mission.workspaces[0]!.workspacePath, "rev-parse", "HEAD")).toBe(remoteHead);
    expect(git(repository, "branch", "--list", "remote-only")).toBe("");
  });
});

test("controlled CLI: branch pickers answer from local refs while origin is still fetching", async () => {
  test.skip(process.platform === "win32", "Uses an isolated POSIX controlled CLI");
  await withPiDesktop(async (desktop) => {
    const repository = path.join(desktop.directory, "engine");
    const remote = path.join(desktop.directory, "engine-remote.git");
    const slowUploadPack = path.join(desktop.directory, "slow-upload-pack");

    await commitFixture(repository);
    git(desktop.directory, "init", "--bare", "--initial-branch=main", remote);
    git(repository, "remote", "add", "origin", remote);
    git(repository, "push", "--quiet", "origin", "main");
    git(repository, "branch", "release");
    await writeFile(slowUploadPack, '#!/bin/sh\nsleep 60\nexec git upload-pack "$@"\n', {
      mode: 0o755,
    });

    git(repository, "config", "remote.origin.uploadpack", slowUploadPack);

    const window = await desktop.launch();

    await project(window, [repository]);
    await window.getByRole("link", { name: "New mission", exact: true }).click();

    const base = window.getByRole("combobox", {
      name: "Base branch for engine: main",
      exact: true,
    });

    await expect(base).toBeEnabled({ timeout: 5000 });

    await base.click();

    await expect(window.getByRole("option", { name: "release", exact: true })).toBeVisible();
  });
});

test("controlled CLI: a new worktree starts from main even when the checkout is on another branch", async () => {
  test.skip(process.platform === "win32", "Uses an isolated POSIX controlled CLI");
  await withPiDesktop(async (desktop) => {
    const repository = path.join(desktop.directory, "engine");

    await commitFixture(repository);
    const mainHead = git(repository, "rev-parse", "HEAD");
    git(repository, "checkout", "-b", "release");
    await writeFile(path.join(repository, "RELEASE.txt"), "Release work\n");
    git(repository, "add", "RELEASE.txt");
    commit(repository, "Release work");

    const window = await desktop.launch();

    await project(window, [repository]);
    await window.getByRole("link", { name: "New mission", exact: true }).click();

    await expect(
      window.getByRole("combobox", { name: "Base branch for engine: main", exact: true }),
    ).toBeVisible();

    await window.getByRole("combobox", { name: "Prompt", exact: true }).fill("Discuss the product");
    await window.getByRole("button", { name: "Start thread", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\/[0-9a-f-]+$/);

    const missionId = new URL(window.url()).hash.split("/").at(-1)!;
    const mission = await finished(window, missionId);

    expect(git(mission.workspaces[0]!.workspacePath, "rev-parse", "HEAD")).toBe(mainHead);
    expect(git(repository, "branch", "--show-current")).toBe("release");
  });
});

test("controlled CLI: a Project's base branch is where new worktrees start", async () => {
  test.skip(process.platform === "win32", "Uses an isolated POSIX controlled CLI");
  await withPiDesktop(async (desktop) => {
    const repository = path.join(desktop.directory, "engine");

    await commitFixture(repository);
    git(repository, "checkout", "-b", "dev");
    await writeFile(path.join(repository, "DEV.txt"), "Dev work\n");
    git(repository, "add", "DEV.txt");
    commit(repository, "Dev work");
    const devHead = git(repository, "rev-parse", "HEAD");
    git(repository, "checkout", "main");

    const window = await desktop.launch();

    const created = await project(window, [repository]);
    await window.evaluate((id) => {
      location.hash = `/settings/projects/${id}`;
    }, created.id);

    const base = window.getByRole("combobox", { name: "Base branch of engine", exact: true });

    await expect(base).toBeEnabled();
    await expect(base).toHaveText("main (default)");

    await base.click();
    await window.getByRole("option", { name: "dev", exact: true }).click();

    await expect(base).toHaveText("dev");
    await expect
      .poll(
        async () =>
          (await snapshot(window)).projects.find((item) => item.id === created.id)?.repositories[0]
            ?.baseBranch,
      )
      .toBe("dev");

    await window.evaluate(() => {
      location.hash = "/";
    });

    await expect(
      window.getByRole("combobox", { name: "Base branch for engine: dev", exact: true }),
    ).toBeVisible();

    await window.getByRole("combobox", { name: "Prompt", exact: true }).fill("Discuss the product");
    await window.getByRole("button", { name: "Start thread", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\/[0-9a-f-]+$/);

    const missionId = new URL(window.url()).hash.split("/").at(-1)!;
    const mission = await finished(window, missionId);

    expect(git(mission.workspaces[0]!.workspacePath, "rev-parse", "HEAD")).toBe(devHead);
    expect(git(repository, "branch", "--show-current")).toBe("main");
  });
});

test("controlled CLI: without a Project base branch, new worktrees start from origin's default branch", async () => {
  test.skip(process.platform === "win32", "Uses an isolated POSIX controlled CLI");
  await withPiDesktop(async (desktop) => {
    const repository = path.join(desktop.directory, "engine");

    await commitFixture(repository);
    git(repository, "branch", "-m", "main", "trunk");
    const trunkHead = git(repository, "rev-parse", "HEAD");
    git(repository, "checkout", "-b", "feature");
    await writeFile(path.join(repository, "FEATURE.txt"), "Feature work\n");
    git(repository, "add", "FEATURE.txt");
    commit(repository, "Feature work");
    git(repository, "update-ref", "refs/remotes/origin/trunk", trunkHead);
    git(repository, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/trunk");

    const window = await desktop.launch();

    await project(window, [repository]);
    await window.getByRole("link", { name: "New mission", exact: true }).click();

    await expect(
      window.getByRole("combobox", { name: "Base branch for engine: trunk", exact: true }),
    ).toBeVisible();

    await window.getByRole("combobox", { name: "Prompt", exact: true }).fill("Discuss the product");
    await window.getByRole("button", { name: "Start thread", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\/[0-9a-f-]+$/);

    const missionId = new URL(window.url()).hash.split("/").at(-1)!;
    const mission = await finished(window, missionId);

    expect(git(mission.workspaces[0]!.workspacePath, "rev-parse", "HEAD")).toBe(trunkHead);
    expect(git(repository, "branch", "--show-current")).toBe("feature");
  });
});

test("controlled CLI: a Mission groups its worktrees in one folder named after each Repository", async () => {
  test.skip(process.platform === "win32", "Uses an isolated POSIX controlled CLI");
  await withPiDesktop(async (desktop) => {
    const repositories = ["first", "second"].map((parent) =>
      path.join(desktop.directory, parent, "engine"),
    );

    for (const repository of repositories) await commitFixture(repository);

    const window = await desktop.launch();

    const selected = await project(window, repositories);
    const missionId = await start(window, selected, "Discuss the product", []);
    const mission = await finished(window, missionId);
    const missionDirectory = path.join(
      await realpath(desktop.dataDirectory),
      "worktrees",
      missionId,
    );

    expect(mission.workspaces.map((workspace) => workspace.workspacePath).sort()).toEqual([
      path.join(missionDirectory, "engine"),
      path.join(missionDirectory, "engine-2"),
    ]);

    for (const workspace of mission.workspaces)
      expect(git(workspace.workspacePath, "rev-parse", "--show-toplevel")).toBe(
        workspace.workspacePath,
      );
  });
});

test("controlled CLI: unmentioned threads prepare every Project repository and empty Projects provision none", async () => {
  await withPiDesktop(async (desktop, pi) => {
    const repository = path.join(desktop.directory, "unused");
    await commitFixture(repository);
    const window = await desktop.launch();
    const probed = probeDirectory(pi.server, "Discuss the product");

    const populated = await project(window, [repository]);
    const general = await start(window, populated, "Discuss the product", [], "worktree");
    await decideApproval(window, general, "allow");
    const generalMission = await finished(window, general);
    const [workspace] = generalMission.workspaces;

    expect(generalMission.workspaces).toHaveLength(1);
    expect(workspace!.repositoryId).toBe(populated.repositories[0]!.id);
    expect(workspace!.branch).toBe("fix/fixture-change");
    expect(git(repository, "branch", "--list", workspace!.branch!)).not.toBe("");

    const empty = await project(window, []);
    const emptyId = await start(window, empty, "Discuss a plan in an empty Project", []);

    expect((await finished(window, emptyId)).workspaces).toEqual([]);
    expect(
      (await events(window, emptyId)).some(
        (event) => event.type === "message-delta" && event.text.includes("Fixture streamed"),
      ),
    ).toBe(true);

    expect(probed()).toEqual([[workspace!.workspacePath, workspace!.workspacePath]]);
  });
});

test("controlled CLI: the Mission title arrives in the background while the response streams", async () => {
  await withPiDesktop(async (desktop, pi) => {
    const failing = "Plan the launch without a title";
    const titleFailure = failBeforeStream("Title service unavailable for this prompt.");
    pi.server.generate("title", (turn) =>
      turn.messages.some((message) => messageText(message).includes(failing))
        ? titleFailure.turn
        : { ...fixtureGenerations.title(turn), chunks: [{ hold: "title" }] },
    );

    pi.server.script("Plan the launch", () => ({
      chunks: ["Fixture streamed ", { hold: "reply" }, "reply."],
    }));

    const window = await desktop.launch();

    const selected = await project(window, []);
    const missionId = await start(window, selected, "Plan the launch", []);

    await pi.server.waiting("title");

    await expect
      .poll(
        async () =>
          (await events(window, missionId)).some(
            (event) => event.type === "message-delta" && event.text.includes("Fixture streamed"),
          ),
        { timeout: 20000 },
      )
      .toBe(true);

    expect((await snapshot(window)).missions.find((item) => item.id === missionId)?.name).toBe(
      "New mission",
    );

    expect(
      (await events(window, missionId)).filter((event) => event.type === "run-status").at(-1)
        ?.status,
    ).toBe("running");

    pi.server.release("title");

    await expect
      .poll(
        async () => (await snapshot(window)).missions.find((item) => item.id === missionId)?.name,
      )
      .toBe("Fixture conversation");

    expect(
      (await events(window, missionId)).filter((event) => event.type === "run-status").at(-1)
        ?.status,
    ).toBe("running");

    pi.server.release("reply");

    expect((await finished(window, missionId)).name).toBe("Fixture conversation");

    const failedTitle = await start(window, selected, failing, []);

    expect((await finished(window, failedTitle)).name).toBe("New mission");
    await expect
      .poll(() =>
        pi.server.requests
          .filter(
            (turn) =>
              turn.kind === "title" &&
              turn.messages.some((message) => messageText(message).includes(failing)),
          )
          .map((turn) => turn.status)
          .filter((status, index, all) => all.indexOf(status) === index),
      )
      .toEqual([400]);

    expect((await snapshot(window)).missions.find((item) => item.id === failedTitle)?.name).toBe(
      "New mission",
    );
  });
});

test("controlled CLI: a single-workspace thread runs its harness in that worktree, including after a restart", async () => {
  await withPiDesktop(async (desktop, pi) => {
    const repository = path.join(desktop.directory, "engine");
    await commitFixture(repository);
    const probed = probeDirectory(pi.server, (turn) => turn.kind === "conversation");
    let window = await desktop.launch();
    const selected = await project(window, [repository]);
    const missionId = await start(window, selected, "Work in @engine", [
      selected.repositories[0]!.id,
    ]);

    await decideApproval(window, missionId, "allow");
    const mission = await finished(window, missionId);
    const [workspace] = mission.workspaces;

    expect(mission.workspaces).toHaveLength(1);
    expect(workspace!.workspacePath).not.toBe(await realpath(repository));

    await desktop.close();
    await desktop.stopDaemon();
    window = await desktop.launch();
    await request(window, {
      type: "send-message",
      missionId,
      prompt: "Continue in the same worktree",
      context: { mentions: [], attachmentIds: [] },
      model: null,
      effort: null,
      approvalMode: "ask",
    });

    await decideApproval(window, missionId, "allow");
    await finished(window, missionId);

    const turns = pi.server.conversationRequests().filter((turn) => stepOf(turn) === 0);

    expect(turns).toHaveLength(2);
    expect(turns.map(isResumed)).toEqual([false, true]);
    expect(probed()).toEqual([
      [workspace!.workspacePath, workspace!.workspacePath],
      [workspace!.workspacePath, workspace!.workspacePath],
    ]);
  });
});

test("controlled CLI: a failed second worktree rolls back every newly owned Git resource", async () => {
  await withPiDesktop(async (desktop) => {
    const first = path.join(desktop.directory, "first");
    const second = path.join(desktop.directory, "second");
    await commitFixture(first);
    await commitFixture(second);
    await writeFile(path.join(first, "README.txt"), "Dirty original\n");
    execFileSync("git", ["-C", second, "branch", "chef"]);
    const before = [first, second].map((repository) => ({
      repository,
      refs: git(repository, "for-each-ref", "--format=%(refname) %(objectname)"),
      worktrees: git(repository, "worktree", "list", "--porcelain"),
      status: git(repository, "status", "--porcelain=v1"),
    }));

    const window = await desktop.launch();

    const selected = await project(window, [first, second]);
    const id = await start(
      window,
      selected,
      "Prepare both repositories",
      selected.repositories.map((repository) => repository.id),
    );

    expect((await finished(window, id, "failed")).workspaces).toEqual([]);
    expect(await workspaceEntries(desktop.dataDirectory)).toEqual([]);

    for (const original of before) {
      expect(git(original.repository, "for-each-ref", "--format=%(refname) %(objectname)")).toBe(
        original.refs,
      );

      expect(git(original.repository, "worktree", "list", "--porcelain")).toBe(original.worktrees);

      expect(git(original.repository, "status", "--porcelain=v1")).toBe(original.status);
    }

    expect(
      (await events(window, id)).filter((event) => event.type === "run-status").at(-1)?.message,
    ).toBeTruthy();
  });
});

test("controlled CLI: checkout threads preserve dirty/unborn/detached checkouts and distinct thread identities", async () => {
  await withPiDesktop(async (desktop) => {
    const repository = path.join(desktop.directory, "checkout");
    const unborn = path.join(desktop.directory, "unborn");
    await commitFixture(repository);
    execFileSync("git", ["init", "--initial-branch=unborn", unborn]);
    await writeFile(path.join(repository, "README.txt"), "Dirty checkout\n");
    const refs = git(repository, "for-each-ref", "--format=%(refname) %(objectname)");
    const status = git(repository, "status", "--porcelain=v1");
    const window = await desktop.launch();

    const selected = await project(window, [repository, unborn]);
    const attached = selected.repositories.find((item) => item.repositoryPath === repository)!;
    const id = await start(window, selected, "Inspect @checkout", [attached.id], "checkout");
    const initial = await finished(window, id);

    expect(initial.workspaces).toEqual([
      { repositoryId: attached.id, branch: "main", workspacePath: repository },
    ]);

    const other = await start(
      window,
      selected,
      "A separate thread in @checkout",
      [attached.id],
      "checkout",
    );

    await finished(window, other);

    expect(other).not.toBe(id);

    git(repository, "checkout", "--detach");

    expect((await request(window, { type: "refresh-mission", missionId: id })).type).toBe(
      "snapshot",
    );

    expect(
      (await snapshot(window)).missions.find((mission) => mission.id === id)?.workspaces[0]?.branch,
    ).toBeNull();

    const unbornRepository = selected.repositories.find((item) => item.repositoryPath === unborn)!;
    const unbornId = await start(
      window,
      selected,
      "Inspect @unborn",
      [unbornRepository.id],
      "checkout",
    );

    expect((await finished(window, unbornId)).workspaces[0]?.branch).toBe("unborn");
    expect(await workspaceEntries(desktop.dataDirectory)).toEqual([]);
    expect(git(repository, "for-each-ref", "--format=%(refname) %(objectname)")).toBe(refs);
    expect(git(repository, "status", "--porcelain=v1")).toBe(status);
    expect(await readFile(path.join(repository, "README.txt"), "utf8")).toBe("Dirty checkout\n");
  });
});

test("controlled CLI: approvals bind to their run, single-flight is enforced, and restart interrupts pending execution", async () => {
  await withPiDesktop(async (desktop, pi) => {
    pi.server.script("fixture:approval", approvalScript("printf controlled-fixture"));
    let window = await desktop.launch();
    const selected = await project(window, []);
    const id = await start(window, selected, "fixture:approval", []);
    await finished(window, id, "awaiting-approval");
    const approval = (await events(window, id)).find(
      (event) => event.type === "approval-requested",
    );

    if (!approval || approval.type !== "approval-requested") throw new Error("Expected approval");

    expect(
      await request(window, {
        type: "send-message",
        missionId: id,
        prompt: "Overlapping turn",
        context: { mentions: [], attachmentIds: [] },
        model: null,
        effort: null,
        approvalMode: "ask",
      }),
    ).toMatchObject({ type: "thread-ack", delivery: "queued" });

    expect(
      (await snapshot(window)).promptQueues
        .filter((queue) => queue.missionId === id)
        .flatMap((queue) => queue.prompts.map((prompt) => prompt.prompt)),
    ).toEqual(["Overlapping turn"]);

    expect(
      (await events(window, id)).filter((event) => event.type === "run-status").at(-1)?.status,
    ).toBe("awaiting-approval");

    expect(
      (
        await request(window, {
          type: "respond-approval",
          missionId: id,
          approvalId: approval.approvalId,
          decision: "allow",
        })
      ).type,
    ).toBe("thread-ack");

    await expect
      .poll(
        async () =>
          (await events(window, id)).filter(
            (event) => event.type === "run-status" && event.status === "completed",
          ).length,
        { timeout: 20000 },
      )
      .toBe(2);

    expect((await snapshot(window)).promptQueues.some((queue) => queue.missionId === id)).toBe(
      false,
    );

    await finished(window, id);
    await request(window, {
      type: "send-message",
      missionId: id,
      prompt: "fixture:approval",
      context: { mentions: [], attachmentIds: [] },
      model: null,
      effort: null,
      approvalMode: "ask",
    });

    await finished(window, id, "awaiting-approval");

    expect(
      (
        await request(window, {
          type: "respond-approval",
          missionId: id,
          approvalId: approval.approvalId,
          decision: "allow",
        })
      ).type,
    ).toBe("error");

    await desktop.close();
    await desktop.stopDaemon();
    window = await desktop.launch();

    expect(
      (await events(window, id)).filter((event) => event.type === "run-status").at(-1)?.status,
    ).toBe("interrupted");

    expect(
      (
        await request(window, {
          type: "respond-approval",
          missionId: id,
          approvalId: approval.approvalId,
          decision: "allow",
        })
      ).type,
    ).toBe("error");

    await request(window, {
      type: "send-message",
      missionId: id,
      prompt: "Continue after restart",
      context: { mentions: [], attachmentIds: [] },
      model: null,
      effort: null,
      approvalMode: "ask",
    });

    await finished(window, id);

    expect(
      (await events(window, id))
        .filter((event) => event.type === "message-delta")
        .map((event) => event.text)
        .join(""),
    ).toContain("Fixture resumed reply.");
  });
});

test("controlled CLI: approved delegations through Chef create linked child Runs, and over-limit, forbidden-tool or denied ones never start a process", async () => {
  test.skip(process.platform === "win32", "Uses POSIX controlled child processes");
  await withPiDesktop(async (desktop, pi) => {
    const repository = path.join(desktop.directory, "engine");
    await commitFixture(repository);
    const window = await desktop.launch();
    const selected = await project(window, [repository]);
    const delegations = [
      { task: "First child waits" },
      { task: "Second child waits", tools: ["Read", "Bash"] },
      { task: "Third child over the limit" },
      { task: "Fourth child with a forbidden tool", tools: ["WebFetch"] },
      { task: "Fifth child the user denies" },
      { task: "Sixth child with an inherited key", tools: ["constructor"] },
    ];

    const parent = delegateScript(pi.server, "Delegate the six children", delegations);
    const children = delegations.map(({ task }, index) =>
      pi.server.script(
        `Delegated mission:
${task}`,
        steps(
          { toolCall: { name: "read", arguments: { path: "README.txt" } } },
          { chunks: [{ hold: `child-${index}` }, `Child result for ${task}`] },
        ),
      ),
    );

    const missionId = await start(window, selected, "Delegate the six children", [
      selected.repositories[0]!.id,
    ]);

    await expect
      .poll(async () => (await pendingApprovals(window, missionId)).length, { timeout: 20000 })
      .toBe(1);

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, missionId);

    const approvalRegion = window.getByRole("region", { name: "Agent approval" });

    await expect(approvalRegion).toHaveCount(1);
    await expect(
      approvalRegion.getByText("Approve a delegated mission", { exact: true }),
    ).toBeVisible();

    await expect(approvalRegion.getByText(delegations[0]!.task, { exact: true })).toBeVisible();

    const asked = [];

    for (const index of delegations.keys()) {
      if (index === 1)
        await expect(approvalRegion.getByText("Tools: Read, Bash", { exact: true })).toBeVisible();

      asked.push(await decideApproval(window, missionId, index === 4 ? "deny" : "allow"));
    }

    expect(asked.map((approval) => approval.toolName)).toEqual(delegations.map(() => "delegate"));
    expect(asked.map((approval) => JSON.parse(approval.input).task)).toEqual(
      delegations.map(({ task }) => task),
    );

    await pi.server.waiting("child-0");
    await pi.server.waiting("child-1");

    const live = await events(window, missionId);

    for (const child of live.filter((event) => event.type === "run-started"))
      expect(
        live.filter((event) => event.runId === child.runId && event.type === "run-status").at(-1),
      ).toMatchObject({ status: "running" });

    pi.server.release("child-0");
    pi.server.release("child-1");

    const mission = await finished(window, missionId);
    const transcript = await events(window, missionId);
    const parentRunId = transcript.find(
      (event) => event.type === "run-status" && event.status === "preparing",
    )!.runId;

    const started = transcript.filter((event) => event.type === "run-started");

    expect(
      started.map((event) =>
        event.type === "run-started"
          ? { parentRunId: event.parentRunId, mission: event.mission }
          : null,
      ),
    ).toEqual([
      { parentRunId, mission: delegations[0]!.task },
      { parentRunId, mission: delegations[1]!.task },
    ]);

    for (const child of started) {
      const own = transcript.filter((event) => event.runId === child.runId);

      expect(
        own.filter((event) => event.type === "run-status").map((event) => event.status),
      ).toEqual(["running", "completed"]);

      expect(
        own
          .filter((event) => event.type === "message-delta")
          .map((event) => event.text)
          .join(""),
      ).toContain("Child result for");
    }

    const results = toolResults(parent.requests.find((turn) => stepOf(turn) === 1)!);

    expect(results).toHaveLength(6);
    expect(results[0]).toContain(`Child result for ${delegations[0]!.task}`);
    expect(results[1]).toContain(`Child result for ${delegations[1]!.task}`);
    expect(results[2]).toContain("At most 2 delegated runs can be active at once.");
    expect(results[3]).toContain(
      "Delegated runs may only use Read, Grep, Glob, Bash, Edit, Write, each once. Refused: WebFetch.",
    );

    expect(results[4]).toBe("The user denied this request.");
    expect(results[5]).toContain(
      "Delegated runs may only use Read, Grep, Glob, Bash, Edit, Write, each once. Refused: constructor.",
    );

    expect(children.map((child) => child.requests.length)).toEqual([2, 2, 0, 0, 0, 0]);
    expect(pi.server.requests.filter((turn) => turn.kind === "child")).toHaveLength(4);

    for (const child of children.slice(0, 2)) {
      const [first, second] = child.requests;

      expect(isResumed(first!)).toBe(false);
      expect(firstUserText(first!)).not.toBe(firstUserText(parent.requests[0]!));
      expect(firstUserText(first!)).toContain(
        `"workingDirectory":{"path":${JSON.stringify(mission.workspaces[0]!.workspacePath)}`,
      );

      expect(lastToolResult(second!)).toContain("Committed content");
    }

    await window.reload();
    const delegated = window.getByRole("region", { name: "Delegated mission", exact: true });

    await expect(delegated).toHaveCount(2);

    for (const [index, region] of (await delegated.all()).entries()) {
      const disclosure = region.getByRole("button", { name: /^.*Delegated mission.*Completed/ });

      await expect(disclosure).toBeVisible();

      await disclosure.click();

      await expect(region.getByText(delegations[index]!.task, { exact: true })).toBeVisible();
    }

    expect(await events(window, missionId)).toEqual(transcript);
  });
});

test("controlled CLI: stopping a parent stops its delegated children and every process they own, with final statuses visible in the tree", async () => {
  test.skip(process.platform === "win32", "Uses POSIX controlled child processes");
  await withPiDesktop(async (desktop, pi) => {
    const repository = path.join(desktop.directory, "engine");
    await commitFixture(repository);
    const window = await desktop.launch();

    const selected = await project(window, [repository]);
    const delegations = [
      { task: "First stuck child", tools: ["Bash"] },
      { task: "Second stuck child", tools: ["Bash"] },
    ];

    const pidFiles = delegations.map((_, index) =>
      path.join(desktop.directory, `stuck-child-${index}.pid`),
    );

    delegateScript(pi.server, "Delegate two stuck children", delegations);

    for (const [index, { task }] of delegations.entries())
      pi.server.script(
        `Delegated mission:
${task}`,
        (_turn, step) =>
          step === 0 ? stuckShell(pidFiles[index]!, "Child working until stopped.") : undefined,
      );

    const missionId = await start(window, selected, "Delegate two stuck children", [
      selected.repositories[0]!.id,
    ]);

    await approveAll(window, missionId, 4);

    const tree = ownedTree((await Promise.all(pidFiles.map(shellPids))).flat());

    expect(tree.size).toBeGreaterThanOrEqual(4);

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, missionId);

    const delegated = window.getByRole("region", { name: "Delegated mission", exact: true });

    await expect(delegated).toHaveCount(2);
    await expect(
      delegated.getByRole("status").filter({ hasText: /^Delegated mission · Running$/ }),
    ).toHaveCount(2);

    for (const region of await delegated.all())
      await expectLiveDelegatedOutput(region, "Child working until stopped.");

    await window.getByRole("button", { name: "Stop agent", exact: true }).click();

    await finished(window, missionId, "cancelled");

    expect(survivors(tree)).toEqual([]);

    const transcript = await events(window, missionId);
    const parentRunId = transcript[0]!.runId;
    const children = transcript
      .filter((event) => event.type === "run-started")
      .map((event) => event.runId);

    expect(children).toHaveLength(2);

    const finalStatus = (runId: string) =>
      transcript.filter((event) => event.type === "run-status" && event.runId === runId).at(-1);

    for (const runId of [...children, parentRunId])
      expect(finalStatus(runId)).toMatchObject({ type: "run-status", status: "cancelled" });

    const order = transcript
      .filter((event) => event.type === "run-status" && event.status === "cancelled")
      .map((event) => event.runId);

    expect(order.at(-1)).toBe(parentRunId);

    await expect(
      delegated.getByRole("button", { name: /^.*Delegated mission.*Stopped/ }),
    ).toHaveCount(2);

    await expect(window.getByRole("status").filter({ hasText: /^Agent stopped$/ })).toBeVisible();

    for (const region of await delegated.all()) {
      await region
        .getByRole("button", { name: "Delegated mission · Stopped", exact: true })
        .click();

      await expect(region.getByText("Child working until stopped.", { exact: true })).toBeVisible();
    }

    await window.reload();

    for (const region of await delegated.all()) {
      await region
        .getByRole("button", { name: "Delegated mission · Stopped", exact: true })
        .click();

      await expect(region.getByText("Child working until stopped.", { exact: true })).toBeVisible();
    }

    await request(window, {
      type: "send-message",
      missionId,
      prompt: "Continue after stopping",
      context: { mentions: [], attachmentIds: [] },
      model: null,
      effort: null,
      approvalMode: "ask",
    });

    await finished(window, missionId);
  });
});

test("controlled CLI: a child crashing while its tree stops never keeps its siblings, their processes or any Run alive", async () => {
  test.skip(process.platform === "win32", "Uses POSIX controlled child processes");
  await withPiDesktop(async (desktop, pi) => {
    const repository = path.join(desktop.directory, "engine");
    await commitFixture(repository);
    const window = await desktop.launch();

    const selected = await project(window, [repository]);
    const delegations = [{ task: "Stuck sibling", tools: ["Bash"] }, { task: "Crashing child" }];
    const pidFile = path.join(desktop.directory, "stuck-sibling.pid");
    const crash = failAfterPartial(
      ["Child working until the stop.", { hold: "crash" }],
      "Controlled child crash during the stop.",
    );

    delegateScript(pi.server, "Delegate a sibling and a crashing child", delegations);
    pi.server.script(
      `Delegated mission:
${delegations[0]!.task}`,
      (_turn, step) =>
        step === 0 ? stuckShell(pidFile, "Child working until stopped.") : undefined,
    );

    const crashing = pi.server.script(
      `Delegated mission:
${delegations[1]!.task}`,
      (_turn, step) => (step === 0 ? crash.turn : undefined),
    );

    delegateScript(pi.server, "Delegate a fresh child", [{ task: "A fresh child" }]);

    const missionId = await start(window, selected, "Delegate a sibling and a crashing child", [
      selected.repositories[0]!.id,
    ]);

    await approveAll(window, missionId, 3);

    const tree = ownedTree(await shellPids(pidFile));

    expect(tree.size).toBeGreaterThanOrEqual(2);

    await pi.server.waiting("crash");
    pi.server.release("crash");

    expect(await request(window, { type: "cancel-run", missionId })).toMatchObject({
      type: "thread-ack",
    });

    await finished(window, missionId, "cancelled");

    await expect.poll(() => survivors(tree)).toEqual([]);
    expect(crashing.requests).toHaveLength(1);

    const transcript = await events(window, missionId);
    const parentRunId = transcript[0]!.runId;
    const final = (runId: string) =>
      transcript.filter(
        (event) =>
          event.type === "run-status" &&
          event.runId === runId &&
          ["completed", "failed", "cancelled", "interrupted"].includes(event.status),
      );

    const [stuck, crashed] = transcript
      .filter((event) => event.type === "run-started")
      .map((event) => event.runId);

    expect(final(stuck!)).toEqual([expect.objectContaining({ status: "cancelled" })]);

    const crashedFinal = final(crashed!);
    const ended = crashedFinal[0]?.type === "run-status" ? crashedFinal[0] : undefined;

    expect(crashedFinal).toHaveLength(1);
    expect(ended?.status).toMatch(/^(cancelled|failed)$/);
    expect(ended?.message).toMatch(
      ended?.status === "failed" ? crash.shown : /Controlled child crash during the stop|stopped/,
    );

    expect(final(parentRunId)).toEqual([expect.objectContaining({ status: "cancelled" })]);
    expect(transcript.at(-1)).toMatchObject({ runId: parentRunId, status: "cancelled" });

    await test.info().attach("crashing-child-final-status", {
      body: JSON.stringify(final(crashed!)[0]),
      contentType: "application/json",
    });

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, missionId);

    const delegated = window.getByRole("region", { name: "Delegated mission", exact: true });

    await expect(delegated).toHaveCount(2);
    await expect(
      delegated.getByRole("status").filter({ hasText: /^Delegated mission · Running$/ }),
    ).toHaveCount(0);

    await expect(window.getByRole("region", { name: "Agent approval" })).toHaveCount(0);
    await expect(window.getByRole("status").filter({ hasText: /^Agent stopped$/ })).toBeVisible();

    await request(window, {
      type: "send-message",
      missionId,
      prompt: "Delegate a fresh child",
      context: { mentions: [], attachmentIds: [] },
      model: null,
      effort: null,
      approvalMode: "ask",
    });

    await expect
      .poll(
        async () =>
          (await events(window, missionId)).filter(
            (event) => event.type === "approval-requested" && event.input.includes("A fresh child"),
          ).length,
        { timeout: 20000 },
      )
      .toBe(1);

    const fresh = (await events(window, missionId)).find(
      (event) => event.type === "approval-requested" && event.input.includes("A fresh child"),
    );

    if (fresh?.type !== "approval-requested") throw new Error("Expected the new delegation");
    await request(window, {
      type: "respond-approval",
      missionId,
      approvalId: fresh.approvalId,
      decision: "allow",
    });

    await finished(window, missionId);

    const after = await events(window, missionId);
    const freshChild = after.filter((event) => event.type === "run-started").at(-1)!.runId;

    expect(
      after.filter((event) => event.type === "run-status" && event.runId === freshChild).at(-1),
    ).toMatchObject({ status: "completed" });
  });
});

async function approveAll(window: Page, missionId: string, count: number) {
  const decided = new Set<string>();

  await expect
    .poll(
      async () => {
        for (const approval of await pendingApprovals(window, missionId)) {
          if (decided.has(approval.approvalId)) continue;
          decided.add(approval.approvalId);
          await request(window, {
            type: "respond-approval",
            missionId,
            approvalId: approval.approvalId,
            decision: "allow",
          });
        }

        return decided.size;
      },
      { timeout: 20000 },
    )
    .toBe(count);
}

function stuckShell(pidFile: string, text: string): PiTurn {
  return {
    text,
    toolCall: {
      name: "bash",
      arguments: {
        command: `trap '' TERM HUP; sleep 3600 & echo "$$ $!" > ${JSON.stringify(pidFile)}; wait`,
      },
    },
  };
}

async function shellPids(pidFile: string): Promise<number[]> {
  await expect
    .poll(() => readFile(pidFile, "utf8").catch(() => ""), { timeout: 20000 })
    .toMatch(/^\d+ \d+\n$/);

  return (await readFile(pidFile, "utf8")).trim().split(" ").map(Number);
}

const alive = (pid: number) =>
  Exit.isSuccess(Effect.runSyncExit(Effect.try(() => process.kill(pid, 0))));

// SAFETY: signal a PID only while its start time matches, never a reused PID or a process this test did not start.
function ownedTree(roots: readonly number[]): Map<number, string> {
  const table = execFileSync("ps", ["-axo", "pid=,ppid=,lstart="], { encoding: "utf8" })
    .trim()
    .split("\n")
    .map((line) => {
      const [pid, parent, ...start] = line.trim().split(/\s+/);

      return { pid: Number(pid), parent: Number(parent), start: start.join(" ") };
    });

  const tree = new Map<number, string>();

  for (const row of table) if (roots.includes(row.pid)) tree.set(row.pid, row.start);
  let grown = true;

  while (grown) {
    grown = false;

    for (const row of table)
      if (tree.has(row.parent) && !tree.has(row.pid)) {
        tree.set(row.pid, row.start);
        grown = true;
      }
  }

  return tree;
}

function survivors(tree: ReadonlyMap<number, string>): number[] {
  return execFileSync("ps", ["-axo", "pid=,stat=,lstart="], { encoding: "utf8" })
    .trim()
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .filter(
      ([pid, state, ...start]) =>
        tree.get(Number(pid)) === start.join(" ") && !state?.startsWith("Z"),
    )
    .map(([pid]) => Number(pid));
}

test("controlled CLI: a Run tree keeps working with the window closed, and reopening shows its history then its live events without a gap or duplicate", async () => {
  test.skip(process.platform === "win32", "Uses POSIX controlled child processes");
  await withPiDesktop(async (desktop, pi) => {
    const repository = path.join(desktop.directory, "engine");
    await commitFixture(repository);
    const task = "Gated child";
    delegateScript(pi.server, "Delegate the gated child", [{ task }]);
    const gated = pi.server.script(
      `Delegated mission:
${task}`,
      (_turn, step) =>
        step === 0
          ? {
              chunks: [
                "before-close ",
                { hold: "closed" },
                "while-closed ",
                { hold: "reopened" },
                "after-reopen ",
                "gated-done",
              ],
            }
          : undefined,
    );

    let window = await desktop.launch();
    const selected = await project(window, [repository]);
    const missionId = await start(window, selected, "Delegate the gated child", [
      selected.repositories[0]!.id,
    ]);

    await approveAll(window, missionId, 1);
    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, missionId);

    const delegated = () => window.getByRole("region", { name: "Delegated mission", exact: true });

    await expect(
      delegated()
        .getByRole("status")
        .filter({ hasText: /^Delegated mission · Running$/ }),
    ).toBeVisible();

    await expectLiveDelegatedOutput(delegated(), "before-close");

    await pi.server.waiting("closed");
    const [childTurn] = gated.requests;

    await desktop.close();
    pi.server.release("closed");

    const recordedWhileClosed = () =>
      Number(
        execFileSync(
          "node",
          [
            "--input-type=module",
            "-e",
            `
            import { DatabaseSync } from 'node:sqlite';
            const [filename, missionId] = process.argv.slice(1);
            const db = new DatabaseSync(filename, { readOnly: true });
            const row = db.prepare("SELECT count(*) AS count FROM thread_events WHERE mission_id = ? AND event LIKE '%while-closed%'").get(missionId);
            db.close();
            process.stdout.write(String(row.count));
          `,
            path.join(desktop.dataDirectory, "chef.sqlite"),
            missionId,
          ],
          { encoding: "utf8" },
        ),
      );

    await expect.poll(recordedWhileClosed).toBe(1);
    expect(childTurn!.aborted).toBe(false);

    window = await desktop.launch();
    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, missionId);

    await expect(
      delegated()
        .getByRole("status")
        .filter({ hasText: /^Delegated mission · Running$/ }),
    ).toBeVisible();

    await expectLiveDelegatedOutput(delegated(), "before-close while-closed");

    expect(childTurn!.aborted).toBe(false);

    pi.server.release("reopened");

    await expect(
      delegated().getByRole("button", { name: /^.*Delegated mission.*Completed/ }),
    ).toBeVisible();

    await finished(window, missionId);

    await delegated()
      .getByRole("button", { name: "Delegated mission · Completed", exact: true })
      .click();

    const expected = "before-close while-closed after-reopen gated-done";

    await expect(delegated().getByText(expected, { exact: true })).toBeVisible();
    await expect(
      window.getByRole("status").filter({ hasText: /^Response complete$/ }),
    ).toBeVisible();

    const transcript = await events(window, missionId);

    expect(transcript.map((event) => event.sequence)).toEqual(
      transcript.map((_event, index) => index + 1),
    );

    const child = transcript.find((event) => event.type === "run-started")!.runId;

    expect(
      transcript
        .filter((event) => event.runId === child && event.type === "message-delta")
        .map((event) => (event.type === "message-delta" ? event.text : ""))
        .join(""),
    ).toBe(expected);

    await window.reload();
    await delegated()
      .getByRole("button", { name: "Delegated mission · Completed", exact: true })
      .click();

    await expect(delegated().getByText(expected, { exact: true })).toBeVisible();
    expect(await events(window, missionId)).toEqual(transcript);
  });
});

for (const stop of ["SIGTERM", "SIGKILL"] as const) {
  test(`controlled CLI: after a daemon ${stop}, a reopened Run tree shows its stopped Runs as interrupted, never as running`, async () => {
    test.skip(process.platform === "win32", "Uses POSIX controlled child processes");
    await withPiDesktop(async (desktop, pi) => {
      const repository = path.join(desktop.directory, "engine");
      await commitFixture(repository);
      const task = "Stuck child";
      const pidFile = path.join(desktop.directory, "stuck-child.pid");
      delegateScript(pi.server, "Delegate the stuck child", [{ task, tools: ["Bash"] }]);
      pi.server.script(
        `Delegated mission:
${task}`,
        (_turn, step) =>
          step === 0 ? stuckShell(pidFile, "Child working until stopped.") : undefined,
      );

      let window = await desktop.launch();
      const selected = await project(window, [repository]);
      const missionId = await start(window, selected, "Delegate the stuck child", [
        selected.repositories[0]!.id,
      ]);

      await approveAll(window, missionId, 2);

      const tree = ownedTree(await shellPids(pidFile));

      expect(tree.size).toBeGreaterThanOrEqual(2);

      await desktop.close();

      await runEffect(
        Effect.tryPromise({
          try: async () => {
            if (stop === "SIGTERM") {
              await desktop.stopDaemon();

              expect(survivors(tree)).toEqual([]);
            } else {
              const daemon = Number(
                await readFile(path.join(desktop.dataDirectory, "daemon.lock"), "utf8"),
              );

              if (!Number.isSafeInteger(daemon) || daemon <= 1 || daemon === process.pid)
                throw new Error("Invalid fixture daemon PID");

              process.kill(daemon, "SIGKILL");

              await expect.poll(() => alive(daemon)).toBe(false);
            }

            window = await desktop.launch();
            await window.evaluate((id) => {
              location.hash = `/missions/${id}`;
            }, missionId);

            const transcript = await events(window, missionId);
            const parent = transcript[0]!.runId;
            const child = transcript.find((event) => event.type === "run-started")!.runId;

            for (const runId of [child, parent]) {
              const statuses = transcript.filter(
                (event) => event.type === "run-status" && event.runId === runId,
              );

              expect(statuses.at(-1)).toMatchObject({ status: "interrupted" });
              expect(
                statuses.filter(
                  (event) => event.type === "run-status" && event.status === "interrupted",
                ),
              ).toHaveLength(1);
            }

            const delegated = window.getByRole("region", {
              name: "Delegated mission",
              exact: true,
            });

            await expect(
              delegated.getByRole("button", { name: /^.*Delegated mission.*Interrupted/ }),
            ).toBeVisible();

            await expect(
              delegated.getByRole("status").filter({ hasText: /^Delegated mission · Running$/ }),
            ).toHaveCount(0);

            await expect(
              window.getByRole("status").filter({ hasText: /^Agent interrupted$/ }),
            ).toBeVisible();

            const issue = window
              .getByRole("region", { name: "Mission thread", exact: true })
              .getByRole("alert");

            await expect(
              issue.getByRole("heading", { name: "Response interrupted", exact: true }),
            ).toBeVisible();

            const technical = window.getByRole("region", {
              name: "Technical error details",
              exact: true,
            });

            await expect(technical).not.toBeVisible();

            const disclosure = window
              .locator("details")
              .filter({
                has: window.getByRole("region", {
                  name: "Technical error details",
                  exact: true,
                  includeHidden: true,
                }),
              })
              .getByText("Error details", { exact: true });

            await disclosure.focus();
            await disclosure.press("Enter");
            const interrupted = transcript.find(
              (event) =>
                event.type === "run-status" &&
                event.runId === parent &&
                event.status === "interrupted",
            );

            if (interrupted?.type !== "run-status" || !interrupted.message)
              throw new Error("Expected the daemon's durable interruption reason");

            expect(await technical.textContent()).toBe(interrupted.message);

            await disclosure.press("Space");

            await expect(technical).not.toBeVisible();

            await request(window, {
              type: "send-message",
              missionId,
              prompt: "Continue after the restart",
              context: { mentions: [], attachmentIds: [] },
              model: null,
              effort: null,
              approvalMode: "ask",
            });

            await finished(window, missionId);
          },
          catch: (error) => error,
        }).pipe(
          Effect.ensuring(
            Effect.promise(async () => {
              for (const pid of survivors(tree)) process.kill(pid, "SIGKILL");

              await expect.poll(() => survivors(tree)).toEqual([]);
            }),
          ),
        ),
      );
    });
  });
}

test("controlled CLI: actual process-tree cancellation and bounded durable replay preserve partial output", async () => {
  test.skip(process.platform === "win32", "Uses POSIX controlled child processes");
  await withPiDesktop(async (desktop, pi) => {
    const pidFile = path.join(desktop.directory, "waiting-shell.pid");
    const eventsFile = path.join(desktop.directory, "many-events.txt");
    await writeFile(eventsFile, "Many events fixture\n");
    const waiting = pi.server.script("Wait for cancellation", (_turn, step) =>
      step === 0 ? stuckShell(pidFile, "Fixture waiting for cancellation.") : undefined,
    );

    const manyEvents: PiTurn[] = [
      ...Array.from({ length: 150 }, (_, index) => ({
        text: `chunk-${index} `,
        toolCall: { name: "read", arguments: { path: eventsFile } },
      })),
      { text: "Fixture long event stream" },
    ];

    pi.server.script("Stream many events", (_turn, step) => manyEvents[step]);
    const window = await desktop.launch();

    const selected = await project(window, []);
    const id = await start(window, selected, "Wait for cancellation", []);

    await decideApproval(window, id, "allow");

    const descendants = ownedTree(await shellPids(pidFile));

    expect(descendants.size).toBeGreaterThanOrEqual(2);

    const cancellation = await request(window, { type: "cancel-run", missionId: id });

    expect(cancellation.type).toBe("thread-ack");

    await finished(window, id, "cancelled");

    expect(survivors(descendants)).toEqual([]);
    expect(waiting.requests).toHaveLength(1);

    expect(
      (await events(window, id))
        .filter((event) => event.type === "message-delta")
        .map((event) => event.text)
        .join(""),
    ).toContain("Fixture waiting for cancellation.");

    await request(window, {
      type: "send-message",
      missionId: id,
      prompt: "Stream many events",
      context: { mentions: [], attachmentIds: [] },
      model: null,
      effort: null,
      approvalMode: "ask",
    });

    await finished(window, id);
    const transcript = await events(window, id);

    expect(transcript.length).toBeGreaterThan(300);
    expect(transcript.map((event) => event.sequence)).toEqual(
      transcript.map((_event, index) => index + 1),
    );

    expect(
      transcript
        .filter((event) => event.type === "message-delta")
        .map((event) => event.text)
        .join(""),
    ).toContain("chunk-149 ");

    const first = await request(window, { type: "thread", missionId: id });

    if (first.type !== "thread-state") throw new Error("Expected replay");

    expect(first.events).toHaveLength(128);
    expect(first.cursor).toBeLessThan(first.watermark);
  });
});

test("released historical Mission migration preserves Project, route, Session identity and real terminal history", async () => {
  await withDesktop(async (desktop) => {
    const repository = path.join(desktop.directory, "legacy");
    await commitFixture(repository);
    let window = await desktop.launch({ SHELL: "/bin/sh", ENV: "/dev/null" });
    const selected = await project(window, [repository]);
    const registered = selected.repositories[0]!;
    const missionId = randomUUID();
    const sessionId = randomUUID();
    const executionId = randomUUID();
    const workspacePath = path.join(desktop.dataDirectory, "worktrees", missionId);
    await mkdir(path.dirname(workspacePath), { recursive: true });
    git(repository, "worktree", "add", "-b", "legacy/work", workspacePath);
    await desktop.close();
    await desktop.stopDaemon();
    execFileSync("node", [
      "--input-type=module",
      "-e",
      `
      import { DatabaseSync } from 'node:sqlite';
      const [filename, missionId, projectId, repositoryId, workspacePath, sessionId, executionId] = process.argv.slice(1);
      const db = new DatabaseSync(filename);
      ${legacyNamesScript}
      db.exec('PRAGMA foreign_keys=OFF; BEGIN; DROP TABLE terminal_events; DROP TABLE sessions; DROP TABLE thread_workspaces; DROP TABLE threads;');
      db.exec('CREATE TABLE threads (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, repository_id TEXT NOT NULL, name TEXT NOT NULL, branch TEXT NOT NULL, workspace_path TEXT NOT NULL UNIQUE, FOREIGN KEY(project_id,repository_id) REFERENCES repositories(project_id,id));');
      db.exec("CREATE TABLE sessions (id TEXT PRIMARY KEY, thread_id TEXT NOT NULL REFERENCES threads(id), kind TEXT NOT NULL, execution_id TEXT NOT NULL, status TEXT NOT NULL, exit_code INTEGER);");
      db.exec('CREATE TABLE terminal_events (session_id TEXT NOT NULL REFERENCES sessions(id), sequence INTEGER NOT NULL, event TEXT NOT NULL, PRIMARY KEY(session_id,sequence));');
      db.prepare('INSERT INTO threads VALUES (?,?,?,?,?,?)').run(missionId,projectId,repositoryId,'Historical terminal','legacy/work',workspacePath);
      db.prepare('INSERT INTO sessions VALUES (?,?,?,?,?,?)').run(sessionId,missionId,'terminal',executionId,'exited',0);
      const history = [{ sessionId, executionId, sequence: 1, type: 'data', data: 'Saved historical terminal output\\r\\n' }, { sessionId, executionId, sequence: 2, type: 'exit', status: 'exited', exitCode: 0 }];
      for (const event of history) db.prepare('INSERT INTO terminal_events VALUES (?,?,?)').run(sessionId,event.sequence,JSON.stringify(event));
      db.exec('COMMIT'); db.close();
    `,
      path.join(desktop.dataDirectory, "chef.sqlite"),
      missionId,
      selected.id,
      registered.id,
      workspacePath,
      sessionId,
      executionId,
    ]);

    window = await desktop.launch({ SHELL: "/bin/sh", ENV: "/dev/null" });
    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, missionId);

    await expect(window).toHaveURL(new RegExp(`#/missions/${missionId}$`));
    await expect(
      window.getByRole("heading", { name: "Historical terminal", exact: true }),
    ).toBeVisible();

    await expect(window.locator(".xterm-accessibility-tree")).toContainText(
      "Saved historical terminal output",
    );

    const current = await snapshot(window);

    expect(current.projects.find((item) => item.id === selected.id)?.repositories).toEqual(
      selected.repositories,
    );

    expect(current.missions).toEqual([
      expect.objectContaining({
        id: missionId,
        projectId: selected.id,
        name: "Historical terminal",
        mode: "worktree",
        harnessId: null,
        agentAccountId: null,
        workspaces: [{ repositoryId: registered.id, branch: "legacy/work", workspacePath }],
      }),
    ]);

    expect(current.sessions).toEqual([
      {
        id: sessionId,
        missionId,
        repositoryId: registered.id,
        kind: "terminal",
        executionId,
        status: "exited",
        exitCode: 0,
      },
    ]);

    const replay = await request(window, { type: "attach-terminal", sessionId, after: 0 });

    if (replay.type !== "terminal-replay") throw new Error("Expected historical replay");

    expect(replay.replay.events).toHaveLength(2);
    expect(replay.replay.events[0]).toMatchObject({
      executionId,
      type: "data",
      data: "Saved historical terminal output\r\n",
    });

    await window.reload();

    await expect(window.locator(".xterm-accessibility-tree")).toContainText(
      "Saved historical terminal output",
    );

    expect(git(repository, "branch", "--show-current")).toBe("main");
  });
});

test("Mission header controls preparation, hidden approvals, real Git refresh and the existing terminal without losing drafts", async () => {
  test.skip(
    process.platform === "win32",
    "Uses the isolated POSIX controlled native CLI and shell",
  );

  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    const bin = await isolatedBin(desktop.directory);
    const { directory: gitDirectory, gate: gitGate } = await gatedGit(
      desktop.directory,
      "preparation",
    );

    const repository = path.join(desktop.directory, "header-repository");
    await commitFixture(repository);
    const secondRepository = path.join(desktop.directory, "header-secondary");
    await commitFixture(secondRepository);
    await writeFile(path.join(repository, "README.txt"), "Uncommitted work stays here\n");
    await writeFile(path.join(repository, "untracked.txt"), "Untracked work stays here\n");
    const dirty = git(repository, "status", "--porcelain");
    pi.server.script("fixture:approval-gated", (turn, step) =>
      step === 0
        ? {
            chunks: [{ hold: isResumed(turn) ? "followup-approval" : "approval" }],
            toolCall: { name: "bash", arguments: { command: "printf controlled-fixture" } },
          }
        : approvalScript("printf controlled-fixture")(turn, step),
    );

    const window = await desktop.launch({
      PATH: `${gitDirectory}${path.delimiter}${bin}`,
      CHEF_NODE_EXECUTABLE: process.execPath,
      SHELL: "/bin/sh",
      ENV: "/dev/null",
    });

    await piAccount(window);

    await window.emulateMedia({ reducedMotion: "reduce" });
    const selected = await project(window, [repository, secondRepository]);
    await setApprovalMode(window, "ask");
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const projectChoice = window.getByRole("combobox", {
      name: "Project",
      exact: true,
    });

    const prompt = window.getByRole("combobox", {
      name: "Prompt",
      exact: true,
    });

    const workspaceChoice = window.getByRole("button", { name: /^Workspace: / });
    const accountChoice = window.getByRole("button", { name: /^Model: / });
    const startButton = window.getByRole("button", {
      name: "Start thread",
      exact: true,
    });

    await expect(accountChoice).toHaveAccessibleName(/^Model: Fixture Lab/);

    await projectChoice.focus();
    await window.keyboard.press("Tab");

    await expect(prompt).toBeFocused();

    await prompt.fill("fixture:approval-gated");

    await window.keyboard.press("Tab");

    await expect(window.getByRole("button", { name: "Attach files", exact: true })).toBeFocused();

    await window.keyboard.press("Tab");

    await expect(
      window.getByRole("button", { name: "Rephrase prompt", exact: true }),
    ).toBeFocused();

    await window.keyboard.press("Tab");

    await expect(accountChoice).toBeFocused();

    const traitsChoice = window.getByRole("button", { name: /^Model options: / });

    await expect(traitsChoice).toBeVisible();

    await window.keyboard.press("Tab");

    await expect(traitsChoice).toBeFocused();

    await window.keyboard.press("Tab");

    await expect(startButton).toBeFocused();

    await window.keyboard.press("Tab");

    await expect(workspaceChoice).toBeFocused();

    await workspaceChoice.press("Enter");
    await window.getByRole("menuitemradio", { name: "Existing checkout", exact: true }).click();

    await expect(workspaceChoice).toHaveAccessibleName("Workspace: Existing checkout");

    await workspaceChoice.focus();
    await window.keyboard.press("Shift+Tab");

    await expect(startButton).toBeFocused();

    await runEffect(
      Effect.tryPromise({
        try: async () => {
          await writeFile(`${gitGate}.armed`, "");
          await startButton.press("Enter");

          await expect
            .poll(async () => readFile(`${gitGate}.waiting`, "utf8").catch(() => null))
            .toMatch(/^\d+$/);

          const [preparing] = (await snapshot(window)).missions;

          expect(preparing).toMatchObject({ mode: "checkout", workspaces: [] });
          expect(
            (await events(window, preparing!.id))
              .filter((event) => event.type === "run-status")
              .map((event) => event.status),
          ).toEqual(["preparing"]);

          expect(pi.server.conversationRequests()).toEqual([]);

          await desktop.screenshot(test.info().outputPath("mission-ui-native-start-pending.png"));
          await writeFile(`${gitGate}.released`, "");

          const stop = window.getByRole("button", {
            name: "Stop agent",
            exact: true,
          });

          await expect(stop).toBeEnabled();

          const liveStatus = window
            .locator("header")
            .filter({ has: window.getByRole("button", { name: "Add pane", exact: true }) })
            .getByRole("status");

          await expect(liveStatus).toHaveCount(1);

          const liveOwner = await liveStatus.elementHandle();

          if (!liveOwner) throw new Error("Expected the native header live status before approval");
          const draft = window.getByRole("combobox", {
            name: "Message",
            exact: true,
          });

          await expect(liveStatus).toHaveText("Agent responding…");

          await draft.fill("Preserve my hidden Thread draft");
          await window
            .getByRole("button", { name: "Pane actions for Thread", exact: true })
            .click();

          await window.getByRole("menuitem", { name: "Close pane", exact: true }).click();

          await expect(
            window.getByRole("region", { name: "Mission thread", exact: true }),
          ).toHaveCount(0);

          const parkedChat = window.getByRole("region", {
            name: "Mission thread",
            exact: true,
            includeHidden: true,
          });

          await expect(parkedChat).toHaveCount(1);
          expect(
            await parkedChat.evaluate((node) => Boolean(node.closest("[hidden][inert]"))),
          ).toBe(true);

          pi.server.release("approval");

          await expect(liveStatus).toHaveText("Waiting for your approval");
          expect(await liveOwner.evaluate((node) => node.isConnected)).toBe(true);

          const approval = window.getByRole("region", {
            name: "Agent approval",
            exact: true,
          });

          await expect(approval).toHaveCount(0);

          const mission = (await snapshot(window)).missions[0]!;
          const workspace = window.getByRole("region", {
            name: "Mission workspaces",
            exact: true,
          });

          const workspacesTrigger = window
            .locator("header")
            .getByRole("button", { name: /^Mission workspaces:/ });

          await workspacesTrigger.click();

          await expect(
            workspace.getByRole("note").getByText("Existing checkout", { exact: true }),
          ).toBeVisible();

          await window.keyboard.press("Escape");

          await expect(workspace).toHaveCount(0);
          expect(git(repository, "status", "--porcelain")).toBe(dirty);

          await addPane(window, "Terminal");

          expect(
            (await snapshot(window)).sessions.filter((session) => session.kind === "terminal"),
          ).toHaveLength(0);

          const terminalWorkspace = window.getByRole("combobox", {
            name: "Workspace for Terminal 1",
            exact: true,
          });

          await expect(terminalWorkspace).toBeEnabled();

          await terminalWorkspace.click();
          await window.getByRole("option", { name: "header-repository", exact: true }).click();
          const terminal = window.getByRole("region", {
            name: "Terminal",
            exact: true,
          });

          const showTerminal = async () => {
            const tab = window.getByRole("tab", { name: "Terminal 1", exact: true });

            if ((await tab.count()) > 0) await tab.click();
            else await addPane(window, "Reopen Terminal 1");

            await expect(terminal).toBeVisible();
          };

          await terminalInput(
            terminal,
            'printf \'\\nHEADER_SHELL_%s\\nHEADER_CWD_%s\\n\' "$$" "$PWD"',
          );

          await expect(terminal).toContainText(/HEADER_SHELL_\d+/);
          await expect(terminal).toContainText(`HEADER_CWD_${await realpath(repository)}`);

          const shellPid = (await terminal.innerText()).match(/HEADER_SHELL_(\d+)/)?.[1];

          if (!shellPid) throw new Error("Expected the actual owned shell PID in terminal output");
          const shell = (await snapshot(window)).sessions.find(
            (session) => session.kind === "terminal",
          )!;

          const review = window.getByRole("button", {
            name: "Review pending approval",
            exact: true,
          });

          await expectReachableWithoutScrolling(review);
          await review.focus();
          await review.press("Enter");

          await expect(approval).toBeFocused();
          await expect(draft).toHaveText("Preserve my hidden Thread draft");

          await window
            .getByRole("button", { name: "Pane actions for Thread", exact: true })
            .click();

          await window.getByRole("menuitem", { name: "Close pane", exact: true }).click();

          for (const theme of ["Light", "Dark"]) {
            await desktop.resize(1280, 900);
            await window.getByRole("link", { name: "Settings", exact: true }).click();
            await window.getByRole("link", { name: "Appearance", exact: true }).click();
            await window
              .getByRole("group", { name: "Color theme" })
              .getByRole("button", { name: theme, exact: true })
              .click();

            await window.evaluate((id) => {
              location.hash = `/missions/${id}`;
            }, mission.id);

            for (const zoom of [1, 2]) {
              await desktop.resize(720, 600, zoom);
              await expectReachableWithoutScrolling(
                window.getByRole("heading", { name: mission.name, exact: true }),
              );

              await expectReachableWithoutScrolling(
                window.getByRole("link", { name: selected.name, exact: true }),
              );

              await desktop.screenshot(
                test
                  .info()
                  .outputPath(
                    `mission-ui-header-${theme.toLowerCase()}-${zoom === 2 ? "200-percent" : "narrow"}.png`,
                  ),
              );

              for (const control of [review, stop, workspacesTrigger]) {
                await expectReachableWithoutScrolling(control);
              }

              if (zoom === 2) {
                await workspacesTrigger.focus();
                await workspacesTrigger.press("Enter");

                await expect(workspace).toBeVisible();

                await expectReachableWithoutScrolling(
                  workspace.getByRole("button", { name: "Refresh", exact: true }),
                );

                await desktop.screenshot(
                  test
                    .info()
                    .outputPath(`mission-ui-workspaces-${theme.toLowerCase()}-200-percent.png`),
                );

                for (const [name, directory] of [
                  ["header-repository", repository],
                  ["header-secondary", secondRepository],
                ] as const) {
                  const input = workspace.getByRole("textbox", {
                    name: `Workspace path for ${name}`,
                    exact: true,
                  });

                  await input.focus();

                  await expect(input).toHaveAttribute("readonly", "");
                  await expect(input).toHaveValue(await realpath(directory));
                  await expect
                    .poll(() =>
                      input.evaluate((element: HTMLInputElement) =>
                        element.value.slice(element.selectionStart ?? 0, element.selectionEnd ?? 0),
                      ),
                    )
                    .toBe(await realpath(directory));

                  await expectReachableWithoutScrolling(input);

                  await expect
                    .poll(() =>
                      workspace.evaluate(
                        (element) =>
                          element.getBoundingClientRect().right <= innerWidth &&
                          element.scrollWidth <= element.clientWidth,
                      ),
                    )
                    .toBe(true);
                }

                await window.keyboard.press("Escape");

                await expect(workspace).toHaveCount(0);
                await expect(workspacesTrigger).toBeFocused();
              }

              await expect
                .poll(() =>
                  window
                    .locator("#main-content")
                    .evaluate((element) => element.scrollWidth <= element.clientWidth),
                )
                .toBe(true);

              await showTerminal();

              await expect(terminal).toBeInViewport();

              const marker = `SMALL_${theme}_${zoom}_`;
              await terminalInput(terminal, `printf '\\n${marker}%s\\n' "$$"`);

              await expect(terminal).toContainText(`${marker}${shellPid}`);

              await desktop.screenshot(
                test.info().outputPath(`mission-ui-terminal-${theme.toLowerCase()}-${zoom}.png`),
              );
            }
          }

          await desktop.resize(1280, 900);
          await review.focus();
          await expectReachableWithoutScrolling(review);
          await review.press("Enter");

          await expect(approval).toBeFocused();

          await expectReachableWithoutScrolling(
            approval.getByRole("heading", { name: "Run command", exact: true }),
          );

          await desktop.screenshot(
            test.info().outputPath("mission-ui-hidden-approval-request.png"),
          );

          const transcript = window.getByRole("region", {
            name: "Thread transcript",
            exact: true,
          });

          await transcript.focus();
          await transcript.press("PageDown");
          await expectReachableWithoutScrolling(approval.getByText("Bash", { exact: true }));

          await desktop.screenshot(test.info().outputPath("mission-ui-hidden-approval-tool.png"));
          await transcript.press("PageDown");
          await transcript.press("PageDown");
          await expectReachableWithoutScrolling(approval.locator("pre").first());
          await desktop.screenshot(
            test.info().outputPath("mission-ui-hidden-approval-command.png"),
          );

          await approval.focus();
          await approval.press("Tab");
          await window.keyboard.press("Tab");
          const deny = approval.getByRole("button", { name: "Deny", exact: true });

          await expect(deny).toBeFocused();

          await expectReachableWithoutScrolling(deny);
          await expectReachableWithoutScrolling(
            approval.getByRole("button", { name: "Allow once", exact: true }),
          );

          await desktop.screenshot(
            test.info().outputPath("mission-ui-hidden-approval-control.png"),
          );

          git(repository, "checkout", "-b", "changed-outside-chef");
          await workspacesTrigger.focus();
          await expectReachableWithoutScrolling(workspacesTrigger);
          await workspacesTrigger.press("Enter");
          const refresh = workspace.getByRole("button", {
            name: "Refresh",
            exact: true,
          });

          await expect(refresh).toBeEnabled();

          await refresh.focus();
          await expectReachableWithoutScrolling(refresh);
          await refresh.press("Enter");

          await expect(workspace.getByText("changed-outside-chef", { exact: true })).toBeVisible();
          await expect(workspacesTrigger).toContainText("header-repository: changed-outside-chef");

          const checkoutPath = await realpath(repository);

          await expect
            .poll(
              async () =>
                (await snapshot(window)).missions
                  .find((item) => item.id === mission.id)
                  ?.workspaces.find((item) => item.workspacePath === checkoutPath)?.branch,
            )
            .toBe("changed-outside-chef");

          const pathInput = workspace.getByRole("textbox", {
            name: "Workspace path for header-repository",
            exact: true,
          });

          await expect(pathInput).toHaveAttribute("readonly", "");

          await pathInput.focus();

          await expect
            .poll(() =>
              pathInput.evaluate((input: HTMLInputElement) =>
                input.value.slice(input.selectionStart ?? 0, input.selectionEnd ?? 0),
              ),
            )
            .toBe(await realpath(repository));

          await window.keyboard.press("Escape");

          await expect(workspace).toHaveCount(0);

          await stop.focus();
          await expectReachableWithoutScrolling(stop);
          await stop.press("Enter");
          await finished(window, mission.id, "cancelled");

          await expect(stop).toHaveCount(0);
          expect(
            (await snapshot(window)).sessions.find((session) => session.id === shell.id),
          ).toMatchObject({
            kind: "terminal",
            status: "running",
          });

          await showTerminal();
          await terminalInput(terminal, "printf '\\nALIVE_%s\\n' \"$$\"");

          await expect(terminal).toContainText(`ALIVE_${shellPid}`);
          expect(
            (await snapshot(window)).sessions
              .filter((session) => session.kind === "terminal")
              .map((session) => session.id),
          ).toEqual([shell.id]);

          expect(git(repository, "status", "--porcelain")).toBe(dirty);

          await window.getByRole("tab", { name: "Thread", exact: true }).click();
          const followupLiveOwner = await liveStatus.elementHandle();

          if (!followupLiveOwner)
            throw new Error("Expected the returned Mission view live status before followup");

          await draft.fill("fixture:approval-gated");
          await draft.press("Enter");
          await finished(window, mission.id, "running");

          await expect(liveStatus).toHaveText("Agent responding…");

          await window
            .getByRole("button", { name: "Pane actions for Thread", exact: true })
            .click();

          await window.getByRole("menuitem", { name: "Close pane", exact: true }).click();

          await expect(
            window.getByRole("region", { name: "Mission thread", exact: true }),
          ).toHaveCount(0);

          await expect(parkedChat).toHaveCount(1);
          expect(
            await parkedChat.evaluate((node) => Boolean(node.closest("[hidden][inert]"))),
          ).toBe(true);

          pi.server.release("followup-approval");

          await expect(liveStatus).toHaveText("Waiting for your approval");
          expect(await followupLiveOwner.evaluate((node) => node.isConnected)).toBe(true);

          await desktop.screenshot(test.info().outputPath("mission-ui-parked-approval-live.png"));
          await expectReachableWithoutScrolling(review);
          await review.focus();
          await review.press("Enter");

          await expect(approval).toBeFocused();

          await deny.focus();
          await expectReachableWithoutScrolling(deny);
          await deny.press("Enter");
          await finished(window, mission.id);

          await expect(approval).toHaveCount(0);
          await expect(liveStatus).toHaveText("Response complete");
          expect(await followupLiveOwner.evaluate((node) => node.isConnected)).toBe(true);

          await desktop.screenshot(
            test.info().outputPath("mission-ui-denied-approval-complete.png"),
          );

          const resolved = (await events(window, mission.id)).filter(
            (event) => event.type === "approval-resolved",
          );

          expect(resolved.at(-1)?.decision).toBe("deny");

          await desktop.resize(1280, 900);
          await showTerminal();
          await stopTerminal(window, terminal);
        },
        catch: (error) => error,
      }).pipe(
        Effect.ensuring(
          Effect.promise(async () => {
            await writeFile(`${gitGate}.released`, "");
            pi.server.release("approval");
            pi.server.release("followup-approval");
          }),
        ),
      ),
    );
  });
});

test("New Mission onboarding and restored empty Mission offer real recovery destinations", async () => {
  test.skip(process.platform === "win32", "Uses the isolated POSIX controlled native CLI");
  await withPiDesktop(async (desktop) => {
    const bin = await isolatedBin(desktop.directory);
    await symlink(
      execFileSync("which", ["git"], { encoding: "utf8" }).trim(),
      path.join(bin, "git"),
    );

    const environment = {
      PATH: bin,
      CHEF_NODE_EXECUTABLE: process.execPath,
    };

    let window = await desktop.launch(environment);

    await expect(
      window.getByRole("heading", {
        name: "Create a Project to start",
        exact: true,
      }),
    ).toBeVisible();

    const manageProjects = window.getByRole("link", {
      name: "Manage Projects",
      exact: true,
    });

    await manageProjects.focus();
    await manageProjects.press("Enter");

    await expect(window.getByRole("button", { name: "New project", exact: true })).toBeVisible();

    const selected = await project(window, []);
    const missionId = await start(window, selected, "Discuss the product", []);
    await finished(window, missionId);
    await desktop.close();
    await desktop.stopDaemon();
    execFileSync(process.execPath, [
      "--input-type=module",
      "-e",
      'import { DatabaseSync } from "node:sqlite"; const db = new DatabaseSync(process.argv[1]); db.prepare("DELETE FROM thread_events WHERE mission_id = ?").run(process.argv[2]); db.close();',
      path.join(desktop.dataDirectory, "chef.sqlite"),
      missionId,
    ]);

    window = await desktop.launch(environment);
    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, missionId);

    await expect(
      window.getByRole("heading", { name: "No messages yet", exact: true }),
    ).toBeVisible();

    const thread = window.getByRole("region", {
      name: "Mission thread",
      exact: true,
    });

    const message = thread.getByRole("combobox", {
      name: "Message",
      exact: true,
    });

    await expect(message).toBeEnabled();

    await message.fill("A real draft in the empty restored thread");

    await expect(message).toHaveText("A real draft in the empty restored thread");

    await desktop.screenshot(test.info().outputPath("mission-ui-empty-restored-history.png"));
    const followup = thread.getByRole("button", { name: "Send message", exact: true });

    await expect(followup).toBeEnabled();

    await expectReachableWithoutScrolling(followup);
    await followup.hover();
    const tooltip = window.getByText("Send message", { exact: true });

    await expect(tooltip).toBeVisible();

    await desktop.screenshot(test.info().outputPath("mission-ui-followup-tooltip-hover.png"));
    await window.mouse.move(0, 0);

    await expect(tooltip).toBeHidden();

    await message.focus();
    await window.keyboard.press("Tab");

    await expect(thread.getByRole("button", { name: "Attach files", exact: true })).toBeFocused();

    const rephrase = thread.getByRole("button", { name: "Rephrase prompt", exact: true });

    await expect(rephrase).toBeVisible();

    await window.keyboard.press("Tab");

    await expect(rephrase).toBeFocused();

    await window.keyboard.press("Tab");

    await expect(thread.getByRole("button", { name: /^Model: / })).toBeFocused();

    const traits = thread.getByRole("button", { name: /^Model options: / });

    await expect(traits).toBeVisible();

    await window.keyboard.press("Tab");

    await expect(traits).toBeFocused();

    await window.keyboard.press("Tab");

    await expect(followup).toBeFocused();
    await expect(tooltip).toBeVisible();

    await desktop.screenshot(test.info().outputPath("mission-ui-followup-tooltip-focus.png"));
    await followup.press("Enter");
    await finished(window, missionId);
    const received = await events(window, missionId);

    expect(
      received.some((event) => event.type === "message-start" && event.role === "assistant"),
    ).toBe(true);

    await expect(thread.getByRole("article", { name: "Pi message", exact: true })).toBeVisible();

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, randomUUID());

    const missing = window.getByRole("region", {
      name: "Mission not found",
      exact: true,
    });

    await expect(missing).toBeVisible();

    await desktop.screenshot(test.info().outputPath("mission-ui-not-found.png"));
    await missing.getByRole("link", { name: "View Projects", exact: true }).focus();
    await window.keyboard.press("Enter");

    await expect(window.getByRole("button", { name: "New project", exact: true })).toBeVisible();

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, randomUUID());

    await missing.getByRole("link", { name: "New mission", exact: true }).focus();
    await window.keyboard.press("Enter");

    await expect(window.getByRole("region", { name: "New mission", exact: true })).toBeVisible();

    for (const theme of ["Light", "Dark"]) {
      await desktop.resize(1280, 900);
      await window.getByRole("link", { name: "Settings", exact: true }).click();
      await window.getByRole("link", { name: "Appearance", exact: true }).click();
      await window
        .getByRole("group", { name: "Color theme" })
        .getByRole("button", { name: theme, exact: true })
        .click();

      await window.evaluate(() => {
        location.hash = "/";
      });

      await desktop.resize(720, 600, 2);
      const form = window.getByRole("region", {
        name: "New mission",
        exact: true,
      });

      const prompt = form.getByRole("combobox", {
        name: "Prompt",
        exact: true,
      });

      await prompt.fill("Discuss the product");

      for (const [choice, popup] of [
        [form.getByRole("combobox", { name: "Project", exact: true }), window.getByRole("listbox")],
        [
          form.getByRole("button", { name: /^Model: / }),
          window.getByRole("dialog", { name: "Choose model", exact: true }),
        ],
      ] as const) {
        await choice.focus();
        await expectReachableWithoutScrolling(choice);
        await choice.press("Enter");

        await expect(popup).toBeVisible();

        await window.keyboard.press("Escape");

        await expect(popup).toHaveCount(0);
      }

      await prompt.focus();
      await expectReachableWithoutScrolling(prompt);

      await expect
        .poll(() =>
          window
            .locator("#main-content")
            .evaluate((element) => element.scrollWidth <= element.clientWidth),
        )
        .toBe(true);

      await desktop.screenshot(
        test.info().outputPath(`new-mission-${theme.toLowerCase()}-200-percent.png`),
      );

      const startButton = form.getByRole("button", {
        name: "Start thread",
        exact: true,
      });

      await startButton.focus();
      await expectReachableWithoutScrolling(startButton);

      await expect(startButton).toBeEnabled();

      await startButton.press("Enter");

      await expect(window).toHaveURL(/#\/missions\/[a-z0-9-]+$/);

      const startedId = new URL(window.url()).hash.replace("#/missions/", "");
      await finished(window, startedId);
    }
  });
});

test("Mission Refresh preserves Git inspection errors but uses only global Reconnect when an in-flight inspection disconnects", async () => {
  test.skip(process.platform === "win32", "Uses the isolated POSIX controlled native CLI");
  await withPiDesktop(async (desktop) => {
    const repository = path.join(desktop.directory, "refresh-recovery");
    await commitFixture(repository);
    const movedRepository = `${repository}-moved`;
    const bin = await isolatedBin(desktop.directory);
    const { directory: gitDirectory, gate: gitGate } = await gatedGit(
      desktop.directory,
      "inspection",
    );

    const window = await desktop.launch({
      PATH: `${gitDirectory}${path.delimiter}${bin}`,
      CHEF_NODE_EXECUTABLE: process.execPath,
    });

    const selected = await project(window, [repository]);
    const missionId = await start(window, selected, "Discuss the product", [], "checkout");

    await finished(window, missionId);
    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, missionId);

    const workspace = window.getByRole("region", { name: "Mission workspaces", exact: true });
    const workspacesTrigger = window
      .locator("header")
      .getByRole("button", { name: /^Mission workspaces:/ });

    const refresh = workspace.getByRole("button", { name: "Refresh", exact: true });
    const draft = window.getByRole("combobox", { name: "Message", exact: true });
    const service = window.getByRole("region", { name: "Service connection", exact: true });
    const branch = (await snapshot(window)).missions.find((item) => item.id === missionId)!
      .workspaces[0]!.branch;

    let moved = false;

    await runEffect(
      Effect.tryPromise({
        try: async () => {
          await draft.fill("Keep this recovery draft");
          await workspacesTrigger.click();

          await expect(refresh).toBeEnabled();

          await rename(repository, movedRepository);
          moved = true;
          await refresh.focus();
          await refresh.press("Enter");

          await expect(workspace.getByRole("alert")).toBeVisible();
          await expect(workspacesTrigger).toContainText("Refresh failed");

          await desktop.stopDaemon();

          await expect(service).toBeVisible();
          await expect(refresh).toBeDisabled();
          await expect(workspace.getByRole("alert")).toBeVisible();
          await expect(window.getByRole("button", { name: "Reconnect", exact: true })).toHaveCount(
            1,
          );

          await expect(draft).toHaveText("Keep this recovery draft");

          await rename(movedRepository, repository);
          moved = false;
          await service.getByRole("button", { name: "Reconnect", exact: true }).focus();
          await window.keyboard.press("Enter");

          await expect(service).toBeHidden();
          await expect(workspacesTrigger).toContainText("Refresh failed");

          await workspacesTrigger.click();

          await expect(refresh).toBeEnabled();

          await refresh.focus();
          await refresh.press("Enter");

          await expect(workspace.getByRole("alert")).toHaveCount(0);
          await expect(workspacesTrigger).not.toContainText("Refresh failed");
          await expect(refresh).toBeEnabled();

          await writeFile(`${gitGate}.armed`, "");
          await refresh.press("Enter");

          await expect
            .poll(() => readFile(`${gitGate}.waiting`, "utf8").catch(() => null))
            .toMatch(/^\d+$/);

          await expect(refresh).toBeDisabled();

          await desktop.stopDaemon();

          await expect(service).toBeVisible();
          await expect(refresh).toBeDisabled();
          await expect(workspace.getByRole("alert")).toHaveCount(0);
          await expect(window.getByRole("button", { name: "Reconnect", exact: true })).toHaveCount(
            1,
          );

          await expect(draft).toHaveText("Keep this recovery draft");

          await desktop.screenshot(
            test.info().outputPath("mission-ui-inflight-refresh-disconnected.png"),
          );

          await writeFile(`${gitGate}.released`, "");
          await service.getByRole("button", { name: "Reconnect", exact: true }).focus();
          await window.keyboard.press("Enter");

          await expect(service).toBeHidden();
          await expect(workspacesTrigger).not.toContainText("Refresh failed");

          await workspacesTrigger.click();

          await expect(refresh).toBeEnabled();
          await expect(workspace.getByRole("alert")).toHaveCount(0);

          await refresh.focus();
          await refresh.press("Enter");

          await expect(refresh).toBeEnabled();
          expect(
            (await snapshot(window)).missions.find((item) => item.id === missionId)?.workspaces[0]
              ?.branch,
          ).toBe(branch);

          await expect(draft).toHaveText("Keep this recovery draft");
        },
        catch: (error) => error,
      }).pipe(
        Effect.ensuring(
          Effect.promise(async () => {
            await writeFile(`${gitGate}.released`, "");

            if (moved) await rename(movedRepository, repository);
          }),
        ),
      ),
    );
  });
});

test("parked Thread announces a delegated child approval without changing its running parent's status", async () => {
  test.skip(process.platform === "win32", "Uses the isolated POSIX controlled native CLI");
  await withPiDesktop(async (desktop, pi) => {
    const repository = path.join(desktop.directory, "child-approval-repository");
    await commitFixture(repository);
    const task = "Inspect the controlled child";
    delegateScript(pi.server, "Delegate the child that asks", [{ task, tools: ["Bash"] }]);
    pi.server.script(
      `Delegated mission:
${task}`,
      (turn, step) =>
        step === 0
          ? {
              chunks: [{ hold: "child-approval" }],
              toolCall: { name: "bash", arguments: { command: "printf controlled-child-fixture" } },
            }
          : approvalScript("printf controlled-child-fixture")(turn, step),
    );

    const window = await desktop.launch();

    const selected = await project(window, [repository]);
    const missionId = await start(window, selected, "Delegate the child that asks", [
      selected.repositories[0]!.id,
    ]);

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, missionId);

    const approval = window.getByRole("region", { name: "Agent approval", exact: true });
    const allow = approval.getByRole("button", { name: "Allow once", exact: true });

    await expect(approval.getByText(task, { exact: true })).toBeVisible();

    await allow.focus();
    await expectReachableWithoutScrolling(allow);
    await allow.press("Enter");

    const durableRuns = (): Array<{ id: string; parentRunId: string | null; status: string }> =>
      JSON.parse(
        execFileSync(
          process.execPath,
          [
            "--input-type=module",
            "-e",
            `import { DatabaseSync } from "node:sqlite";
            const db = new DatabaseSync(process.argv[1], { readOnly: true });
            const rows = db.prepare("SELECT id, parent_run_id AS parentRunId, status FROM thread_runs WHERE mission_id = ?").all(process.argv[2]);
            db.close();
            process.stdout.write(JSON.stringify(rows));`,
            path.join(desktop.dataDirectory, "chef.sqlite"),
            missionId,
          ],
          { encoding: "utf8" },
        ),
      );

    await runEffect(
      Effect.tryPromise({
        try: async () => {
          await expect
            .poll(() => durableRuns().filter((run) => run.parentRunId !== null))
            .toHaveLength(1);

          const parent = durableRuns().find((run) => run.parentRunId === null)!;
          const child = durableRuns().find((run) => run.parentRunId === parent.id)!;

          await expect
            .poll(() => durableRuns().map((run) => run.status))
            .toEqual(["running", "running"]);

          const liveStatus = window
            .locator("header")
            .filter({ has: window.getByRole("button", { name: "Add pane", exact: true }) })
            .getByRole("status");

          await expect(liveStatus).toHaveCount(1);
          await expect(liveStatus).toHaveText("Agent responding…");

          const liveOwner = await liveStatus.elementHandle();

          if (!liveOwner)
            throw new Error("Expected the parent header live owner before child approval");

          await window
            .getByRole("button", { name: "Pane actions for Thread", exact: true })
            .click();

          await window.getByRole("menuitem", { name: "Close pane", exact: true }).click();

          await expect(
            window.getByRole("region", { name: "Mission thread", exact: true }),
          ).toHaveCount(0);

          const parked = window.getByRole("region", {
            name: "Mission thread",
            exact: true,
            includeHidden: true,
          });

          expect(await parked.evaluate((node) => Boolean(node.closest("[hidden][inert]")))).toBe(
            true,
          );

          pi.server.release("child-approval");

          await expect
            .poll(() => durableRuns().find((run) => run.id === child.id)?.status)
            .toBe("awaiting-approval");

          expect(durableRuns().find((run) => run.id === parent.id)?.status).toBe("running");

          const review = window.getByRole("button", {
            name: "Review pending approval",
            exact: true,
          });

          await expectReachableWithoutScrolling(review);
          await writeFile(
            test.info().outputPath("mission-ui-child-approval-live.json"),
            JSON.stringify({
              runs: durableRuns(),
              liveText: await liveStatus.textContent(),
              liveOwnerConnected: await liveOwner.evaluate((node) => node.isConnected),
            }),
          );

          await desktop.screenshot(test.info().outputPath("mission-ui-child-approval-parked.png"));

          await expect(liveStatus).toHaveText("Waiting for your approval");
          expect(await liveOwner.evaluate((node) => node.isConnected)).toBe(true);

          await review.focus();
          await review.press("Enter");

          await expect(approval).toBeFocused();

          const deny = approval.getByRole("button", { name: "Deny", exact: true });
          await deny.focus();
          await expectReachableWithoutScrolling(deny);
          await desktop.screenshot(test.info().outputPath("mission-ui-child-approval-deny.png"));
          await deny.press("Enter");
          await finished(window, missionId);
          const completed = durableRuns();

          expect(completed.find((run) => run.id === parent.id)).toMatchObject({
            parentRunId: null,
            status: "completed",
          });

          expect(completed.find((run) => run.id === child.id)).toMatchObject({
            parentRunId: parent.id,
            status: "completed",
          });

          expect(
            (await events(window, missionId)).find(
              (event) => event.type === "approval-resolved" && event.runId === child.id,
            ),
          ).toMatchObject({ decision: "deny" });

          await expect(liveStatus).toHaveText("Response complete");
          expect(await liveOwner.evaluate((node) => node.isConnected)).toBe(true);

          await desktop.screenshot(
            test.info().outputPath("mission-ui-child-approval-complete.png"),
          );
        },
        catch: (error) => error,
      }).pipe(Effect.ensuring(Effect.sync(() => pi.server.release("child-approval")))),
    );
  });
});

test("sidebar Missions show last activity and unread state, rename from the context menu, and archive to Settings until restored", async () => {
  await withPiDesktop(async (desktop) => {
    const window = await desktop.launch();

    const empty = await project(window, []);
    const openedId = await start(window, empty, "Plan the menu", []);
    await request(window, { type: "rename-mission", missionId: openedId, name: "Menu planning" });
    const otherId = await start(window, empty, "Plan the dessert", []);
    const opened = await finished(window, openedId);
    const other = await finished(window, otherId);
    const mission = async (id: string) =>
      (await snapshot(window)).missions.find((item) => item.id === id)!;

    expect(opened.name).toBe("Menu planning");
    expect(opened.lastReadAt! < opened.lastActivityAt).toBe(true);

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, openedId);

    await expect
      .poll(
        async () =>
          (await snapshot(window)).threads.find((item) => item.id === openedId)?.lastReadAt,
      )
      .toBe(opened.lastActivityAt);

    const sidebar = window.getByRole("navigation").first();

    await expect(
      sidebar.getByRole("link", { name: opened.name, exact: true }),
    ).toHaveAccessibleDescription(/^Last activity /);

    const row = sidebar.getByRole("link", { name: other.name, exact: true });

    await expect(row).toHaveAccessibleDescription(/^Unread\. Last activity /);
    await expect(row).toContainText("now");

    await row.hover();
    await window
      .getByRole("button", { name: `More actions for ${other.name}`, exact: true })
      .click();

    await window.getByRole("menuitem", { name: "Mark as read", exact: true }).click();

    await expect.poll(async () => (await mission(otherId)).lastReadAt).toBe(other.lastActivityAt);
    await expect(row).toHaveAccessibleDescription(/^Last activity /);

    await row.click({ button: "right" });
    await window.getByRole("menuitem", { name: "Rename", exact: true }).click();
    const rename = window.getByRole("dialog", { name: "Rename mission", exact: true });
    const name = rename.getByLabel("Name", { exact: true });

    await expect(name).toHaveValue(other.name);

    await name.fill("   ");

    await expect(rename.getByRole("button", { name: "Save", exact: true })).toBeDisabled();

    await name.fill("Dessert service");
    await name.press("Enter");

    await expect(rename).toBeHidden();

    const renamed = sidebar.getByRole("link", { name: "Dessert service", exact: true });

    await expect(renamed).toBeVisible();
    expect((await mission(otherId)).name).toBe("Dessert service");

    await renamed.hover();
    await window.getByRole("button", { name: "Archive Dessert service", exact: true }).click();
    const confirm = window.getByRole("alertdialog", { name: "Archive “Dessert service”?" });

    await confirm.getByRole("button", { name: "Cancel", exact: true }).click();

    await expect(confirm).toBeHidden();
    expect((await mission(otherId)).archivedAt).toBeNull();

    await renamed.hover();
    await window.getByRole("button", { name: "Archive Dessert service", exact: true }).click();
    await confirm.getByRole("button", { name: "Archive", exact: true }).click();

    await expect(renamed).toBeHidden();
    expect((await mission(otherId)).archivedAt).not.toBeNull();

    await window.evaluate(() => {
      location.hash = "/settings/archive";
    });

    const archived = window.getByRole("list", { name: "Archived missions", exact: true });

    await expect(archived).toContainText("Dessert service");

    await archived.getByRole("button", { name: "Restore Dessert service", exact: true }).click();

    await expect(window.getByText("No archived missions", { exact: true })).toBeVisible();
    expect((await mission(otherId)).archivedAt).toBeNull();

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, openedId);

    await expect(sidebar.getByRole("link", { name: "Dessert service", exact: true })).toBeVisible();
  });
});

test("the configured modifier+click archives without confirmation while a plain click still asks", async () => {
  await withPiDesktop(async (desktop) => {
    const window = await desktop.launch();
    const mac = process.platform === "darwin";

    const empty = await project(window, []);
    const firstId = await start(window, empty, "Plan the starters", []);
    const secondId = await start(window, empty, "Plan the mains", []);
    const thirdId = await start(window, empty, "Plan the sides", []);
    const first = { id: firstId, name: "Starters" };
    const second = { id: secondId, name: "Mains" };
    const third = { id: thirdId, name: "Sides" };

    for (const { id, name } of [first, second, third]) {
      await finished(window, id);
      await request(window, { type: "rename-mission", missionId: id, name });
    }

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, thirdId);

    const archivedAt = async (id: string) =>
      (await snapshot(window)).missions.find((item) => item.id === id)!.archivedAt;

    const sidebar = window.getByRole("navigation").first();
    const archiveButton = (name: string) =>
      window.getByRole("button", { name: `Archive ${name}`, exact: true });

    const confirm = (name: string) =>
      window.getByRole("alertdialog", { name: `Archive “${name}”?` });

    await sidebar.getByRole("link", { name: first.name, exact: true }).hover();
    await archiveButton(first.name).click({ modifiers: ["Control"] });

    await expect(sidebar.getByRole("link", { name: first.name, exact: true })).toBeHidden();
    await expect(confirm(first.name)).toBeHidden();
    await expect(window.getByText("Mission archived", { exact: true })).toBeVisible();
    expect(await archivedAt(firstId)).not.toBeNull();

    await window.evaluate(() => {
      location.hash = "/settings/keybinds";
    });

    const shortcuts = window.getByRole("table", { name: "Keyboard shortcuts", exact: true });
    const recorder = shortcuts.getByRole("button", {
      name: /^Archive without confirmation shortcut: /,
    });

    await expect(recorder).toHaveAccessibleName(
      `Archive without confirmation shortcut: ${mac ? "⌃ Control" : "Ctrl"} + Click. Change`,
    );

    await recorder.click();
    await window.keyboard.press("Escape");

    await expect(recorder).toBeVisible();

    await recorder.click();
    await window.keyboard.press("KeyA");

    await expect(shortcuts.getByText(/^Use Ctrl, Alt, Shift/)).toBeVisible();

    await window.keyboard.down("Alt");
    await window.keyboard.up("Alt");

    await expect(recorder).toHaveAccessibleName(
      `Archive without confirmation shortcut: ${mac ? "⌥ Option" : "Alt"} + Click. Change`,
    );

    await expect(
      shortcuts.getByRole("button", {
        name: "Reset Archive without confirmation shortcut",
        exact: true,
      }),
    ).toBeVisible();

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, thirdId);

    const secondRow = sidebar.getByRole("link", { name: second.name, exact: true });

    await secondRow.hover();
    await archiveButton(second.name).click({ modifiers: ["Control"] });
    await archiveButton(second.name).click();

    await expect(confirm(second.name)).toBeVisible();

    await confirm(second.name).getByRole("button", { name: "Cancel", exact: true }).click();

    await expect(confirm(second.name)).toBeHidden();
    expect(await archivedAt(secondId)).toBeNull();

    await secondRow.hover();
    await window
      .getByRole("button", { name: `More actions for ${second.name}`, exact: true })
      .click();

    await window
      .getByRole("menuitem", { name: "Archive", exact: true })
      .click({ modifiers: ["Alt"] });

    await expect(secondRow).toBeHidden();
    await expect(confirm(second.name)).toBeHidden();
    expect(await archivedAt(secondId)).not.toBeNull();

    const thirdRow = sidebar.getByRole("link", { name: third.name, exact: true });

    await thirdRow.hover();
    await archiveButton(third.name).click();

    await expect(confirm(third.name)).toBeVisible();
    expect(await archivedAt(thirdId)).toBeNull();
  });
});

test("controlled CLI: Prune deletes only missions archived longer ago than the chosen hours, with their worktrees", async () => {
  test.skip(process.platform === "win32", "Uses an isolated POSIX controlled CLI");
  await withPiDesktop(async (desktop) => {
    const repository = path.join(desktop.directory, "kitchen");
    await commitFixture(repository);
    let window = await desktop.launch();
    const selected = await project(window, [repository]);
    const ids = [];

    for (const prompt of ["Plan the starter", "Plan the main", "Plan the dessert"])
      ids.push(await start(window, selected, prompt, []));

    const [oldest, older, recent] = await Promise.all(ids.map((id) => finished(window, id)));

    for (const mission of [oldest!, older!, recent!])
      await request(window, {
        type: "set-mission-archived",
        missionId: mission.id,
        archived: true,
      });

    await desktop.close();
    await desktop.stopDaemon();
    execFileSync(process.execPath, [
      "--input-type=module",
      "-e",
      `
      import { DatabaseSync } from 'node:sqlite';
      const [filename, oldest, older] = process.argv.slice(1);
      const db = new DatabaseSync(filename);
      const hoursAgo = (hours) => new Date(Date.now() - hours * 3600000).toISOString();
      db.prepare('UPDATE missions SET archived_at = ? WHERE id = ?').run(hoursAgo(48), oldest);
      db.prepare('UPDATE missions SET archived_at = ? WHERE id = ?').run(hoursAgo(3), older);
      db.close();
    `,
      path.join(desktop.dataDirectory, "chef.sqlite"),
      oldest!.id,
      older!.id,
    ]);

    window = await desktop.launch();
    await window.evaluate(() => {
      location.hash = "/settings/archive";
    });

    await window.getByRole("button", { name: "Prune", exact: true }).click();
    const dialog = window.getByRole("alertdialog", { name: "Prune archived missions?" });
    const hours = dialog.getByLabel("Archived more than", { exact: true });
    const confirm = dialog.getByRole("button", { name: /^Prune/ });

    await expect(hours).toHaveValue("24");
    await expect(hours).toHaveAccessibleDescription(
      "1 mission of 3 will be deleted, with the 1 worktree Chef created for them.",
    );

    await expect(confirm).toHaveText("Prune 1 mission");

    await hours.fill("");

    await expect(confirm).toBeDisabled();

    await hours.fill("100");

    await expect(hours).toHaveAccessibleDescription("No archived mission is older than 100 hours.");
    await expect(confirm).toBeDisabled();

    await hours.fill("2");

    await expect(confirm).toHaveText("Prune 2 missions");

    await confirm.click();

    await expect(dialog).toBeHidden();
    await expect(window.getByText("2 archived missions pruned", { exact: true })).toBeVisible();

    const archived = window.getByRole("list", { name: "Archived missions", exact: true });

    await expect(archived.getByRole("listitem")).toHaveCount(1);
    await expect(archived).toContainText(recent!.name);
    expect((await snapshot(window)).missions.map((mission) => mission.id)).toEqual([recent!.id]);

    for (const mission of [oldest!, older!]) {
      await expect(access(mission.workspaces[0]!.workspacePath)).rejects.toThrow();
      expect(git(repository, "branch", "--list", mission.workspaces[0]!.branch!)).not.toBe("");
    }

    await expect(access(recent!.workspaces[0]!.workspacePath)).resolves.toBeUndefined();
  });
});

test("Archived missions: select several missions and restore them together", async () => {
  await withPiDesktop(async (desktop) => {
    const window = await desktop.launch();

    const empty = await project(window, []);
    const ids = [];

    for (const prompt of ["Plan the starter", "Plan the main", "Plan the dessert"])
      ids.push(await start(window, empty, prompt, []));

    await Promise.all(ids.map((id) => finished(window, id)));

    for (const [index, name] of ["Starter", "Main", "Dessert"].entries())
      await request(window, { type: "rename-mission", missionId: ids[index]!, name });

    for (const missionId of ids)
      await request(window, { type: "set-mission-archived", missionId, archived: true });

    const before = (await snapshot(window)).missions;
    const [starter, main, dessert] = ids.map((id) => before.find((mission) => mission.id === id)!);

    await window.evaluate(() => {
      location.hash = "/settings/archive";
    });

    const archived = window.getByRole("list", { name: "Archived missions", exact: true });
    const selectAll = window.getByRole("checkbox", { name: "Select all", exact: true });

    await expect(archived.getByRole("listitem")).toHaveCount(3);
    await expect(selectAll).not.toBeChecked();

    for (const mission of [starter!, main!])
      await archived.getByRole("checkbox", { name: `Select ${mission.name}`, exact: true }).click();

    await expect(selectAll).toBeChecked({ indeterminate: true });
    await expect(window.getByText("2 selected", { exact: true })).toBeVisible();

    await window.getByRole("button", { name: "Restore", exact: true }).click();

    await expect(window.getByText("2 missions restored", { exact: true })).toBeVisible();
    await expect(archived.getByRole("listitem")).toHaveCount(1);
    await expect(archived).toContainText(dessert!.name);
    await expect(window.getByText("2 selected", { exact: true })).toBeHidden();

    const after = await snapshot(window);
    const archivedAt = (id: string) =>
      after.missions.find((mission) => mission.id === id)?.archivedAt;

    expect(archivedAt(starter!.id)).toBeNull();
    expect(archivedAt(main!.id)).toBeNull();
    expect(archivedAt(dessert!.id)).not.toBeNull();

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, starter!.id);

    const sidebar = window.getByRole("navigation").first();

    for (const mission of [starter!, main!])
      await expect(sidebar.getByRole("link", { name: mission.name, exact: true })).toBeVisible();

    await expect(sidebar.getByRole("link", { name: dessert!.name, exact: true })).toBeHidden();
  });
});

test("controlled CLI: Archived missions deletes the selected missions with their worktrees and keeps running ones", async () => {
  await withPiDesktop(async (desktop) => {
    const repository = path.join(desktop.directory, "kitchen");
    await commitFixture(repository);
    const window = await desktop.launch();

    const selected = await project(window, [repository]);
    const ids = [];

    for (const prompt of ["Plan the starter", "Plan the main", "Plan the dessert"])
      ids.push(await start(window, selected, prompt, []));

    const missions = await Promise.all(ids.map((id) => finished(window, id)));
    const [starter, main, running] = missions;
    const opened = await request(window, {
      type: "open-terminal",
      missionId: running!.id,
      cols: 80,
      rows: 24,
    });

    if (opened.type !== "terminal-opened") throw new Error("Expected real terminal");

    for (const mission of missions)
      await request(window, {
        type: "set-mission-archived",
        missionId: mission.id,
        archived: true,
      });

    await window.evaluate(() => {
      location.hash = "/settings/archive";
    });

    const archived = window.getByRole("list", { name: "Archived missions", exact: true });
    const selectAll = window.getByRole("checkbox", { name: "Select all", exact: true });

    await expect(archived.getByRole("listitem")).toHaveCount(3);

    await selectAll.click();

    await expect(selectAll).toBeChecked();
    await expect(window.getByText("3 selected", { exact: true })).toBeVisible();

    await window.getByRole("button", { name: "Delete", exact: true }).click();
    let dialog = window.getByRole("alertdialog", { name: "Delete 3 archived missions?" });
    let confirm = dialog.getByRole("button", { name: /^Delete/ });

    await expect(dialog).toContainText(
      "Deletes 2 missions and their threads, plus uncommitted changes in 2 worktrees. Branches and your repository checkouts stay on disk. This can’t be undone. 1 running mission will be kept.",
    );

    await expect(confirm).toHaveText("Delete 2 missions");

    await confirm.click();

    await expect(dialog).toBeHidden();
    await expect(window.getByText("2 archived missions deleted", { exact: true })).toBeVisible();
    await expect(archived.getByRole("listitem")).toHaveCount(1);
    await expect(archived).toContainText(running!.name);
    await expect(selectAll).not.toBeChecked();
    expect((await snapshot(window)).missions.map((mission) => mission.id)).toEqual([running!.id]);

    for (const mission of [starter!, main!]) {
      await expect(access(mission.workspaces[0]!.workspacePath)).rejects.toThrow();
      expect(git(repository, "branch", "--list", mission.workspaces[0]!.branch!)).not.toBe("");
    }

    await expect(access(running!.workspaces[0]!.workspacePath)).resolves.toBeUndefined();

    await request(window, { type: "terminate-terminal", sessionId: opened.session.id });

    await expect
      .poll(async () =>
        (await snapshot(window)).sessions.some(
          (session) => session.kind === "terminal" && session.status === "running",
        ),
      )
      .toBe(false);

    await selectAll.click();
    await window.getByRole("button", { name: "Delete", exact: true }).click();
    dialog = window.getByRole("alertdialog", { name: "Delete 1 archived mission?" });
    confirm = dialog.getByRole("button", { name: /^Delete/ });

    await expect(confirm).toHaveText("Delete 1 mission");

    await confirm.click();

    await expect(dialog).toBeHidden();
    await expect(window.getByText("1 archived mission deleted", { exact: true })).toBeVisible();
    await expect(window.getByText("No archived missions", { exact: true })).toBeVisible();
    expect((await snapshot(window)).missions).toEqual([]);
  });
});

test("Git panel stages, discards, commits, publishes and pulls a Mission workspace", async () => {
  await withPiDesktop(async (desktop, pi) => {
    const repository = path.join(desktop.directory, "app");
    const remote = path.join(desktop.directory, "app-remote.git");

    await commitFixture(repository);
    git(desktop.directory, "init", "--bare", "--initial-branch=main", remote);
    git(repository, "remote", "add", "origin", remote);
    git(repository, "push", "--quiet", "origin", "main");

    for (const [key, value] of [
      ["user.name", "Chef test"],
      ["user.email", "test@example.invalid"],
      ["commit.gpgsign", "false"],
      ["core.hooksPath", "/dev/null"],
    ] as const)
      git(repository, "config", key, value);

    const window = await desktop.launch();

    await window.route(/^https?:\/\//, (route) => route.abort());

    const selected = await project(window, [repository]);
    const missionId = await start(window, selected, "Work on the app", [
      selected.repositories[0]!.id,
    ]);

    const mission = await finished(window, missionId);
    const workspace = mission.workspaces[0]!;
    const branch = workspace.branch!;
    const head = () => git(workspace.workspacePath, "rev-parse", "HEAD");

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, mission.id);

    await addPane(window, "Changes");
    const changes = window.getByRole("region", { name: "Git changes", exact: true });

    await expect(changes.getByText("No changes in this workspace.", { exact: true })).toBeVisible();
    await expect(changes.getByText("· Not published", { exact: true })).toBeVisible();

    await writeFile(path.join(workspace.workspacePath, "README.txt"), "Edited in the panel\n");
    await writeFile(path.join(workspace.workspacePath, "notes.txt"), "Notes\n");
    await writeFile(path.join(workspace.workspacePath, "scratch.txt"), "Throwaway\n");
    await changes.getByRole("button", { name: "Refresh changes", exact: true }).click();

    const readme = fileDisclosure(changes, "README.txt");
    await readme.row.hover();
    await changes.getByRole("button", { name: "Stage README.txt", exact: true }).click();

    await expect(fileDisclosure(changes, "README.txt", true).trigger).toBeVisible();
    await expect(changes.getByText("1 staged change.", { exact: false })).toBeVisible();

    await changes
      .getByRole("button", { name: "Discard changes to scratch.txt", exact: true })
      .click();

    const confirm = window.getByRole("alertdialog", { name: "Discard changes to scratch.txt?" });
    await confirm.getByRole("button", { name: "Discard", exact: true }).click();

    await expect(fileDisclosure(changes, "scratch.txt").trigger).toHaveCount(0);
    await expect(access(path.join(workspace.workspacePath, "scratch.txt"))).rejects.toThrow();

    await desktop.screenshot(test.info().outputPath("git-panel-dirty.png"));

    const message = changes.getByRole("textbox", { name: "Commit message", exact: true });
    const generate = changes.getByRole("button", { name: "Generate commit message", exact: true });
    const commitPrompts = () =>
      pi.server.requests
        .filter((turn) => turn.kind === "commit-message")
        .map((turn) => firstUserText(turn));

    await generate.click();

    await expect(message).toHaveValue("Update README.txt\n\nFollows Fixture");
    await expect(message).toBeFocused();

    const [stagedPrompt] = commitPrompts();

    expect(stagedPrompt).toContain("Edited in the panel");
    expect(stagedPrompt).not.toContain("notes.txt");

    await message.fill("Update readme");
    await message.press("ControlOrMeta+Enter");

    await expect(message).toHaveValue("");
    expect(git(workspace.workspacePath, "log", "-1", "--format=%s")).toBe("Update readme");
    await expect(fileDisclosure(changes, "notes.txt").trigger).toBeVisible();
    await expect(changes.getByRole("button", { name: "Commit all", exact: true })).toBeDisabled();

    await message.fill("hold");
    await generate.click();

    const writing = changes.getByRole("status").getByText("Writing a commit message…");

    await expect(writing).toBeVisible();
    await expect(message).not.toBeEditable();

    await changes.getByRole("button", { name: "Stop", exact: true }).click();

    await expect(writing).toHaveCount(0);
    await expect(message).toHaveValue("hold");
    await expect(message).toBeEditable();
    await expect(generate).toBeEnabled();
    await expect(changes.getByRole("alert")).toHaveCount(0);

    await message.fill("docs");
    await generate.click();

    await expect(message).toHaveValue("docs: Add notes.txt\n\nFollows Update readme");
    expect(commitPrompts().at(-1)).toContain("--- new file notes.txt\nNotes");

    await message.fill("Add notes");
    await changes.getByRole("button", { name: "More commit actions", exact: true }).click();
    await window.getByRole("menuitem", { name: "Commit all and push", exact: true }).click();

    await expect(changes.getByText("No changes in this workspace.", { exact: true })).toBeVisible();
    await expect(changes.getByTitle(`origin/${branch}`, { exact: true })).toHaveText("origin");
    expect(git(remote, "rev-parse", `refs/heads/${branch}`)).toBe(head());
    expect(git(workspace.workspacePath, "log", "-2", "--format=%s").split("\n")).toEqual([
      "Add notes",
      "Update readme",
    ]);

    await expect(changes.getByRole("textbox", { name: "Commit message" })).toHaveCount(0);

    const teammate = path.join(desktop.directory, "teammate");
    git(desktop.directory, "clone", "--quiet", "--branch", branch, remote, teammate);
    await writeFile(path.join(teammate, "teammate.txt"), "From a teammate\n");
    git(teammate, "add", "teammate.txt");
    commit(teammate, "Teammate change");
    git(teammate, "push", "--quiet", "origin", branch);

    await changes.getByRole("button", { name: "More Git actions", exact: true }).click();
    await window.getByRole("menuitem", { name: "Fetch", exact: true }).click();
    await changes.getByRole("button", { name: "Pull 1", exact: true }).click();

    await expect(changes.getByRole("status").getByText("Pulled.", { exact: true })).toBeAttached();
    expect(head()).toBe(git(teammate, "rev-parse", "HEAD"));
    await expect(changes.getByRole("button", { name: /^(Pull|Push) / })).toHaveCount(0);
    await expect(
      access(path.join(workspace.workspacePath, "teammate.txt")),
    ).resolves.toBeUndefined();

    await desktop.screenshot(test.info().outputPath("git-panel.png"));
  });
});

test("an archived Mission is deleted permanently from Settings after confirmation", async () => {
  await withPiDesktop(async (desktop) => {
    const window = await desktop.launch();

    const empty = await project(window, []);
    const keptId = await start(window, empty, "Plan the menu", []);
    const doomedId = await start(window, empty, "Plan the dessert", []);
    await finished(window, keptId);
    await finished(window, doomedId);
    await request(window, { type: "rename-mission", missionId: keptId, name: "Menu planning" });
    await request(window, { type: "rename-mission", missionId: doomedId, name: "Dessert service" });

    for (const missionId of [keptId, doomedId])
      await request(window, { type: "set-mission-archived", missionId, archived: true });

    await window.evaluate(() => {
      location.hash = "/settings/archive";
    });

    const archived = window.getByRole("list", { name: "Archived missions", exact: true });
    const remove = archived.getByRole("button", {
      name: "Delete Dessert service permanently",
      exact: true,
    });

    await remove.click();
    const confirm = window.getByRole("alertdialog", {
      name: "Delete “Dessert service” permanently?",
    });

    await expect(confirm).toContainText("This can’t be undone.");

    await confirm.getByRole("button", { name: "Cancel", exact: true }).click();

    await expect(confirm).toBeHidden();
    await expect(archived).toContainText("Dessert service");

    await remove.click();
    await confirm.getByRole("button", { name: "Delete permanently", exact: true }).click();

    await expect(confirm).toBeHidden();
    await expect(window.getByText("“Dessert service” deleted", { exact: true })).toBeVisible();
    await expect(archived).not.toContainText("Dessert service");
    await expect(archived).toContainText("Menu planning");

    const missions = (await snapshot(window)).missions.map((mission) => mission.id);

    expect(missions).toContain(keptId);
    expect(missions).not.toContain(doomedId);
  });
});

test("a sidebar Mission is deleted permanently from its context menu and leaves its page", async () => {
  await withPiDesktop(async (desktop) => {
    const window = await desktop.launch();

    const empty = await project(window, []);
    const keptId = await start(window, empty, "Plan the menu", []);
    const doomedId = await start(window, empty, "Plan the dessert", []);
    await finished(window, keptId);
    await finished(window, doomedId);
    await request(window, { type: "rename-mission", missionId: keptId, name: "Menu planning" });
    await request(window, { type: "rename-mission", missionId: doomedId, name: "Dessert service" });

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, doomedId);

    const sidebar = window.getByRole("navigation").first();
    const row = sidebar.getByRole("link", { name: "Dessert service", exact: true });

    await row.click({ button: "right" });
    await window.getByRole("menuitem", { name: "Delete", exact: true }).click();
    const confirm = window.getByRole("alertdialog", {
      name: "Delete “Dessert service” permanently?",
    });

    await expect(confirm).toContainText("This can’t be undone.");

    await confirm.getByRole("button", { name: "Delete permanently", exact: true }).click();

    await expect(confirm).toBeHidden();
    await expect(window.getByText("“Dessert service” deleted", { exact: true })).toBeVisible();
    await expect(row).toBeHidden();
    await expect(sidebar.getByRole("link", { name: "Menu planning", exact: true })).toBeVisible();
    await expect(window).not.toHaveURL(new RegExp(`#/missions/${doomedId}$`));

    const missions = (await snapshot(window)).missions.map((mission) => mission.id);

    expect(missions).toContain(keptId);
    expect(missions).not.toContain(doomedId);
  });
});

test("Mission pane tabs reorder by drag and by keyboard and keep their order after a reload", async () => {
  test.skip(process.platform === "win32", "Uses POSIX Git fixtures");
  await withPiDesktop(async (desktop) => {
    const repository = path.join(desktop.directory, "engine");

    await commitFixture(repository);
    const window = await desktop.launch();

    const selected = await project(window, [repository]);
    const engine = selected.repositories[0]!;
    const mission = await finished(
      window,
      await start(window, selected, "Reorder tabs", [engine.id]),
    );

    const saved = await request(window, {
      type: "set-mission-layout",
      missionId: mission.id,
      layout: {
        rootId: "main",
        panes: [
          { id: "thread", kind: "thread", repositoryId: null, sessionId: null },
          { id: "changes", kind: "changes", repositoryId: engine.id, sessionId: null },
          { id: "terminal", kind: "terminal", repositoryId: engine.id, sessionId: null },
        ],
        groups: [{ id: "main", tabIds: ["thread", "changes", "terminal"], activeTabId: "thread" }],
        splits: [],
      },
    });

    expect(saved.type).not.toBe("error");

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, mission.id);

    const tabs = window.getByRole("tablist", { name: "Tabs for Thread", exact: true });
    const tab = (name: string) => tabs.getByRole("tab", { name, exact: true });
    const order = () => tabs.getByRole("tab").allInnerTexts();
    const savedOrder = async () =>
      (await snapshot(window)).missions.find((item) => item.id === mission.id)!.layout.groups[0]!
        .tabIds;

    await expect.poll(order).toEqual(["Thread", "Changes 1", "Terminal 1"]);

    await tab("Thread").dragTo(tab("Terminal 1"), { targetPosition: { x: 50, y: 10 } });

    await expect.poll(order).toEqual(["Changes 1", "Terminal 1", "Thread"]);
    await expect(tab("Thread")).toHaveAttribute("aria-selected", "true");
    await expect.poll(savedOrder).toEqual(["changes", "terminal", "thread"]);

    await tab("Changes 1").focus();
    await tab("Changes 1").press("Alt+Shift+ArrowRight");

    await expect.poll(order).toEqual(["Terminal 1", "Changes 1", "Thread"]);
    await expect(tab("Changes 1")).toBeFocused();
    await expect(tab("Thread")).toHaveAttribute("aria-selected", "true");
    await expect(window.getByRole("status", { name: "Pane tab movement", exact: true })).toHaveText(
      "Changes 1 moved to position 2 of 3.",
    );

    await expect.poll(savedOrder).toEqual(["terminal", "changes", "thread"]);

    await window.reload();

    await expect.poll(order).toEqual(["Terminal 1", "Changes 1", "Thread"]);
    await expect(tab("Thread")).toHaveAttribute("aria-selected", "true");
  });
});

test("Mission workspace moves tabs between panes and into new panes without restarting their sessions", async () => {
  test.skip(process.platform === "win32", "Uses a real POSIX shell");
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop) => {
    const repository = path.join(desktop.directory, "engine");
    await commitFixture(repository);
    const environment = {
      SHELL: "/bin/sh",
      ENV: "/dev/null",
    };

    let window = await desktop.launch(environment);
    const selected = await project(window, [repository]);
    const mission = await finished(
      window,
      await start(window, selected, "Work in @engine", [selected.repositories[0]!.id]),
    );

    const layoutOf = async () =>
      (await snapshot(window)).missions.find((item) => item.id === mission.id)!.layout;

    const pane = (title: string) =>
      window.getByRole("region", { name: `${title} pane`, exact: true });

    const tab = (title: string) => window.getByRole("tab", { name: title, exact: true });
    const output = () => window.locator(".xterm-accessibility-tree");
    const movement = window.getByRole("status", { name: "Pane tab movement", exact: true });
    const paneMovement = window.getByRole("status", { name: "Pane movement", exact: true });
    const terminalSessions = async () =>
      (await snapshot(window)).sessions.filter(
        (item) => item.kind === "terminal" && item.missionId === mission.id,
      );

    const dragTabTo = async (title: string, point: () => Promise<{ x: number; y: number }>) => {
      const bounds = (await tab(title).boundingBox())!;
      const x = bounds.x + bounds.width / 2;
      const y = bounds.y + bounds.height / 2;
      await window.mouse.move(x, y);
      await window.mouse.down();
      await window.mouse.move(x + 12, y, { steps: 3 });
      const target = await point();
      await window.mouse.move(target.x, target.y, { steps: 8 });
      await window.mouse.move(target.x + 1, target.y);
    };

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, mission.id);

    await expect(pane("Thread")).toBeVisible();

    await paneAction(window, "Thread", "Split below");
    await window.getByRole("button", { name: "Add Terminal tab", exact: true }).click();
    await terminalInput(
      pane("Terminal 1"),
      'CHEF_PANEL=moved; printf \'identity:%s:%s\\n\' "$$" "$CHEF_PANEL"',
    );

    await expect(output()).toContainText(/identity:\d+:moved/);

    const pid = /identity:(\d+):moved/.exec(await output().innerText())![1]!;
    const sessions = await terminalSessions();

    expect(sessions).toHaveLength(1);

    await dragTabTo("Terminal 1", async () => {
      const chat = (await tab("Thread").boundingBox())!;

      return { x: chat.x + chat.width - 4, y: chat.y + chat.height / 2 };
    });

    await expect(pane("Thread").locator("[data-tab][data-drop]")).toHaveCount(1);

    await window.mouse.up();

    await expect(movement).toHaveText("Terminal 1 moved to Thread pane.");
    await expect(pane("Terminal 1")).toBeVisible();
    await expect(pane("Thread")).toHaveCount(0);
    await expect(tab("Terminal 1")).toBeFocused();
    await expect
      .poll(async () => (await layoutOf()).groups.map((group) => group.tabIds.length))
      .toEqual([2]);

    const merged = await layoutOf();

    expect(merged.splits).toEqual([]);
    expect(merged.groups[0]!.tabIds[0]).toBe(
      merged.panes.find((item) => item.kind === "thread")!.id,
    );

    expect(merged.groups[0]!.activeTabId).toBe(merged.groups[0]!.tabIds[1]);

    await terminalInput(pane("Terminal 1"), 'printf \'attached:%s:%s\\n\' "$$" "$CHEF_PANEL"');

    await expect(output()).toContainText(`attached:${pid}:moved`);

    await dragTabTo("Terminal 1", async () => {
      const bounds = (await pane("Terminal 1").boundingBox())!;

      return { x: bounds.x + bounds.width - 24, y: bounds.y + bounds.height / 2 };
    });

    const preview = pane("Terminal 1").getByText("Drop right", { exact: true });

    await expect(preview).toBeInViewport();

    await window.mouse.up();

    await expect(movement).toHaveText("Terminal 1 moved to a new pane right of Thread.");
    await expect
      .poll(async () => (await pane("Terminal 1").boundingBox())?.x ?? 0)
      .toBeGreaterThan((await pane("Thread").boundingBox())!.x);

    const split = await layoutOf();

    expect(split.groups.map((group) => group.tabIds.length)).toEqual([1, 1]);
    expect(split.splits).toHaveLength(1);
    expect(split.splits[0]!.orientation).toBe("horizontal");

    await dragTabTo("Terminal 1", async () => {
      const bounds = (await pane("Terminal 1").boundingBox())!;

      return { x: bounds.x + bounds.width - 24, y: bounds.y + bounds.height / 2 };
    });

    await expect(pane("Terminal 1").locator("[data-pane-drop-preview]")).toHaveCount(0);

    await window.mouse.up();

    expect(await layoutOf()).toEqual(split);

    await window.getByRole("button", { name: "Pane actions for Terminal 1", exact: true }).click();
    await window.getByRole("menuitem", { name: "Move tab", exact: true }).click();
    await window.getByRole("menuitem", { name: "To Thread pane", exact: true }).click();

    await expect(movement).toHaveText("Terminal 1 moved to Thread pane.");
    await expect(pane("Thread")).toHaveCount(0);
    await expect
      .poll(async () => (await layoutOf()).groups.map((group) => group.tabIds.length))
      .toEqual([2]);

    await window.getByRole("button", { name: "Pane actions for Terminal 1", exact: true }).click();
    await window.getByRole("menuitem", { name: "Move tab", exact: true }).click();
    await window.getByRole("menuitem", { name: "To new pane below", exact: true }).click();

    await expect(movement).toHaveText("Terminal 1 moved to a new pane below Thread.");
    await expect
      .poll(async () => (await pane("Terminal 1").boundingBox())?.y ?? 0)
      .toBeGreaterThan((await pane("Thread").boundingBox())!.y);

    await pane("Terminal 1").scrollIntoViewIfNeeded();
    await beginPaneDrag(window, "Thread");
    const terminalBounds = (await pane("Terminal 1").boundingBox())!;
    await window.mouse.move(terminalBounds.x + terminalBounds.width - 24, terminalBounds.y + 60, {
      steps: 6,
    });

    await window.mouse.move(terminalBounds.x + terminalBounds.width - 25, terminalBounds.y + 60);

    await expect(paneMovement).toHaveText(
      "Thread: right of Terminal 1. Enter to drop, Escape to cancel.",
    );

    await window.mouse.up();

    await expect
      .poll(async () => (await pane("Thread").boundingBox())!.x)
      .toBeGreaterThan((await pane("Terminal 1").boundingBox())!.x);

    await expect
      .poll(async () => (await layoutOf()).splits.map((item) => item.orientation))
      .toEqual(["horizontal"]);

    const saved = await layoutOf();

    await window.reload();

    await expect(pane("Terminal 1")).toBeVisible();
    await expect(pane("Thread")).toBeVisible();
    expect(await layoutOf()).toEqual(saved);
    expect((await pane("Thread").boundingBox())!.x).toBeGreaterThan(
      (await pane("Terminal 1").boundingBox())!.x,
    );

    await terminalInput(pane("Terminal 1"), 'printf \'reloaded:%s:%s\\n\' "$$" "$CHEF_PANEL"');

    await expect(output()).toContainText(`reloaded:${pid}:moved`);
    expect(await terminalSessions()).toEqual(sessions);

    await desktop.close();
    window = await desktop.launch(environment);

    await expect(window).toHaveURL(new RegExp(`#/missions/${mission.id}$`));
    await expect(pane("Terminal 1")).toBeVisible();
    expect(await layoutOf()).toEqual(saved);

    await stopTerminal(window, pane("Terminal 1"));
  });
});
