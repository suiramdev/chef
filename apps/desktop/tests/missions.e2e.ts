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

import type { ThreadEvent, Project, TerminalSession } from "@chef/domain";
import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import { Effect, Exit, Schema } from "effect";
import type { Locator, Page } from "playwright";

import {
  expectNoPaneScrollAbove,
  expectReachableWithoutScrolling,
  withDesktop,
  openFooterLink,
} from "./desktop-fixture";
import { runEffect } from "./effect-runner";
import {
  backToActivity,
  closeMissionSidebar,
  missionSidebar,
  missionTitle,
  openMissionTool,
  openSubagents,
  subagentPanel,
  subagentPrompt,
} from "./mission-sidebar";
import { fixtureGenerations, fixtureReply, chefAccount, withModelDesktop } from "./model-fixture";
import {
  failAfterPartial,
  failBeforeStream,
  firstUserText,
  isResumed,
  lastToolResult,
  messageText,
  stepOf,
  systemText,
  type ModelMatch,
  type ModelRequest,
  type ModelServer,
  type ModelScript,
  type ModelTurn,
} from "./model-server";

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

    expect(reply.events.length).toBeLessThanOrEqual(512);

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

function probeDirectory(server: ModelServer, match: ModelMatch) {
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

function approvalScript(command: string): ModelScript {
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

function subagentsScript(server: ModelServer, match: ModelMatch, tasks: readonly string[]) {
  return server.script(match, (turn, step) =>
    [
      {
        toolCall: {
          name: "run_subagents",
          arguments: { tasks: tasks.map((task) => ({ task })) },
        },
      },
      { text: `Sub-agents: ${lastToolResult(turn)}` },
    ].at(step),
  );
}

async function expectSubagentShows(row: Locator, text: string) {
  const window = row.page();

  await row.getByRole("button").click();

  await expect(subagentPanel(window).getByText(text, { exact: true })).toBeVisible();

  await backToActivity(window);
}

async function start(
  window: Page,
  selected: Project,
  prompt: string,
  repositoryIds: string[],
  mode: "worktree" | "checkout" = "worktree",
) {
  const account = await chefAccount(window);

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

const addPane = openMissionTool;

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

test("Mission header shows the mission's name with no conversation picker and identifies only its actual workspaces, never its Project as a branch", async () => {
  test.skip(process.platform === "win32", "Uses an isolated POSIX controlled CLI");
  await withModelDesktop(async (desktop) => {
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
      await expect(header.getByRole("link")).toHaveCount(0);
      await expect(header.getByText(target.name, { exact: true })).toHaveCount(0);
      await expect(header.getByRole("heading", { name: mission.name, exact: true })).toBeVisible();
      await expect(header.getByRole("button", { name: /^Conversation: / })).toHaveCount(0);
      await expect(stop).toHaveCount(0);

      if (count === 0) {
        await missionTitle(window).click();

        await expect(workspaces).toHaveCount(0);

        await window.keyboard.press("Escape");
      } else {
        await missionTitle(window).click();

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
    }
  });
});

test("a Mission has one conversation, whose thread is the Mission, and it survives closing, reopening and a restart", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(async (desktop, fixture) => {
    const userTexts = (request: ModelRequest) =>
      request.messages.filter((message) => message.role === "user").map(messageText);

    fixture.server.script(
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

    let window = await desktop.launch();
    const selected = await project(window, []);
    const missionId = await start(window, selected, "Remember marker: alpha", []);

    await finished(window, missionId);

    const openMission = () =>
      window.evaluate((id) => {
        location.hash = `/missions/${id}`;
      }, missionId);

    const transcript = () =>
      window.getByRole("region", { name: "Conversation transcript", exact: true });

    const chats = async () =>
      (await snapshot(window)).threads
        .filter((thread) => thread.missionId === missionId)
        .map((thread) => thread.id);

    await openMission();

    await expect(transcript()).toContainText("Native stored marker: alpha");
    await expect(window.getByRole("button", { name: /^Conversation: / })).toHaveCount(0);
    await expect(window.getByRole("menuitem", { name: "New conversation" })).toHaveCount(0);

    await window.getByLabel("Message", { exact: true }).fill("Repeat marker");
    await window.getByRole("button", { name: "Send message", exact: true }).click();

    await expect(
      transcript().getByText("Native stored marker: alpha", { exact: true }),
    ).toHaveCount(2);

    expect(await chats()).toEqual([missionId]);

    await desktop.close();
    await desktop.stopDaemon();
    window = await desktop.launch();
    await openMission();

    await expect(
      transcript().getByText("Native stored marker: alpha", { exact: true }),
    ).toHaveCount(2);

    expect(await chats()).toEqual([missionId]);

    await desktop.screenshot(test.info().outputPath("mission-one-conversation.png"));
  });
});

test("reopening a closed Mission tab shows the Thread history it already read without restoring it again", async () => {
  await withModelDesktop(async (desktop) => {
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
      .getByRole("region", { name: "Mission conversation", exact: true })
      .getByRole("region", { name: "Conversation transcript", exact: true });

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
        if (document.body.textContent?.includes("Restoring conversation…"))
          document.body.dataset.restoringShown = "true";
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
    });

    await open(first);

    await expect(transcript).toContainText("First mission marker");
    expect(await window.evaluate(() => document.body.dataset.restoringShown)).toBeUndefined();

    await expect(transcript).not.toContainText("Second mission marker");
    await expect(transcript.getByText("First mission marker", { exact: true })).toHaveCount(1);

    const pane = window.getByRole("region", { name: "Mission conversation", exact: true });

    await pane.getByLabel("Message", { exact: true }).fill("Follow-up marker");
    await pane.getByRole("button", { name: "Send message", exact: true }).click();
    await finished(window, first);

    await expect(transcript.getByText("Follow-up marker", { exact: true })).toHaveCount(1);
    await expect(transcript.getByText("First mission marker", { exact: true })).toHaveCount(1);
  });
});

test("Mission changes read external edits from the selected workspace and never retain another Mission's diff", async () => {
  test.setTimeout(180_000);
  await withModelDesktop(async (desktop) => {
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

    const showFrontendChanges = async () => {
      await addPane(window, "Changes");
      await window.getByRole("tab", { name: new RegExp(`^${frontend.name}`) }).click();
    };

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

    const changesPane = missionSidebar(window);
    const gitChanges = changesPane.getByRole("region", { name: "Git changes", exact: true });
    const chatPane = window.getByRole("region", { name: "Mission conversation", exact: true });
    const transcript = chatPane.getByRole("region", {
      name: "Conversation transcript",
      exact: true,
    });

    const draft = chatPane.getByLabel("Message", { exact: true });
    const send = chatPane.getByRole("button", { name: "Send message", exact: true });
    const longCode = diff.getByRole("region", {
      name: "Before and after changes to scroll-boundary.txt",
      exact: true,
    });

    await expect(longCode).toContainText(/Last\sworkspace\sreview\sline/);

    const expectComposerReachable = async (covered: boolean) => {
      if (covered) await closeMissionSidebar(window);
      await expectReachableWithoutScrolling(draft);
      await expectReachableWithoutScrolling(send);

      if (covered) await showFrontendChanges();
    };

    for (const viewport of [
      { width: 720, height: 600, zoom: 1, covered: false, name: "short-narrow" },
      { width: 1280, height: 1100, zoom: 2, covered: true, name: "200-percent" },
    ]) {
      await desktop.resize(viewport.width, viewport.height, viewport.zoom);
      await expectNoPaneScrollAbove(gitChanges, changesPane);
      await expectNoPaneScrollAbove(transcript, chatPane);
      await expectComposerReachable(viewport.covered);

      await expect
        .poll(() => gitChanges.evaluate((element) => element.scrollHeight - element.clientHeight))
        .toBeGreaterThan(100);

      expect(
        await longCode.evaluate((element) => element.scrollHeight - element.clientHeight),
      ).toBeLessThan(2);

      await longCode.focus();
      await longCode.press("End");

      await expect
        .poll(() =>
          gitChanges.evaluate(
            (element) => element.scrollHeight - element.scrollTop - element.clientHeight,
          ),
        )
        .toBeLessThan(2);

      await desktop.screenshot(
        test.info().outputPath(`mission-thread-changes-single-scroll-${viewport.name}.png`),
      );

      await expectComposerReachable(viewport.covered);
      await longCode.focus();
      await longCode.press("Home");

      await expect.poll(() => gitChanges.evaluate((element) => element.scrollTop)).toBeLessThan(2);
    }

    await desktop.resize(1200, 800);
    await changes.getByRole("button", { name: "Collapse all", exact: true }).click();
    await unlink(path.join(frontendWorkspace.workspacePath, "scroll-boundary.txt"));
    await changes.getByRole("button", { name: "Refresh changes", exact: true }).click();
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

      await showFrontendChanges();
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

    await showFrontendChanges();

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
    await withModelDesktop(async (desktop) => {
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
        await addPane(window, "Terminal");
        const pane = window.getByRole("region", { name: "Terminal panel", exact: true });

        await expect(pane).toBeVisible();

        const choice = pane.getByRole("combobox", {
          name: "Workspace for Terminal",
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

      await showTerminal();
      const terminal = () => window.getByRole("textbox", { name: "Terminal input", exact: true });
      const terminalPane = () =>
        window.getByRole("region", { name: "Terminal panel", exact: true });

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
              .getByRole("region", { name: "Conversation transcript", exact: true })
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

test("controlled CLI: multiple mentions acquire distinct real worktrees, preserve dirty original checkouts and resume the same thread", async () => {
  await withModelDesktop(async (desktop, fixture) => {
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

          expect(mission.harnessId).toBe("chef");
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
          const probe = fixture.server.script("Continue the same thread", (_request, step) =>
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

          const turns = fixture.server.conversationRequests();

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
          expect(systemText(turns[0]!)).toContain(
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
  await withModelDesktop(async (desktop) => {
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
    await window.getByRole("button", { name: "Start mission", exact: true }).click();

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
  await withModelDesktop(async (desktop) => {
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
    await window.getByRole("button", { name: "Start mission", exact: true }).click();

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
    await window.getByRole("button", { name: "Start mission", exact: true }).click();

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
  await withModelDesktop(async (desktop) => {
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
    await window.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\/[0-9a-f-]+$/);

    const missionId = new URL(window.url()).hash.split("/").at(-1)!;
    const mission = await finished(window, missionId);

    expect(git(mission.workspaces[0]!.workspacePath, "rev-parse", "HEAD")).toBe(remoteHead);
    expect(git(repository, "branch", "--list", "remote-only")).toBe("");
  });
});

test("controlled CLI: branch pickers answer from local refs while origin is still fetching", async () => {
  test.skip(process.platform === "win32", "Uses an isolated POSIX controlled CLI");
  await withModelDesktop(async (desktop) => {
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
  await withModelDesktop(async (desktop) => {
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
    await window.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\/[0-9a-f-]+$/);

    const missionId = new URL(window.url()).hash.split("/").at(-1)!;
    const mission = await finished(window, missionId);

    expect(git(mission.workspaces[0]!.workspacePath, "rev-parse", "HEAD")).toBe(mainHead);
    expect(git(repository, "branch", "--show-current")).toBe("release");
  });
});

test("controlled CLI: a Project's base branch is where new worktrees start", async () => {
  test.skip(process.platform === "win32", "Uses an isolated POSIX controlled CLI");
  await withModelDesktop(async (desktop) => {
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
    await window.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\/[0-9a-f-]+$/);

    const missionId = new URL(window.url()).hash.split("/").at(-1)!;
    const mission = await finished(window, missionId);

    expect(git(mission.workspaces[0]!.workspacePath, "rev-parse", "HEAD")).toBe(devHead);
    expect(git(repository, "branch", "--show-current")).toBe("main");
  });
});

test("controlled CLI: without a Project base branch, new worktrees start from origin's default branch", async () => {
  test.skip(process.platform === "win32", "Uses an isolated POSIX controlled CLI");
  await withModelDesktop(async (desktop) => {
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
    await window.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\/[0-9a-f-]+$/);

    const missionId = new URL(window.url()).hash.split("/").at(-1)!;
    const mission = await finished(window, missionId);

    expect(git(mission.workspaces[0]!.workspacePath, "rev-parse", "HEAD")).toBe(trunkHead);
    expect(git(repository, "branch", "--show-current")).toBe("feature");
  });
});

test("controlled CLI: a Mission groups its worktrees in one folder named after each Repository", async () => {
  test.skip(process.platform === "win32", "Uses an isolated POSIX controlled CLI");
  await withModelDesktop(async (desktop) => {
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
  await withModelDesktop(async (desktop, fixture) => {
    const repository = path.join(desktop.directory, "unused");
    await commitFixture(repository);
    const window = await desktop.launch();
    const probed = probeDirectory(fixture.server, "Discuss the product");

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
  await withModelDesktop(async (desktop, fixture) => {
    const failing = "Plan the launch without a title";
    const titleFailure = failBeforeStream("Title service unavailable for this prompt.");
    fixture.server.generate("title", (turn) =>
      turn.messages.some((message) => messageText(message).includes(failing))
        ? titleFailure.turn
        : { ...fixtureGenerations.title(turn), chunks: [{ hold: "title" }] },
    );

    fixture.server.script("Plan the launch", () => ({
      chunks: ["Fixture streamed ", { hold: "reply" }, "reply."],
    }));

    const window = await desktop.launch();

    const selected = await project(window, []);
    const missionId = await start(window, selected, "Plan the launch", []);

    await fixture.server.waiting("title");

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

    fixture.server.release("title");

    await expect
      .poll(
        async () => (await snapshot(window)).missions.find((item) => item.id === missionId)?.name,
      )
      .toBe("Fixture conversation");

    expect(
      (await events(window, missionId)).filter((event) => event.type === "run-status").at(-1)
        ?.status,
    ).toBe("running");

    fixture.server.release("reply");

    expect((await finished(window, missionId)).name).toBe("Fixture conversation");

    const failedTitle = await start(window, selected, failing, []);

    expect((await finished(window, failedTitle)).name).toBe("New mission");
    await expect
      .poll(() =>
        fixture.server.requests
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
  await withModelDesktop(async (desktop, fixture) => {
    const repository = path.join(desktop.directory, "engine");
    await commitFixture(repository);
    const probed = probeDirectory(fixture.server, (turn) => turn.kind === "conversation");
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

    const turns = fixture.server.conversationRequests().filter((turn) => stepOf(turn) === 0);

    expect(turns).toHaveLength(2);
    expect(turns.map(isResumed)).toEqual([false, true]);
    expect(probed()).toEqual([
      [workspace!.workspacePath, workspace!.workspacePath],
      [workspace!.workspacePath, workspace!.workspacePath],
    ]);
  });
});

test("controlled CLI: a failed second worktree rolls back every newly owned Git resource", async () => {
  await withModelDesktop(async (desktop) => {
    const first = path.join(desktop.directory, "first");
    const second = path.join(desktop.directory, "second");
    await commitFixture(first);
    await commitFixture(second);
    await writeFile(path.join(first, "README.txt"), "Dirty original\n");
    const prepared = path.join(desktop.directory, "first-prepared");
    await writeFile(
      path.join(first, ".git", "hooks", "post-checkout"),
      `#!/bin/sh\ngit symbolic-ref HEAD > ${JSON.stringify(prepared)}\n`,
      { mode: 0o755 },
    );

    await writeFile(path.join(second, ".git", "hooks", "post-checkout"), "#!/bin/sh\nexit 1\n", {
      mode: 0o755,
    });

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
    expect(await readFile(prepared, "utf8")).toBe("refs/heads/fix/fixture-change\n");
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
    ).toContain("Couldn't create the worktree.");
  });
});

test("controlled CLI: checkout threads preserve dirty/unborn/detached checkouts and distinct thread identities", async () => {
  await withModelDesktop(async (desktop) => {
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

    expect((await request(window, { type: "refresh-mission", missionId: id })).type).toBe("ack");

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
  await withModelDesktop(async (desktop, fixture) => {
    fixture.server.script("fixture:approval", approvalScript("printf controlled-fixture"));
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
    ).toMatchObject({ type: "thread-ack", delivery: "steered" });

    expect(
      (await snapshot(window)).heldMessages.some((held) => held.missionId === id),
      "the agent waiting on an approval takes the message as steering",
    ).toBe(false);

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
      .toBe(1);

    const steeredRun = (await events(window, id)).filter(
      (event) => event.type === "run-status" && event.status === "completed",
    )[0]?.runId;

    expect(
      (await events(window, id)).filter(
        (event) =>
          event.runId === steeredRun && event.type === "message-start" && event.role === "user",
      ).length,
      "the steered message joined the running turn instead of starting another",
    ).toBe(2);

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

test("controlled CLI: sub-agents of a mission that asks wait for approval of every command, a denied command never runs, and too many sub-agents never start", async () => {
  test.skip(process.platform === "win32", "Uses POSIX controlled child processes");
  await withModelDesktop(async (desktop, fixture) => {
    const repository = path.join(desktop.directory, "engine");
    await commitFixture(repository);
    const window = await desktop.launch();
    const selected = await project(window, [repository]);
    const children = [
      { task: "First child is allowed", file: path.join(desktop.directory, "allowed.txt") },
      { task: "Second child is denied", file: path.join(desktop.directory, "denied.txt") },
    ];

    const crowd = Array.from({ length: 5 }, (_, index) => `Crowd member ${index}`);
    const command = (file: string) => `printf ran > ${JSON.stringify(file)}`;
    const written = (file: string) => readFile(file, "utf8").catch(() => null);

    const parent = fixture.server.script("Start the sub-agents", (turn, step) =>
      [
        {
          toolCall: {
            name: "run_subagents",
            arguments: { tasks: crowd.map((task) => ({ task })) },
          },
        },
        {
          toolCall: {
            name: "run_subagents",
            arguments: { tasks: children.map(({ task }) => ({ task })) },
          },
        },
        { text: `Sub-agents: ${lastToolResult(turn)}` },
      ].at(step),
    );

    const scripts = children.map(({ task, file }) =>
      fixture.server.script(subagentPrompt(task), approvalScript(command(file))),
    );

    const missionId = await start(window, selected, "Start the sub-agents", [
      selected.repositories[0]!.id,
    ]);

    await expect
      .poll(async () => (await pendingApprovals(window, missionId)).length, { timeout: 20000 })
      .toBe(2);

    const asked = await pendingApprovals(window, missionId);

    expect(asked.map((approval) => approval.toolName)).toEqual(["Bash", "Bash"]);
    expect(await Promise.all(children.map(({ file }) => written(file)))).toEqual([null, null]);

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, missionId);

    const approvalRegion = window.getByRole("region", { name: "Agent approval" });
    const decide = async (file: string, decision: "Allow once" | "Deny") => {
      const region = approvalRegion.filter({ hasText: file });

      await expect(region.locator("pre")).toHaveText(command(file));

      await region.getByRole("button", { name: decision, exact: true }).click();

      await expect(region).toHaveCount(0);
    };

    await expect((await openSubagents(window)).filter({ hasText: "Waiting" })).toHaveCount(2);

    await decide(children[0]!.file, "Allow once");
    await decide(children[1]!.file, "Deny");

    const mission = await finished(window, missionId);

    expect(await Promise.all(children.map(({ file }) => written(file)))).toEqual(["ran", null]);

    const transcript = await events(window, missionId);
    const parentRunId = transcript.find(
      (event) => event.type === "run-status" && event.status === "preparing",
    )!.runId;

    const started = transcript.flatMap((event) => (event.type === "run-started" ? [event] : []));

    expect(
      started.map(({ parentRunId, mission, kind }) => ({ parentRunId, mission, kind })),
    ).toEqual(children.map(({ task }) => ({ parentRunId, mission: task, kind: "subagent" })));

    for (const [index, child] of started.entries()) {
      const requested = asked.find((approval) => approval.runId === child.runId)!;

      expect(JSON.parse(requested.input).command).toBe(command(children[index]!.file));

      expect(
        transcript.flatMap((event) =>
          event.type === "approval-resolved" && event.runId === child.runId ? [event.decision] : [],
        ),
      ).toEqual([index === 0 ? "allow" : "deny"]);

      expect(
        transcript.flatMap((event) =>
          event.type === "run-status" && event.runId === child.runId ? [event.status] : [],
        ),
      ).toEqual(["running", "awaiting-approval", "running", "completed"]);
    }

    expect(lastToolResult(parent.requests.find((turn) => stepOf(turn) === 1)!)).toContain(
      "a list of 1 to 4 items",
    );

    const answers = lastToolResult(parent.requests.find((turn) => stepOf(turn) === 2)!);

    expect(answers).toContain("Fixture approval allowed.");
    expect(answers).toContain("Fixture approval denied.");
    expect(fixture.server.requests.filter((turn) => firstUserText(turn).includes("Crowd"))).toEqual(
      [],
    );

    for (const { requests } of scripts) {
      const [first] = requests;

      expect(requests).toHaveLength(2);
      expect(isResumed(first!)).toBe(false);
      expect(firstUserText(first!)).toContain(
        `"workingDirectory":{"path":${JSON.stringify(mission.workspaces[0]!.workspacePath)}`,
      );
    }

    await window.reload();
    const rows = await openSubagents(window);

    await expect(rows).toHaveCount(2);

    for (const [index, row] of (await rows.all()).entries()) {
      await expect(row).toContainText("Completed");
      await expect(row).toContainText(children[index]!.task);
    }

    expect(await events(window, missionId)).toEqual(transcript);
  });
});

test("controlled CLI: stopping a parent stops its sub-agents and every process they own, with final statuses visible in the tree", async () => {
  test.skip(process.platform === "win32", "Uses POSIX controlled child processes");
  await withModelDesktop(async (desktop, fixture) => {
    const repository = path.join(desktop.directory, "engine");
    await commitFixture(repository);
    const window = await desktop.launch();

    const selected = await project(window, [repository]);
    const tasks = ["First stuck child", "Second stuck child"];
    const pidFiles = tasks.map((_, index) =>
      path.join(desktop.directory, `stuck-child-${index}.pid`),
    );

    subagentsScript(fixture.server, "Start two stuck children", tasks);

    for (const [index, task] of tasks.entries())
      fixture.server.script(subagentPrompt(task), (_turn, step) =>
        step === 0 ? stuckShell(pidFiles[index]!, "Child working until stopped.") : undefined,
      );

    const missionId = await start(window, selected, "Start two stuck children", [
      selected.repositories[0]!.id,
    ]);

    await approveAll(window, missionId, 2);

    const tree = ownedTree((await Promise.all(pidFiles.map(shellPids))).flat());

    expect(tree.size).toBeGreaterThanOrEqual(4);

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, missionId);

    const rows = await openSubagents(window);

    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: "In progress" })).toHaveCount(2);

    for (const row of await rows.all()) await expectSubagentShows(row, "Using Bash");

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

    await expect(rows.filter({ hasText: "Stopped" })).toHaveCount(2);

    await expect(window.getByRole("status").filter({ hasText: /^Agent stopped$/ })).toBeVisible();

    for (const row of await rows.all()) await expectSubagentShows(row, "Used Bash");

    await window.reload();
    await openSubagents(window);

    await expect(rows.filter({ hasText: "Stopped" })).toHaveCount(2);

    for (const row of await rows.all()) await expectSubagentShows(row, "Used Bash");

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
  await withModelDesktop(async (desktop, fixture) => {
    const repository = path.join(desktop.directory, "engine");
    await commitFixture(repository);
    const window = await desktop.launch();

    const selected = await project(window, [repository]);
    const tasks = ["Stuck sibling", "Crashing child"] as const;
    const pidFile = path.join(desktop.directory, "stuck-sibling.pid");
    const crash = failAfterPartial(
      ["Child working until the stop.", { hold: "crash" }],
      "Controlled child crash during the stop.",
    );

    subagentsScript(fixture.server, "Start a sibling and a crashing child", tasks);
    fixture.server.script(subagentPrompt(tasks[0]), (_turn, step) =>
      step === 0 ? stuckShell(pidFile, "Child working until stopped.") : undefined,
    );

    const crashing = fixture.server.script(subagentPrompt(tasks[1]), (_turn, step) =>
      step === 0 ? crash.turn : undefined,
    );

    subagentsScript(fixture.server, "Start a fresh child", ["A fresh child"]);
    fixture.server.script(subagentPrompt("A fresh child"), approvalScript("printf fresh"));

    const missionId = await start(window, selected, "Start a sibling and a crashing child", [
      selected.repositories[0]!.id,
    ]);

    await approveAll(window, missionId, 1);

    const tree = ownedTree(await shellPids(pidFile));

    expect(tree.size).toBeGreaterThanOrEqual(2);

    await fixture.server.waiting("crash");
    fixture.server.release("crash");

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

    const rows = await openSubagents(window);

    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: "In progress" })).toHaveCount(0);

    await expect(window.getByRole("region", { name: "Agent approval" })).toHaveCount(0);
    await expect(window.getByRole("status").filter({ hasText: /^Agent stopped$/ })).toBeVisible();

    await request(window, {
      type: "send-message",
      missionId,
      prompt: "Start a fresh child",
      context: { mentions: [], attachmentIds: [] },
      model: null,
      effort: null,
      approvalMode: "ask",
    });

    expect((await decideApproval(window, missionId, "allow")).input).toContain("printf fresh");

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

function stuckShell(pidFile: string, text: string): ModelTurn {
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
  await withModelDesktop(async (desktop, fixture) => {
    const repository = path.join(desktop.directory, "engine");
    await commitFixture(repository);
    const task = "Gated child";
    subagentsScript(fixture.server, "Start the gated child", [task]);
    const gated = fixture.server.script(subagentPrompt(task), (_turn, step) =>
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
    const missionId = await start(window, selected, "Start the gated child", [
      selected.repositories[0]!.id,
    ]);

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, missionId);

    let row = await openSubagents(window);

    await expect(row.filter({ hasText: "In progress" })).toBeVisible();

    await expectSubagentShows(row, "before-close");

    await fixture.server.waiting("closed");
    const [childTurn] = gated.requests;

    await desktop.close();
    fixture.server.release("closed");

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

    row = await openSubagents(window);

    await expect(row.filter({ hasText: "In progress" })).toBeVisible();

    await expectSubagentShows(row, "before-close while-closed");

    expect(childTurn!.aborted).toBe(false);

    fixture.server.release("reopened");

    await expect(row.filter({ hasText: "Completed" })).toBeVisible();

    await finished(window, missionId);

    const expected = "before-close while-closed after-reopen gated-done";

    await expectSubagentShows(row, expected);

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
    row = await openSubagents(window);
    await expectSubagentShows(row, expected);

    expect(await events(window, missionId)).toEqual(transcript);
  });
});

for (const stop of ["SIGTERM", "SIGKILL"] as const) {
  test(`controlled CLI: after a daemon ${stop}, a reopened Run tree shows its stopped Runs as interrupted, never as running`, async () => {
    test.skip(process.platform === "win32", "Uses POSIX controlled child processes");
    await withModelDesktop(async (desktop, fixture) => {
      const repository = path.join(desktop.directory, "engine");
      await commitFixture(repository);
      const task = "Stuck child";
      const pidFile = path.join(desktop.directory, "stuck-child.pid");
      subagentsScript(fixture.server, "Start the stuck child", [task]);
      fixture.server.script(subagentPrompt(task), (_turn, step) =>
        step === 0 ? stuckShell(pidFile, "Child working until stopped.") : undefined,
      );

      let window = await desktop.launch();
      const selected = await project(window, [repository]);
      const missionId = await start(window, selected, "Start the stuck child", [
        selected.repositories[0]!.id,
      ]);

      await approveAll(window, missionId, 1);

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

            const rows = await openSubagents(window);

            await expect(rows.filter({ hasText: "Stopped" })).toBeVisible();

            await expect(rows.filter({ hasText: "In progress" })).toHaveCount(0);

            await expect(
              window.getByRole("status").filter({ hasText: /^Agent interrupted$/ }),
            ).toBeVisible();

            const issue = window
              .getByRole("region", { name: "Mission conversation", exact: true })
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
  await withModelDesktop(async (desktop, fixture) => {
    const pidFile = path.join(desktop.directory, "waiting-shell.pid");
    const eventsFile = path.join(desktop.directory, "many-events.txt");
    await writeFile(eventsFile, "Many events fixture\n");
    const waiting = fixture.server.script("Wait for cancellation", (_turn, step) =>
      step === 0 ? stuckShell(pidFile, "Fixture waiting for cancellation.") : undefined,
    );

    const manyEvents: ModelTurn[] = [
      ...Array.from({ length: 150 }, (_, index) => ({
        text: `chunk-${index} `,
        toolCall: { name: "read", arguments: { path: eventsFile } },
      })),
      { text: "Fixture long event stream" },
    ];

    fixture.server.script("Stream many events", (_turn, step) => manyEvents[step]);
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

    expect(first.events).toHaveLength(512);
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
      const machine = db.prepare('SELECT id FROM machine').get();
      const projects = db.prepare('SELECT id, name FROM projects').all();
      const repositories = db.prepare('SELECT id, project_id, name, repository_path, git_directory, remote_url, provider, owner, avatar_url FROM repositories').all();
      db.exec('PRAGMA foreign_keys=OFF; BEGIN;');
      for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()) db.exec('DROP TABLE IF EXISTS "' + name + '"');
      db.exec('PRAGMA user_version=0;');
      db.exec('CREATE TABLE machine (singleton INTEGER PRIMARY KEY CHECK (singleton = 1), id TEXT NOT NULL);');
      db.exec('CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT NOT NULL);');
      db.exec('CREATE TABLE repositories (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), name TEXT NOT NULL, repository_path TEXT NOT NULL, git_directory TEXT NOT NULL, remote_url TEXT, provider TEXT, owner TEXT, avatar_url TEXT, UNIQUE(project_id,git_directory));');
      db.exec('CREATE UNIQUE INDEX repositories_project_identity ON repositories(project_id,id);');
      db.exec('CREATE TABLE navigation (singleton INTEGER PRIMARY KEY CHECK (singleton = 1), project_id TEXT REFERENCES projects(id));');
      db.prepare('INSERT INTO machine VALUES (1,?)').run(machine.id);
      for (const row of projects) db.prepare('INSERT INTO projects VALUES (?,?)').run(...Object.values(row));
      for (const row of repositories) db.prepare('INSERT INTO repositories VALUES (?,?,?,?,?,?,?,?,?)').run(...Object.values(row));
      db.prepare('INSERT INTO navigation VALUES (1,?)').run(projectId);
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

    await openMissionTool(window, "Terminal");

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
    await openMissionTool(window, "Terminal");

    await expect(window.locator(".xterm-accessibility-tree")).toContainText(
      "Saved historical terminal output",
    );

    expect(git(repository, "branch", "--show-current")).toBe("main");
  });
});

test("New Mission onboarding and restored empty Mission offer real recovery destinations", async () => {
  test.skip(process.platform === "win32", "Uses the isolated POSIX controlled native CLI");
  await withModelDesktop(async (desktop) => {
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

    await expect(window.getByRole("combobox", { name: "Project", exact: true })).toHaveText(
      "without a project",
    );

    await expect(window.getByLabel("Prompt", { exact: true })).toBeVisible();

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
      name: "Mission conversation",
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

    await window.keyboard.press("Tab");

    await expect(thread.getByRole("button", { name: "Dictate", exact: true })).toBeFocused();

    await window.keyboard.press("Tab");

    await expect(
      thread.getByRole("button", { name: "Start voice conversation", exact: true }),
    ).toBeFocused();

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

    await expect(thread.getByRole("article", { name: "Agent message", exact: true })).toBeVisible();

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
      await openFooterLink(window, "Settings");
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
        name: "Start mission",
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
  await withModelDesktop(async (desktop) => {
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
    const workspacesTrigger = missionTitle(window);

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

          await workspacesTrigger.click();

          await expect(refresh).toBeEnabled();

          await refresh.focus();
          await refresh.press("Enter");

          await expect(workspace.getByRole("alert")).toHaveCount(0);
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

test("sidebar Missions show last activity and unread state, rename from the context menu, and archive to Settings until restored", async () => {
  await withModelDesktop(async (desktop) => {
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
    ).toHaveAccessibleDescription(`${opened.name} · Completed · No pull request`);

    const row = sidebar.getByRole("link", { name: other.name, exact: true });

    await expect(row).toHaveAccessibleDescription(
      `${other.name} · Completed · No pull request · Finished since you last looked`,
    );

    await row.hover();
    await window
      .getByRole("button", { name: `More actions for ${other.name}`, exact: true })
      .click();

    await window.getByRole("menuitem", { name: "Mark as read", exact: true }).click();

    await expect.poll(async () => (await mission(otherId)).lastReadAt).toBe(other.lastActivityAt);
    await expect(row).toHaveAccessibleDescription(`${other.name} · Completed · No pull request`);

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
  await withModelDesktop(async (desktop) => {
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

    if (!mac) {
      await expect(confirm(second.name)).toBeVisible();

      await confirm(second.name).getByRole("button", { name: "Cancel", exact: true }).click();

      await expect(confirm(second.name)).toBeHidden();
      expect(await archivedAt(secondId)).toBeNull();

      await secondRow.hover();
    }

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
  await withModelDesktop(async (desktop) => {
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
  await withModelDesktop(async (desktop) => {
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

test("the sidebar's Archived section starts collapsed, scrolls, opens missions read-only, and unarchives or deletes them", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(async (desktop) => {
    const window = await desktop.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    const repository = path.join(desktop.dataDirectory, "archived-repository");
    await commitFixture(repository);
    const product = await project(window, [repository]);
    const names = Array.from({ length: 12 }, (_, index) => `Archived ${index + 1}`);
    const ids: string[] = [];

    for (const name of names) {
      const missionId = await start(
        window,
        product,
        `Plan ${name}`,
        name === "Archived 12" ? [product.repositories[0]!.id] : [],
      );

      await finished(window, missionId);
      await request(window, { type: "rename-mission", missionId, name });
      ids.push(missionId);
    }

    const opened = (await snapshot(window)).missions.find((item) => item.id === ids[11])!;
    await writeFile(path.join(opened.workspaces[0]!.workspacePath, "NOTES.txt"), "Kept\n");

    for (const missionId of ids)
      await request(window, { type: "set-mission-archived", missionId, archived: true });

    const main = window.getByRole("navigation", { name: "Main", exact: true });
    const section = window.getByRole("navigation", { name: "Archived missions", exact: true });
    const toggle = section.getByRole("button", { name: "Archived", exact: true });
    const sidebar = window.locator('[data-slot="sidebar-container"]');
    const row = (name: string) => section.getByRole("link", { name, exact: true });

    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(section.getByRole("link")).toHaveCount(0);

    const bottomGap = async () => {
      const footer = (await sidebar.locator('[data-slot="sidebar-footer"]').boundingBox())!;
      const inner = (await section.boundingBox())!;

      return Math.abs(footer.y - (inner.y + inner.height));
    };

    expect(await bottomGap()).toBeLessThanOrEqual(1);

    await toggle.click();

    await expect(section.getByRole("link")).toHaveCount(12);
    await expect(section.getByRole("link").first()).toHaveAccessibleName("Archived 12");

    await window.setViewportSize({ width: 1100, height: 560 });

    await expect(row("Archived 1")).not.toBeInViewport();
    expect(await bottomGap()).toBeLessThanOrEqual(1);

    await desktop.screenshot(test.info().outputPath("archived-expanded.png"));

    await row("Archived 6").hover();
    await window.mouse.wheel(0, 2000);

    await expect(row("Archived 1")).toBeInViewport();
    await expect(row("Archived 12")).not.toBeInViewport();

    await window.mouse.wheel(0, -2000);
    await window.setViewportSize({ width: 1280, height: 800 });
    await row("Archived 12").click();

    await expect(window.getByText("This mission is archived", { exact: true })).toBeVisible();
    await expect(window.getByRole("article", { name: "You message", exact: true })).toBeVisible();
    await expect(window.getByRole("combobox", { name: "Message", exact: true })).toHaveCount(0);

    expect(
      await request(window, {
        type: "rewind-thread",
        missionId: opened.id,
        messageId: randomUUID(),
      }),
    ).toMatchObject({
      type: "error",
      message: "This mission is archived, so it's read-only. Unarchive it to continue.",
    });

    await openMissionTool(window, "Changes");
    const changes = missionSidebar(window);

    await expect(changes.getByRole("button", { name: "Terminal", exact: true })).toHaveCount(0);
    await expect(changes.getByText("NOTES.txt")).toBeVisible();
    await expect(changes.getByRole("button", { name: /Stage|Discard|Commit|Push/ })).toHaveCount(0);

    await desktop.screenshot(test.info().outputPath("archived-mission.png"));

    await row("Archived 11").click();

    await expect(window.getByRole("heading", { name: "Archived 11", exact: true })).toBeVisible();
    await expect(window.getByRole("tab", { name: "Archived 12", exact: true })).toBeVisible();

    await row("Archived 10").hover();
    await section.getByRole("button", { name: "Delete Archived 10", exact: true }).click();
    await window
      .getByRole("alertdialog", { name: "Delete “Archived 10” permanently?" })
      .getByRole("button", { name: "Delete permanently", exact: true })
      .click();

    await expect(row("Archived 10")).toHaveCount(0);
    await expect
      .poll(async () => (await snapshot(window)).missions.some((item) => item.id === ids[9]))
      .toBe(false);

    await row("Archived 11").hover();
    await section.getByRole("button", { name: "Unarchive Archived 11", exact: true }).click();

    await expect(row("Archived 11")).toHaveCount(0);
    await expect(main.getByRole("link", { name: "Archived 11", exact: true })).toBeVisible();
    await expect(window.getByRole("combobox", { name: "Message", exact: true })).toBeVisible();
    expect(
      (await snapshot(window)).missions.find((item) => item.id === ids[10])!.archivedAt,
    ).toBeNull();

    const chevrons = await sidebar
      .locator("button[aria-expanded]:not([aria-haspopup])")
      .evaluateAll((triggers) =>
        triggers.map((trigger) => ({
          label: trigger.textContent,
          right: Math.round(
            Array.from(trigger.querySelectorAll("svg")).at(-1)!.getBoundingClientRect().right,
          ),
        })),
      );

    expect(chevrons.map(({ label }) => label?.replace(/\d+$/, ""))).toEqual([
      "Agents",
      "Product",
      "Archived",
    ]);

    expect(new Set(chevrons.map(({ right }) => right)).size).toBe(1);

    await main.getByRole("button", { name: "Product", exact: true }).hover();
    await desktop.screenshot(test.info().outputPath("chevrons.png"));

    await row("Archived 12").click();
    await section.getByRole("button", { name: "Prune all archived missions", exact: true }).click();
    const prune = window.getByRole("alertdialog", { name: "Prune all archived missions?" });

    await expect(prune).toContainText("Permanently deletes 10 missions");

    await desktop.screenshot(test.info().outputPath("prune-all.png"));
    await prune.getByRole("button", { name: "Prune all", exact: true }).click();

    await expect(section.getByText("No archived missions", { exact: true })).toBeVisible();
    await expect(window.getByText("10 archived missions pruned", { exact: true })).toBeVisible();
    await expect(window).not.toHaveURL(new RegExp(ids[11]!));
    expect((await snapshot(window)).missions.map((item) => item.id)).toEqual([ids[10]]);
  });
});

test("right-clicking an archived mission in the sidebar or Settings opens a menu that restores or deletes it", async () => {
  await withModelDesktop(async (desktop) => {
    const window = await desktop.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    const empty = await project(window, []);
    const ids: string[] = [];

    for (const name of ["Starter", "Main", "Dessert", "Coffee"]) {
      const missionId = await start(window, empty, `Plan the ${name}`, []);

      await finished(window, missionId);
      await request(window, { type: "rename-mission", missionId, name });
      await request(window, { type: "set-mission-archived", missionId, archived: true });
      ids.push(missionId);
    }

    const mission = async (index: number) =>
      (await snapshot(window)).missions.find((item) => item.id === ids[index]);

    const menuItem = (name: string) => window.getByRole("menuitem", { name, exact: true });
    const confirmDelete = (name: string) =>
      window
        .getByRole("alertdialog", { name: `Delete “${name}” permanently?` })
        .getByRole("button", { name: "Delete permanently", exact: true })
        .click();

    const section = window.getByRole("navigation", { name: "Archived missions", exact: true });
    const link = (name: string) => section.getByRole("link", { name, exact: true });

    await section.getByRole("button", { name: "Archived", exact: true }).click();
    await link("Starter").click({ button: "right" });

    await expect(menuItem("Delete permanently")).toBeVisible();

    await desktop.screenshot(test.info().outputPath("archived-sidebar-menu.png"));
    await menuItem("Unarchive").click();

    await expect(link("Starter")).toHaveCount(0);
    expect((await mission(0))!.archivedAt).toBeNull();

    await link("Main").click({ button: "right" });
    await menuItem("Delete permanently").click();
    await confirmDelete("Main");

    await expect(link("Main")).toHaveCount(0);
    await expect.poll(() => mission(1)).toBeUndefined();

    await window.evaluate(() => {
      location.hash = "/settings/archive";
    });

    const archived = window.getByRole("list", { name: "Archived missions", exact: true });
    const row = (name: string) => archived.getByRole("listitem").filter({ hasText: name });

    await row("Dessert").click({ button: "right" });

    await expect(menuItem("Delete permanently")).toBeVisible();

    await desktop.screenshot(test.info().outputPath("archived-settings-menu.png"));
    await menuItem("Restore").click();

    await expect(row("Dessert")).toHaveCount(0);
    expect((await mission(2))!.archivedAt).toBeNull();

    await row("Coffee").click({ button: "right" });
    await menuItem("Delete permanently").click();
    await confirmDelete("Coffee");

    await expect(window.getByText("No archived missions", { exact: true })).toBeVisible();
    await expect.poll(() => mission(3)).toBeUndefined();
  });
});

test("controlled CLI: Archived missions deletes the selected missions with their worktrees and keeps running ones", async () => {
  await withModelDesktop(async (desktop) => {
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
      "Deletes 2 missions and their conversations, plus uncommitted changes in 2 worktrees. Branches and your repository checkouts stay on disk. This can’t be undone. 1 running mission will be kept.",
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
  await withModelDesktop(async (desktop, fixture) => {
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
      fixture.server.requests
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
    await expect(message).toBeFocused();
    expect(commitPrompts().at(-1)).toContain("--- new file notes.txt\nNotes");

    await message.fill("Add notes");
    await changes.getByRole("button", { name: "More commit actions", exact: true }).click();
    await window.getByRole("menuitem", { name: "Commit all and push", exact: true }).click();

    await expect(changes.getByText("No changes in this workspace.", { exact: true })).toBeVisible();
    await expect(changes.getByText("origin", { exact: true })).toBeVisible();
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
  await withModelDesktop(async (desktop) => {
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
  await withModelDesktop(async (desktop) => {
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

async function installDeleteMissionGate(desktop: {
  application(): import("playwright").ElectronApplication;
}) {
  await desktop.application().evaluate(({ BrowserWindow, ipcMain }) => {
    const registry = Object.getOwnPropertyDescriptor(ipcMain, "_invokeHandlers")?.value;

    if (!(registry instanceof Map))
      throw new Error("Electron no longer exposes its invoke handlers");

    const original = registry.get("chef:command");
    const held = new Map<string, () => void>();
    const arrived = new Set<string>();
    const failures = new Map<string, string>();

    Object.assign(globalThis, { __chefDeleteGate: { held, arrived, failures } });

    for (const window of BrowserWindow.getAllWindows())
      window.webContents.ipc.handle("chef:command", async (event, command) => {
        if (command.type === "delete-mission") {
          const missionId = String(command.missionId);
          arrived.add(missionId);
          const failure = failures.get(missionId);

          if (held.has(missionId))
            await new Promise<void>((resolve) => {
              held.set(missionId, resolve);
            });

          if (failure !== undefined)
            return { id: "e2e-delete-error", type: "error", message: failure };
        }

        return original(event, command);
      });
  });

  return {
    hold: async (missionId: string) => {
      await desktop.application().evaluate((_electron, id) => {
        const gate = Object.getOwnPropertyDescriptor(globalThis, "__chefDeleteGate")?.value;

        gate.held.set(id, () => {});
      }, missionId);
    },
    release: async (missionId: string) => {
      await desktop.application().evaluate((_electron, id) => {
        const gate = Object.getOwnPropertyDescriptor(globalThis, "__chefDeleteGate")?.value;
        const resolve = gate.held.get(id);

        gate.held.delete(id);
        resolve?.();
      }, missionId);
    },
    fail: async (missionId: string, message: string) => {
      await desktop.application().evaluate(
        (_electron, payload) => {
          const gate = Object.getOwnPropertyDescriptor(globalThis, "__chefDeleteGate")?.value;

          gate.failures.set(payload.missionId, payload.message);
        },
        { missionId, message },
      );
    },
    arrived: (missionId: string) =>
      desktop.application().evaluate((_electron, id) => {
        const gate = Object.getOwnPropertyDescriptor(globalThis, "__chefDeleteGate")?.value;

        return Boolean(gate.arrived.has(id));
      }, missionId),
  };
}

async function deleteSidebarMission(window: Page, name: string) {
  const sidebar = window.getByRole("navigation").first();
  const row = sidebar.getByRole("link", { name, exact: true });

  await row.click({ button: "right" });
  await window.getByRole("menuitem", { name: "Delete", exact: true }).click();
  const confirm = window.getByRole("alertdialog", {
    name: `Delete “${name}” permanently?`,
  });

  await confirm.getByRole("button", { name: "Delete permanently", exact: true }).click();

  await expect(confirm).toBeHidden();
}

test("deleting a sidebar Mission hides it before the delete-mission reply arrives", async () => {
  await withModelDesktop(async (desktop) => {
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

    const gate = await installDeleteMissionGate(desktop);
    await gate.hold(doomedId);

    const sidebar = window.getByRole("navigation").first();
    const doomedRow = sidebar.getByRole("link", { name: "Dessert service", exact: true });

    await deleteSidebarMission(window, "Dessert service");

    await expect.poll(() => gate.arrived(doomedId)).toBe(true);

    await expect(doomedRow).toBeHidden();
    await expect(window).not.toHaveURL(new RegExp(`#/missions/${doomedId}$`));
    await expect(window.getByText("“Dessert service” deleted", { exact: true })).toBeHidden();
    expect((await snapshot(window)).missions.some((mission) => mission.id === doomedId)).toBe(true);

    await gate.release(doomedId);

    await expect(window.getByText("“Dessert service” deleted", { exact: true })).toBeVisible();
    await expect(doomedRow).toBeHidden();
    await expect(sidebar.getByRole("link", { name: "Menu planning", exact: true })).toBeVisible();
    await expect
      .poll(async () =>
        (await snapshot(window)).missions.some((mission) => mission.id === doomedId),
      )
      .toBe(false);
  });
});

test("deleting three Missions in quick succession hides all three right away and keeps them hidden", async () => {
  await withModelDesktop(async (desktop) => {
    const window = await desktop.launch();

    const empty = await project(window, []);
    const keptId = await start(window, empty, "Keep this mission", []);
    const firstId = await start(window, empty, "First mission", []);
    const secondId = await start(window, empty, "Second mission", []);
    const thirdId = await start(window, empty, "Third mission", []);

    await Promise.all([keptId, firstId, secondId, thirdId].map((id) => finished(window, id)));
    await request(window, { type: "rename-mission", missionId: keptId, name: "Kept" });
    await request(window, { type: "rename-mission", missionId: firstId, name: "First" });
    await request(window, { type: "rename-mission", missionId: secondId, name: "Second" });
    await request(window, { type: "rename-mission", missionId: thirdId, name: "Third" });

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, keptId);

    const gate = await installDeleteMissionGate(desktop);
    await gate.hold(firstId);
    await gate.hold(secondId);
    await gate.hold(thirdId);

    const sidebar = window.getByRole("navigation").first();
    const row = (name: string) => sidebar.getByRole("link", { name, exact: true });

    await deleteSidebarMission(window, "First");

    await expect(row("First")).toBeHidden();

    await deleteSidebarMission(window, "Second");

    await expect(row("First")).toBeHidden();
    await expect(row("Second")).toBeHidden();

    await deleteSidebarMission(window, "Third");

    await expect(row("First")).toBeHidden();
    await expect(row("Second")).toBeHidden();
    await expect(row("Third")).toBeHidden();
    await expect(row("Kept")).toBeVisible();

    await expect.poll(() => gate.arrived(firstId)).toBe(true);
    await expect.poll(() => gate.arrived(secondId)).toBe(true);
    await expect.poll(() => gate.arrived(thirdId)).toBe(true);

    await gate.release(firstId);

    await expect(window.getByText("“First” deleted", { exact: true })).toBeVisible();
    await expect(row("First")).toBeHidden();
    await expect(row("Second")).toBeHidden();
    await expect(row("Third")).toBeHidden();

    await gate.release(secondId);

    await expect(window.getByText("“Second” deleted", { exact: true })).toBeVisible();
    await expect(row("First")).toBeHidden();
    await expect(row("Second")).toBeHidden();
    await expect(row("Third")).toBeHidden();

    await gate.release(thirdId);

    await expect(window.getByText("“Third” deleted", { exact: true })).toBeVisible();
    await expect(row("First")).toBeHidden();
    await expect(row("Second")).toBeHidden();
    await expect(row("Third")).toBeHidden();
    await expect(row("Kept")).toBeVisible();

    await expect
      .poll(async () => (await snapshot(window)).missions.map((mission) => mission.id))
      .toEqual([keptId]);
  });
});

test("a failed deletion brings the Mission back and shows the error toast without restoring other pending deletions", async () => {
  await withModelDesktop(async (desktop) => {
    const window = await desktop.launch();

    const empty = await project(window, []);
    const keptId = await start(window, empty, "Keep this mission", []);
    const lockedId = await start(window, empty, "Locked mission", []);
    const deletingId = await start(window, empty, "Deleting mission", []);

    await Promise.all([keptId, lockedId, deletingId].map((id) => finished(window, id)));
    await request(window, { type: "rename-mission", missionId: keptId, name: "Kept" });
    await request(window, { type: "rename-mission", missionId: lockedId, name: "Locked" });
    await request(window, { type: "rename-mission", missionId: deletingId, name: "Deleting" });

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, keptId);

    const errorMessage =
      "Couldn't remove the worktrees. Close programs using them, then try again.";

    const gate = await installDeleteMissionGate(desktop);
    await gate.hold(deletingId);
    await gate.fail(lockedId, errorMessage);

    const sidebar = window.getByRole("navigation").first();
    const row = (name: string) => sidebar.getByRole("link", { name, exact: true });

    await deleteSidebarMission(window, "Deleting");

    await expect(row("Deleting")).toBeHidden();
    await expect.poll(() => gate.arrived(deletingId)).toBe(true);

    await deleteSidebarMission(window, "Locked");

    await expect(window.getByText(errorMessage, { exact: true })).toBeVisible();
    await expect(row("Locked")).toBeVisible();
    await expect(row("Deleting")).toBeHidden();

    await gate.release(deletingId);

    await expect(window.getByText("“Deleting” deleted", { exact: true })).toBeVisible();
    await expect(row("Deleting")).toBeHidden();
    await expect(row("Locked")).toBeVisible();
    await expect(row("Kept")).toBeVisible();

    await expect
      .poll(async () => (await snapshot(window)).missions.map((mission) => mission.id).toSorted())
      .toEqual([keptId, lockedId].toSorted());
  });
});

test("sidebar Mission rows keep hover actions clear of their title and hide a collapsed Project's count", async () => {
  await withModelDesktop(async (desktop) => {
    const window = await desktop.launch();

    const empty = await project(window, []);
    const longId = await start(window, empty, "Plan the menu", []);
    const shortId = await start(window, empty, "Plan the dessert", []);
    const long = "Rework the seasonal tasting menu around local produce and wine pairings";

    await finished(window, longId);
    await finished(window, shortId);
    await request(window, { type: "rename-mission", missionId: longId, name: long });
    await request(window, { type: "rename-mission", missionId: shortId, name: "Dessert" });
    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, shortId);

    const sidebar = window.getByRole("navigation").first();
    const row = sidebar.getByRole("link", { name: long, exact: true });
    const title = row.getByText(long, { exact: true });

    await expect(row).toBeVisible();

    await desktop.screenshot(test.info().outputPath("mission-rows.png"));

    const card = window.locator('[data-slot="hover-card-content"]');

    await row.hover();
    const archive = window.getByRole("button", { name: `Archive ${long}`, exact: true });
    const more = window.getByRole("button", { name: `More actions for ${long}`, exact: true });

    await expect(archive).toBeVisible();
    await expect(more).toBeVisible();
    await expect(card).toBeHidden();

    const titleBox = (await title.boundingBox())!;
    const archiveBox = (await archive.boundingBox())!;

    await desktop.screenshot(test.info().outputPath("mission-row-hover.png"));

    expect(titleBox.x + titleBox.width).toBeLessThanOrEqual(archiveBox.x);

    await expect(card).toBeVisible();
    await expect(card.getByText("Finished since you last looked", { exact: true })).toBeVisible();
    await expect(card.getByText(long, { exact: true })).toBeVisible();

    await desktop.screenshot(test.info().outputPath("mission-row-hover-card.png"));

    const product = sidebar.getByRole("button", { name: "Product", exact: true });
    const count = product.getByText("2", { exact: true });

    await expect(count).toBeVisible();

    await product.click();

    await expect(row).toBeHidden();
    await expect(count).toBeHidden();

    await desktop.screenshot(test.info().outputPath("project-collapsed.png"));
    await product.click();

    await expect(count).toBeVisible();
  });
});
