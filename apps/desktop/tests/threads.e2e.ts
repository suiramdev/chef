import { execFileSync } from "node:child_process";
import { copyFile, mkdir, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import type { SnapshotAgentAccount } from "@chef/protocol";
import { expect, test, type Locator, type Page } from "@playwright/test";

import {
  expectNoPaneScrollAbove,
  expectReachableWithoutScrolling,
  setApprovalMode,
  openMoreLink,
} from "./desktop-fixture";
import {
  backToActivity,
  closeMissionSidebar,
  missionTitle,
  openMissionTool,
  openSubagents,
  subagentPanel,
  subagentPrompt,
} from "./mission-sidebar";
import {
  choosePi,
  fixtureGenerations,
  withPiDesktop,
  writeFixtureModels,
  type PiFixture,
} from "./pi-fixture";
import {
  failAfterPartial,
  isResumed,
  lastToolResult,
  lastUserText,
  steps,
  systemText,
} from "./pi-model-server";
import { unfoldThinking } from "./thinking";

const textOutsideMentions = (locator: Locator) =>
  locator.evaluate((element) => {
    const copy = element.cloneNode(true);

    if (!(copy instanceof HTMLElement)) return "";
    copy
      .querySelectorAll(
        '[data-slot="composer-mention"], [data-slot="message-mention"], [data-slot="message-attachment"]',
      )
      .forEach((chip) => chip.remove());

    return copy.textContent ?? "";
  });

async function openControlledThread(
  pi: PiFixture,
  prompt: string,
  options: {
    sources?: Array<{ type: "local"; path: string }>;
    approvalMode?: "ask" | "auto";
    beforeStart?: (window: Page, account: SnapshotAgentAccount) => Promise<void>;
  } = {},
) {
  const { window, account } = await pi.launch();

  await options.beforeStart?.(window, account);

  await window.emulateMedia({ reducedMotion: "reduce" });
  const project = await window.evaluate(
    (projectSources) =>
      globalThis.window.chef.request({
        type: "create-project",
        name: "Controlled thread",
        sources: projectSources,
      }),
    options.sources ?? [],
  );

  if (project.type !== "project-created") throw new Error("Expected a real Project");
  await window.getByRole("link", { name: "New mission", exact: true }).click();
  const harness = window.getByRole("button", { name: /^Model: / });

  await expect(harness).toHaveAccessibleName(/^Model: Fixture Lab/);

  await choosePi(window, window, pi.modelName);

  if (options.approvalMode !== "auto") await askBeforeActions(window);

  await window.getByLabel("Prompt", { exact: true }).fill(prompt);
  await window.getByRole("button", { name: "Start mission", exact: true }).click();

  return { window };
}

async function commitRepository(repository: string, files: Record<string, string>) {
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", repository, ...args], {
      env: {
        ...Object.fromEntries(
          Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
        ),
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_SYSTEM: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
      },
    });

  for (const [file, content] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(repository, file)), { recursive: true });
    await writeFile(path.join(repository, file), content);
  }

  git("init", "--initial-branch=main");
  git("add", ".");
  git(
    "-c",
    "user.name=Chef test",
    "-c",
    "user.email=test@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-m",
    "Fixture",
  );
}

function scriptSubagent(pi: PiFixture, prompt: string, task: string) {
  pi.server.script(prompt, (_request, step) =>
    step === 0
      ? { toolCall: { name: "run_subagents", arguments: { tasks: [{ task }] } } }
      : { text: "The sub-agent's work is done." },
  );
}

function scriptApproval(
  pi: PiFixture,
  prompt: string,
  command: string,
  replies: { allowed: string; denied: string },
) {
  pi.server.script(prompt, (request, step) =>
    step === 0
      ? { toolCall: { name: "bash", arguments: { command } } }
      : { text: lastToolResult(request)?.includes("denied") ? replies.denied : replies.allowed },
  );
}

async function askBeforeActions(window: Page) {
  await setApprovalMode(window, "ask");
}

async function clearPrompt(prompt: Locator) {
  await prompt.press("ControlOrMeta+a");
  await prompt.press("Delete");

  await expect(prompt).toHaveText("");
}

async function expectReachable(control: Locator) {
  await control.scrollIntoViewIfNeeded();

  await expect(control).toBeInViewport();
  await expect
    .poll(() =>
      control.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const hit = document.elementFromPoint(
          rect.left + rect.width / 2,
          rect.top + rect.height / 2,
        );

        return (
          rect.left >= 0 &&
          rect.right <= innerWidth &&
          rect.top >= 0 &&
          rect.bottom <= innerHeight &&
          !!hit &&
          element.contains(hit)
        );
      }),
    )
    .toBe(true);
}

test("controlled long Run failure preserves raw details, drafts, history recovery, and readable bubbles", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    const originalError = [
      "OAuth token refresh failed: invalid_grant (HTTP 401).",
      "Request ID: controlled-request-4c58; provider: Claude; endpoint: https://auth.example.invalid/oauth/token",
      "The refresh token has expired or been revoked. Reauthenticate with `claude auth login`.",
      "",
      ...Array.from(
        { length: 18 },
        (_, index) =>
          `    at refreshCredential${index} (/controlled/sdk/auth/token-refresh.ts:${index + 40}:17)`,
      ),
      "Caused by: credential_exchange_rejected; retry-after: none",
      "Diagnostic boundary: " + "credential-refresh-boundary-".repeat(16),
    ].join("\n");

    const failure = failAfterPartial([{ hold: "failure" }], originalError);
    let failed = false;

    pi.server.script("Hi", () => {
      if (failed) return undefined;
      failed = true;

      return failure.turn;
    });

    const { window } = await openControlledThread(pi, "Hi");

    const thread = window.getByRole("region", { name: "Mission conversation", exact: true });
    const draft = window.getByLabel("Message", { exact: true });
    const send = window.getByRole("button", { name: "Send message", exact: true });
    const issue = thread.getByRole("alert");
    const disclosure = thread.getByText("Error details", { exact: true });
    const technical = thread.getByRole("region", {
      name: "Technical error details",
      exact: true,
    });

    const proof = (name: string) =>
      path.join(process.env.CHEF_CHAT_PROOF_DIR ?? test.info().outputDir, name);

    await expect(thread.getByRole("article", { name: "You message", exact: true })).toContainText(
      "Hi",
    );

    await draft.fill("Keep this follow-up draft.");
    pi.server.release("failure");

    await expect(
      issue.getByRole("heading", { name: "Response failed", exact: true }),
    ).toBeVisible();

    await expect(issue).toHaveCount(1);
    await expect(technical).not.toBeVisible();
    await expect(draft).toHaveText("Keep this follow-up draft.");
    await expect(send).toBeEnabled();
    await expect(thread.getByRole("link", { name: "Controlled thread", exact: true })).toHaveCount(
      0,
    );

    await expect(thread.getByText(/ · pi · /i)).toHaveCount(0);

    await desktop.screenshot(proof("failure-collapsed-short-message.png"));

    await disclosure.focus();
    await disclosure.press("Enter");

    await expect(technical).toBeVisible();
    expect(await technical.textContent()).toBe(failure.shown);

    await expect(technical).toHaveAttribute("tabindex", "0");

    await disclosure.press("Tab");

    await expect(technical).toBeFocused();

    await technical.press("End");

    await expect
      .poll(() =>
        technical.evaluate(
          (element) => element.scrollHeight - element.scrollTop - element.clientHeight,
        ),
      )
      .toBeLessThan(2);

    await technical.press("Home");
    await desktop.screenshot(proof("failure-expanded-original-details.png"));
    await disclosure.focus();
    await disclosure.press("Space");

    await expect(technical).not.toBeVisible();
    await expect(draft).toHaveText("Keep this follow-up draft.");

    const missionRoute = await window.evaluate(() => location.hash);

    for (const theme of ["Light", "Dark"]) {
      await openMoreLink(window, "Settings");
      await window.getByRole("link", { name: "Appearance", exact: true }).click();
      await window
        .getByRole("group", { name: "Color theme" })
        .getByRole("button", { name: theme, exact: true })
        .click();

      await window.evaluate((route) => {
        location.hash = route;
      }, missionRoute);

      await expect(
        issue.getByRole("heading", { name: "Response failed", exact: true }),
      ).toBeVisible();

      await desktop.screenshot(proof(`failure-collapsed-${theme.toLowerCase()}.png`));
      await disclosure.focus();
      await disclosure.press("Enter");

      expect(await technical.textContent()).toBe(failure.shown);

      await desktop.screenshot(proof(`failure-expanded-${theme.toLowerCase()}.png`));
      await disclosure.press("Space");
    }

    for (const viewport of [
      { width: 720, height: 600, zoom: 1, name: "narrow" },
      { width: 1280, height: 900, zoom: 2, name: "200-percent" },
    ]) {
      await desktop.resize(viewport.width, viewport.height, viewport.zoom);
      await expectReachable(disclosure);
      await expectReachable(draft);
      await expectReachable(send);
      await desktop.screenshot(proof(`failure-collapsed-${viewport.name}.png`));
      await disclosure.focus();
      await disclosure.press("Enter");
      await expectReachable(technical);
      await technical.focus();
      await technical.press("End");

      await expect
        .poll(() =>
          technical.evaluate(
            (element) => element.scrollHeight - element.scrollTop - element.clientHeight,
          ),
        )
        .toBeLessThan(2);

      await expect
        .poll(() =>
          thread.evaluate((element) => ({
            page: document.documentElement.scrollWidth <= innerWidth,
            thread: element.scrollWidth <= element.clientWidth,
          })),
        )
        .toEqual({ page: true, thread: true });

      await desktop.screenshot(proof(`failure-expanded-${viewport.name}.png`));
      await disclosure.focus();
      await disclosure.press("Space");
    }

    await desktop.resize(1280, 900);
    await window.reload();

    await expect(
      issue.getByRole("heading", { name: "Response failed", exact: true }),
    ).toBeVisible();

    await expect(technical).not.toBeVisible();

    await disclosure.press("Enter");

    expect(await technical.textContent()).toBe(failure.shown);

    const missionId = missionRoute.split("/").at(-1)!;
    const database = path.join(desktop.dataDirectory, "chef.sqlite");
    const missing = execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `
      import { DatabaseSync } from "node:sqlite";
      const db = new DatabaseSync(process.argv[1]);
      const row = db.prepare("DELETE FROM thread_events WHERE mission_id = ? AND sequence = 2 RETURNING *").get(process.argv[2]);
      db.close();
      process.stdout.write(JSON.stringify(row));
    `,
        database,
        missionId,
      ],
      { encoding: "utf8" },
    );

    await window.reload();

    await expect(
      issue.getByRole("heading", { name: "Conversation history unavailable", exact: true }),
    ).toBeVisible();

    await expect(issue).toHaveCount(1);
    await expect(send).toBeDisabled();
    await expect(draft).toBeDisabled();

    await disclosure.press("Enter");

    await expect(technical).toContainText("Conversation history is incomplete");

    execFileSync(process.execPath, [
      "--input-type=module",
      "-e",
      `
      import { DatabaseSync } from "node:sqlite";
      const db = new DatabaseSync(process.argv[1]);
      const row = JSON.parse(process.argv[2]);
      db.prepare("INSERT INTO thread_events (mission_id, thread_id, run_id, sequence, event) VALUES (?, ?, ?, ?, ?)").run(row.mission_id, row.thread_id, row.run_id, row.sequence, row.event);
      db.close();
    `,
      database,
      missing,
    ]);

    await thread.getByRole("button", { name: "Retry thread", exact: true }).click();

    await expect(
      issue.getByRole("heading", { name: "Response failed", exact: true }),
    ).toBeVisible();

    await expect(draft).toBeEnabled();
    await expect(thread.getByRole("article", { name: "You message", exact: true })).toHaveCount(1);

    await draft.fill("Continue after restoring history.");

    await expect(send).toBeEnabled();

    await desktop.resize(1280, 900, 2);
    await expectReachable(send);
    await send.click();

    await expect(
      thread.getByRole("article", { name: "Pi message", exact: true }).last(),
    ).toContainText("Fixture resumed reply.");

    await expect(issue).toHaveCount(0);
    await expect(draft).toHaveText("");

    await desktop.screenshot(proof("recovered-follow-up-200-percent.png"));

    const longPrompt =
      "Review the failure details without changing credentials. ".repeat(12) +
      "Unbroken diagnostic reference: " +
      "reference-boundary-".repeat(20);

    await draft.fill(longPrompt);
    await send.click();

    await expect(
      thread.getByRole("article", { name: "You message", exact: true }).last(),
    ).toContainText(longPrompt);

    await expect(
      window.getByRole("status").filter({ hasText: /^Response complete$/ }),
    ).toBeVisible();

    for (const viewport of [
      { width: 1280, height: 900, zoom: 2, name: "200-percent" },
      { width: 720, height: 600, zoom: 1, name: "narrow" },
    ]) {
      await desktop.resize(viewport.width, viewport.height, viewport.zoom);
      const message = thread.getByRole("article", { name: "You message", exact: true }).last();

      await message.scrollIntoViewIfNeeded();

      expect(await message.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
        true,
      );

      await expectReachable(draft);
      await expectReachable(send);
      await desktop.screenshot(proof(`long-user-message-${viewport.name}.png`));
    }

    await desktop.resize(1280, 900);
    await openMoreLink(window, "Settings");
    await window.getByRole("link", { name: "Appearance", exact: true }).click();
    await window
      .getByRole("group", { name: "Color theme" })
      .getByRole("button", { name: "Light", exact: true })
      .click();

    await window.evaluate((route) => {
      location.hash = route;
    }, missionRoute);

    await expect(
      thread.getByRole("article", { name: "You message", exact: true }).last(),
    ).toContainText(longPrompt);

    await desktop.resize(720, 600);
    await thread
      .getByRole("article", { name: "You message", exact: true })
      .last()
      .scrollIntoViewIfNeeded();

    await desktop.screenshot(proof("long-user-message-light-narrow.png"));
  });
});

test("New Mission mentions repositories and files inline, preserves unavailable-account drafts, and supports an empty Project", async () => {
  test.skip(process.platform === "win32", "Uses an isolated POSIX executable PATH");
  await withPiDesktop(async (desktop, pi) => {
    const bin = path.join(desktop.directory, "bin");
    await mkdir(bin);
    const gitExecutable = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    await symlink(gitExecutable, path.join(bin, process.platform === "win32" ? "git.exe" : "git"));
    const repositories = ["frontend", "backend"].map((name) => path.join(desktop.directory, name));

    for (const repository of repositories) {
      execFileSync(gitExecutable, ["init", "--initial-branch=main", repository]);
      await writeFile(path.join(repository, "README.txt"), "Committed fixture\n");
      execFileSync(gitExecutable, ["-C", repository, "add", "README.txt"]);
      execFileSync(gitExecutable, [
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
      ]);
    }

    await rm(path.join(desktop.dataDirectory, "pi", "models.json"));
    const window = await desktop.launch({ PATH: bin, CHEF_NODE_EXECUTABLE: process.execPath });
    const project = await window.evaluate(
      (paths) =>
        globalThis.window.chef.request({
          type: "create-project",
          name: "Thread Project",
          sources: paths.map((repositoryPath) => ({ type: "local", path: repositoryPath })),
        }),
      repositories,
    );

    if (project.type !== "project-created") throw new Error("Expected real Project creation");
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const form = window.getByRole("form", { name: "New mission", exact: true });
    const prompt = form.getByLabel("Prompt", { exact: true });
    const mention = (name: string) =>
      prompt.locator('[data-slot="composer-mention"]').filter({ hasText: name });

    await expect(window.getByRole("combobox", { name: "Project", exact: true })).toContainText(
      "Thread Project",
    );

    await expect(window.getByText(/^Pi has no model provider yet\./)).toBeVisible();

    await expect(prompt).toBeFocused();
    await expect(form.getByRole("combobox", { name: "Repository", exact: true })).toHaveCount(0);
    await expect(form.getByLabel("Mission name", { exact: true })).toHaveCount(0);
    await expect(form.getByLabel("Branch name", { exact: true })).toHaveCount(0);

    await prompt.pressSequentially("Review @");
    const menu = window.getByRole("listbox", { name: "Context suggestions", exact: true });
    const suggestions = menu
      .getByRole("group", { name: "Repositories", exact: true })
      .getByRole("option");

    await expect(suggestions).toHaveCount(2);
    await expect(prompt).toHaveAttribute("aria-expanded", "true");

    await prompt.press("Shift+Enter");

    await expect(suggestions).toHaveCount(0);
    await expect(prompt).toHaveAttribute("aria-expanded", "false");
    await expect(prompt).toHaveText("Review @");

    await clearPrompt(prompt);
    await prompt.pressSequentially("Review @");
    await prompt.press("Shift+Tab");

    await expect(prompt).not.toBeFocused();
    await expect(prompt).toHaveText("Review @");
    await expect(suggestions).toHaveCount(0);

    await window.keyboard.press("Tab");

    await expect(prompt).toBeFocused();
    await expect(suggestions).toHaveCount(2);

    await prompt.press("Escape");

    await expect(menu).toHaveCount(0);
    await expect(prompt).toHaveText("Review @");

    await prompt.press("Backspace");
    await prompt.pressSequentially("@");

    await expect(suggestions).toHaveCount(2);

    await expect(menu.getByRole("group", { name: "Agents", exact: true })).toBeVisible();

    const options = menu.getByRole("option");
    const frontendIndex = (await options.allTextContents()).findIndex((value) =>
      value.startsWith("frontend"),
    );

    if (frontendIndex < 0) throw new Error("Expected the frontend repository suggestion");
    await prompt.press("ArrowDown");
    await prompt.press("ArrowUp");

    for (let index = 0; index < frontendIndex; index += 1) await prompt.press("ArrowDown");

    await expect(options.nth(frontendIndex)).toHaveAttribute("aria-selected", "true");
    await expect(prompt).toHaveAttribute(
      "aria-activedescendant",
      (await options.nth(frontendIndex).getAttribute("id"))!,
    );

    await prompt.press("Enter");

    await expect(mention("frontend")).toBeVisible();
    await expect.poll(() => textOutsideMentions(prompt)).not.toContain("@");
    await expect(prompt).toBeFocused();
    await expect(menu).toHaveCount(0);

    await prompt.pressSequentially("@READ");
    const files = menu.getByRole("group", { name: "Files", exact: true }).getByRole("option");

    await expect(files).toHaveCount(2);
    await expect(menu.getByRole("group", { name: "Repositories", exact: true })).toHaveCount(0);

    await menu.getByRole("option", { name: /frontend\/README\.txt/ }).click();

    await expect(mention("README.txt")).toBeVisible();
    await expect.poll(() => textOutsideMentions(prompt)).not.toContain("@READ");
    await expect(prompt).toBeFocused();

    await form.locator('input[type="file"]').setInputFiles({
      name: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Attached notes\n"),
    });

    const attachment = mention("notes.txt");

    await expect(attachment).toBeVisible();
    await expect(attachment).toContainText("15 B");
    await expect(attachment).not.toContainText("Attaching");

    await form.locator('input[type="file"]').setInputFiles({
      name: "huge.bin",
      mimeType: "application/octet-stream",
      buffer: Buffer.alloc(20 * 1024 * 1024 + 1),
    });

    await expect(form.getByRole("alert")).toContainText("huge.bin is larger than 20 MB.");
    await expect(mention("huge.bin")).toHaveCount(0);

    await prompt.press("End");

    for (let presses = 0; presses < 4 && (await attachment.count()) > 0; presses += 1)
      await prompt.press("Backspace");

    await expect(attachment).toHaveCount(0);

    await prompt.press("End");
    await prompt.press("Backspace");
    await prompt.press("Backspace");

    await expect(mention("README.txt")).toHaveCount(0);
    await expect(prompt).not.toContainText("README");
    await expect(mention("frontend")).toBeVisible();

    await expect(prompt).toBeFocused();

    await prompt.press("End");
    await prompt.press("Shift+Enter");

    await window.getByRole("button", { name: "Workspace: New worktree", exact: true }).click();
    await window.getByRole("menuitemradio", { name: "Existing checkout", exact: true }).click();

    await expect(window.getByText("Provider needs attention", { exact: true })).toBeVisible();
    await expect(window.getByText(/^Pi has no model provider yet\./)).toBeVisible();

    await form.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window.getByRole("alert")).toBeVisible();

    await expect(prompt).toContainText("Review");
    await expect(form.getByRole("button", { name: /^Model: / })).toBeFocused();
    await expect(mention("frontend")).toBeVisible();

    const state = await window.evaluate(() => globalThis.window.chef.request({ type: "snapshot" }));

    if (state.type !== "snapshot") throw new Error("Expected authoritative snapshot");
    const other = await window.evaluate(
      (repositoryPath) =>
        globalThis.window.chef.request({
          type: "create-project",
          name: "Other Project",
          sources: [{ type: "local", path: repositoryPath }],
        }),
      repositories[0]!,
    );

    if (other.type !== "project-created")
      throw new Error("Expected separate Project for the same repository");

    await window.getByRole("combobox", { name: "Project", exact: true }).click();
    await window.getByRole("option", { name: "Other Project", exact: true }).click();

    await expect(prompt).toHaveText("Review");
    await expect(mention("frontend")).toHaveCount(0);

    await form.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(form.getByRole("button", { name: /^Model: / })).toBeFocused();

    await clearPrompt(prompt);
    await prompt.pressSequentially("Review @front");
    await prompt.press("Enter");

    await expect(mention("frontend")).toBeVisible();
    await expect.poll(() => textOutsideMentions(prompt)).not.toContain("@");

    expect(state.snapshot.missions).toEqual([]);

    await openMoreLink(window, "Settings");
    await window.goBack();

    await expect(prompt).toContainText("Review");
    await expect(mention("frontend")).toBeVisible();

    const empty = await window.evaluate(() =>
      globalThis.window.chef.request({
        type: "create-project",
        name: "Empty Project",
        sources: [],
      }),
    );

    if (empty.type !== "project-created") throw new Error("Expected empty Project creation");
    await window.evaluate((projectId) => {
      location.hash = `/?projectId=${projectId}`;
    }, empty.projectId);

    await expect(window.getByRole("combobox", { name: "Project", exact: true })).toContainText(
      "Empty Project",
    );

    await expect(prompt).toBeVisible();

    await window.evaluate(() => {
      location.hash = "/settings/appearance";
    });

    const dark = window
      .getByRole("group", { name: "Color theme" })
      .getByRole("button", { name: "Dark", exact: true });

    await dark.click();

    await expect(dark).toHaveAttribute("aria-pressed", "true");

    await window.evaluate((projectId) => {
      location.hash = `/?projectId=${projectId}`;
    }, empty.projectId);

    await prompt.waitFor();
    await desktop.screenshot(test.info().outputPath("new-thread-unavailable-harness.png"));

    await desktop.resize(720, 600);

    await expect(window.locator("#main-content")).toHaveAttribute("aria-busy", "false");

    await prompt.scrollIntoViewIfNeeded();
    await desktop.screenshot(test.info().outputPath("new-thread-narrow.png"));

    await desktop.resize(1280, 900, 2);

    const start = form.getByRole("button", { name: "Start mission", exact: true });
    await start.scrollIntoViewIfNeeded();

    await expect(start).toBeInViewport();
    await expect(form.getByRole("button", { name: /^Model: / })).toBeInViewport();

    await expect
      .poll(() =>
        start.evaluate((control) => {
          const rect = control.getBoundingClientRect();
          const hit = document.elementFromPoint(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2,
          );

          return (
            rect.left >= 0 &&
            rect.right <= innerWidth &&
            rect.top >= 0 &&
            rect.bottom <= innerHeight &&
            !!hit &&
            control.contains(hit)
          );
        }),
      )
      .toBe(true);

    await expect
      .poll(() =>
        window
          .locator("#main-content")
          .evaluate((element) => element.scrollWidth <= element.clientWidth),
      )
      .toBe(true);

    await desktop.screenshot(test.info().outputPath("new-thread-200-percent.png"));

    const recoveredDraft = "Keep this draft while recovering the model provider";
    await prompt.fill(recoveredDraft);
    await writeFixtureModels(pi.server, desktop.dataDirectory);
    const refreshAccounts = window.getByRole("button", { name: "Refresh providers", exact: true });
    await start.focus();

    for (let step = 0; step < 12; step += 1) {
      if (await refreshAccounts.evaluate((element) => document.activeElement === element)) break;
      await window.keyboard.press("Tab");
    }

    await expect(refreshAccounts).toBeFocused();

    await expectReachableWithoutScrolling(refreshAccounts);
    await refreshAccounts.press("Enter");

    await expect(form.getByRole("button", { name: /^Model: / })).toBeEnabled();
    await expect(form.getByRole("button", { name: /^Model: / })).toHaveAccessibleName(/^Model: Pi/);

    await expect(
      window.getByText("Provider needs attention", { exact: true }).filter({ visible: true }),
    ).toHaveCount(0);

    await expect(prompt).toHaveText(recoveredDraft);

    await desktop.screenshot(test.info().outputPath("new-thread-200-percent-recovery.png"));
  });
});

test("real controlled CLI transcript survives navigation, paged replay, and daemon restart", async () => {
  test.skip(process.platform === "win32", "Runs a real POSIX shell command");
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    scriptApproval(pi, "fixture:approval", "printf controlled-fixture", {
      allowed: "Fixture approval allowed.",
      denied: "Fixture approval denied.",
    });

    pi.server.script("fixture:many-deltas", () => ({
      chunks: Array.from({ length: 300 }, (_, index) => [`chunk-${index} `, { delayMs: 1 }]).flat(),
    }));

    let { window } = await pi.launch();
    const project = await window.evaluate(() =>
      globalThis.window.chef.request({
        type: "create-project",
        name: "Empty Thread",
        sources: [],
      }),
    );

    if (project.type !== "project-created") throw new Error("Expected a real empty Project");
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const harness = window.getByRole("button", { name: /^Model: / });

    await expect(harness).toHaveAccessibleName(/^Model: Fixture Lab/);

    await choosePi(window);
    await askBeforeActions(window);
    const initial = "fixture:approval";
    await window.getByLabel("Prompt", { exact: true }).fill(initial);
    const models = path.join(desktop.dataDirectory, "pi", "models.json");
    await rename(models, `${models}-paused`);
    await harness.click();
    await window
      .getByRole("dialog", { name: "Choose model", exact: true })
      .getByRole("button", { name: "Edit", exact: true })
      .click();

    await expect(window.getByText("Connect your first account", { exact: true })).toBeVisible();

    await window.getByRole("tab", { name: "New mission" }).click();

    await expect(window.getByText("Provider needs attention", { exact: true })).toBeVisible();

    await window.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window.getByRole("alert").first()).toContainText("Pi");
    await expect(window.getByLabel("Prompt", { exact: true })).toHaveText(initial);

    const failed = await window.evaluate(() =>
      globalThis.window.chef.request({ type: "snapshot" }),
    );

    if (failed.type !== "snapshot") throw new Error("Expected authoritative snapshot");

    expect(failed.snapshot.missions).toEqual([]);

    await rename(`${models}-paused`, models);
    await window.getByRole("button", { name: "Refresh providers", exact: true }).click();

    await expect(harness).toBeEnabled();
    await expect(window.getByText("Provider needs attention", { exact: true })).toHaveCount(0);

    await askBeforeActions(window);
    await window.getByRole("button", { name: "Start mission", exact: true }).click();
    const approval = window.getByRole("region", { name: "Agent approval", exact: true });

    await expect(approval).toBeVisible();
    await expect(window.getByRole("article", { name: "You message", exact: true })).toContainText(
      initial,
    );

    await approval.getByText("Request details", { exact: true }).click();
    await desktop.screenshot(test.info().outputPath("thread-approval.png"));

    await approval.getByRole("button", { name: "Allow once", exact: true }).click();

    await expect(
      window.getByRole("status").filter({ hasText: /^Response complete$/ }),
    ).toBeVisible();

    await expect(
      window
        .getByRole("article", { name: "Pi message", exact: true })
        .getByText("Fixture approval allowed.", { exact: true }),
    ).toBeVisible();

    const state = await window.evaluate(() => globalThis.window.chef.request({ type: "snapshot" }));

    if (state.type !== "snapshot") throw new Error("Expected authoritative thread snapshot");
    const mission = state.snapshot.missions.find((item) => item.projectId === project.projectId);

    if (!mission) throw new Error("Expected durable generated Mission");

    expect(mission.harnessId).toBe("pi");
    expect(mission.workspaces).toEqual([]);

    await openMissionTool(window, "Terminal");

    await expect(window.getByRole("region", { name: "Terminal panel", exact: true })).toBeVisible();

    await expect(window.getByRole("textbox", { name: "Terminal input", exact: true })).toHaveCount(
      0,
    );

    await expect(
      window.getByText(
        "This mission has no prepared workspace. A terminal needs a Repository workspace.",
        { exact: true },
      ),
    ).toBeVisible();

    await window.getByLabel("Message", { exact: true }).fill("fixture:many-deltas");
    await window.getByRole("button", { name: "Send message", exact: true }).click();
    const reply = window.getByRole("article", { name: "Pi message", exact: true }).last();

    await expect(reply).toContainText("chunk-299 ");
    await expect(
      window.getByRole("status").filter({ hasText: /^Response complete$/ }),
    ).toBeVisible();

    const expectedChunks = Array.from({ length: 300 }, (_, index) => `chunk-${index} `).join("");

    await expect(reply.getByText(expectedChunks, { exact: true })).toBeVisible();

    const transcript = await reply.textContent();
    await window.getByRole("link", { name: "New mission", exact: true }).click();

    await expect(window.getByLabel("Prompt", { exact: true })).toHaveText("");

    await window.getByRole("link", { name: mission.name, exact: true }).click();

    await expect(window.getByRole("article", { name: "You message", exact: true })).toHaveCount(2);
    await expect(window.getByRole("article", { name: "Pi message", exact: true })).toHaveCount(2);

    await expect(reply).toHaveText(transcript ?? "");

    await window.reload();

    await expect(window.getByRole("article", { name: "You message", exact: true })).toHaveCount(2);
    await expect(reply).toHaveText(transcript ?? "");

    await desktop.screenshot(test.info().outputPath("thread-paged-replay.png"));

    await desktop.close();
    await desktop.stopDaemon();
    window = await desktop.launch();
    await window.evaluate((missionId) => {
      location.hash = `/missions/${missionId}`;
    }, mission.id);

    await expect(window.getByRole("heading", { name: mission.name, exact: true })).toBeVisible();
    await expect(window.getByRole("article", { name: "You message", exact: true })).toHaveCount(2);
    await expect(
      window.getByRole("article", { name: "Pi message", exact: true }).last(),
    ).toHaveText(transcript ?? "");
  });
});

const oneTenthCentPerToken = { input: 1000, output: 1000 };

const pricedModels = [
  { id: "claude-sonnet-4-5", name: "Fixture Sonnet", reasoning: true, cost: oneTenthCentPerToken },
  { id: "claude-haiku-4-5", name: "Fixture Haiku", reasoning: true, cost: oneTenthCentPerToken },
];

function openUsageThread(pi: PiFixture) {
  pi.server.generate("title", (request) => ({
    ...fixtureGenerations.title(request),
    usage: { input: 200, output: 50, cacheRead: 3, cacheWrite: 4 },
  }));

  pi.server.script("fixture:usage-gated", (request) => {
    const resumed = isResumed(request);

    return {
      chunks: [
        "Usage report pending.",
        { hold: resumed ? "usage-resumed" : "usage-initial" },
        " Usage report complete.",
      ],
      usage: resumed
        ? { input: 700, output: 300, cacheRead: 20, cacheWrite: 9 }
        : { input: 500, output: 250, cacheRead: 10, cacheWrite: 7 },
    };
  });

  return openControlledThread(pi, "fixture:usage-gated", {
    beforeStart: async (window, account) => {
      const titled = await window.evaluate(
        (agentAccountId) =>
          globalThis.window.chef.request({
            type: "set-agent-account-title-model",
            agentAccountId,
            model: "fixture/claude-haiku-4-5",
          }),
        account.id,
      );

      if (titled.type !== "snapshot") throw new Error("Expected the title model to be saved");
    },
  });
}

test("Mission usage preserves reported model costs across resume and exposes optional metrics by keyboard at narrow widths", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(
    async (desktop, pi) => {
      const { window } = await openUsageThread(pi);

      const details = missionTitle(window);
      const trigger = window.getByRole("button", { name: /^Mission usage:/ });
      const showTrigger = async () => {
        if ((await details.getAttribute("aria-expanded")) !== "true") await details.click();

        await expect(trigger).toBeVisible();
      };

      const popup = window.getByRole("dialog", { name: "Mission usage", exact: true });
      const moreInfo = popup.getByRole("button", { name: "More info", exact: true });
      const total = popup.locator("p").filter({ hasText: /^\$[\d,.]+$/ });
      const modelCost = (model: string) =>
        popup
          .locator("dl > div")
          .filter({ has: window.getByText(model, { exact: true }) })
          .locator("dd");

      const cdp = await window.context().newCDPSession(window);
      const usd = new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
        minimumFractionDigits: 2,
        maximumFractionDigits: 4,
      });

      const accessibleImageNames = async (amount: Locator) => {
        await amount.evaluate((element) => {
          Object.assign(globalThis, { __chefUsdAmount: element });
        });

        const { result } = await cdp.send("Runtime.evaluate", {
          expression: "globalThis.__chefUsdAmount",
        });

        const { nodes } = await cdp.send("Accessibility.queryAXTree", {
          objectId: result.objectId,
          role: "image",
        });

        return nodes.map((node) => String(node.name?.value ?? ""));
      };

      const expectUsd = async (amount: Locator, expected: number) => {
        await expect(amount).toBeVisible();
        await expect
          .poll(async () =>
            (await accessibleImageNames(amount)).filter((name) => !name.endsWith("%")).join(""),
          )
          .toBe(usd.format(expected));
      };

      const metrics = [
        "Input tokens",
        "Output tokens",
        "Cache read tokens",
        "Cache write tokens",
        "Query duration",
        "API duration",
      ];

      const expectCollapsed = async () => {
        await expect(moreInfo).toHaveAttribute("aria-expanded", "false");

        for (const metric of metrics) {
          await expect(popup.getByText(metric, { exact: true })).not.toBeVisible();
        }
      };

      const expectMetrics = async (tokens: number[]) => {
        await expect(moreInfo).toHaveAttribute("aria-expanded", "true");

        for (const [index, metric] of metrics.entries()) {
          const row = popup
            .locator("dl > div")
            .filter({ has: window.getByText(metric, { exact: true }) });

          await expect(row.locator("dt")).toBeVisible();

          if (index < tokens.length) {
            await expect
              .poll(async () =>
                Number(
                  (await accessibleImageNames(row.locator("dd"))).join("").replaceAll(",", ""),
                ),
              )
              .toBe(tokens[index]);
          }
        }
      };

      const expectPopupFits = async () => {
        await expect
          .poll(() =>
            popup.evaluate((element) => {
              const rect = element.getBoundingClientRect();

              return (
                rect.left >= 0 &&
                rect.right <= innerWidth &&
                element.scrollWidth <= element.clientWidth &&
                Array.from(element.querySelectorAll("*")).every(
                  (child) =>
                    !(child instanceof HTMLElement) || child.scrollWidth <= child.clientWidth,
                )
              );
            }),
          )
          .toBe(true);

        await expectReachable(moreInfo);
      };

      await expect(window.getByRole("article", { name: "Pi message", exact: true })).toContainText(
        "Usage report pending.",
      );

      await showTrigger();
      await trigger.click();
      await expectCollapsed();
      await expectUsd(total, 0.25);
      await expectUsd(modelCost("Fixture Haiku"), 0.25);

      await expect(popup.getByText("Partial", { exact: true }).first()).toBeVisible();

      pi.server.release("usage-initial");

      await expect(
        window.getByRole("status").filter({ hasText: /^Response complete$/ }),
      ).toBeVisible();

      await expectUsd(total, 1);
      await expectUsd(modelCost("Fixture Haiku"), 0.25);
      await expectUsd(modelCost("Fixture Sonnet"), 0.75);

      await expectCollapsed();
      await expectPopupFits();
      await desktop.screenshot(test.info().outputPath("mission-usage-collapsed.png"));
      await moreInfo.focus();
      await moreInfo.press("Enter");
      await expectMetrics([700, 300, 13, 11]);
      await expectPopupFits();
      await desktop.screenshot(test.info().outputPath("mission-usage-expanded.png"));
      await moreInfo.press("Space");
      await expectCollapsed();

      await expect(moreInfo).toBeFocused();

      await moreInfo.press("Escape");

      await expect(popup).not.toBeVisible();

      await window.getByLabel("Message", { exact: true }).fill("fixture:usage-gated");
      await window.getByRole("button", { name: "Send message", exact: true }).click();

      await expect(
        window.getByRole("article", { name: "Pi message", exact: true }).last(),
      ).toContainText("Usage report pending.");

      await showTrigger();
      await trigger.click();
      await expectCollapsed();
      await expectUsd(total, 1);
      await expectUsd(modelCost("Fixture Sonnet"), 0.75);

      await expect(popup.getByText("Partial", { exact: true }).first()).toBeVisible();

      await moreInfo.focus();
      await moreInfo.press("Enter");
      pi.server.release("usage-resumed");

      await expect(
        window.getByRole("status").filter({ hasText: /^Response complete$/ }),
      ).toBeVisible();

      await expectUsd(total, 2);
      await expectUsd(modelCost("Fixture Haiku"), 0.25);
      await expectUsd(modelCost("Fixture Sonnet"), 1.75);

      await expectMetrics([1400, 600, 33, 20]);
      await moreInfo.press("Space");
      await expectCollapsed();
      await moreInfo.press("Escape");

      await expect(popup).not.toBeVisible();

      await window.getByRole("button", { name: "Toggle sidebar", exact: true }).click();

      for (const viewport of [
        { width: 329, height: 600, zoom: 1, name: "narrow" },
        { width: 658, height: 1200, zoom: 2, name: "200-percent" },
        { width: 329, height: 600, zoom: 1, name: "dark" },
      ]) {
        await window.emulateMedia({ colorScheme: viewport.name === "dark" ? "dark" : "light" });
        await desktop.resize(viewport.width, viewport.height, viewport.zoom);
        await showTrigger();
        await expectReachable(trigger);
        await trigger.click();
        await expectCollapsed();
        await expectUsd(total, 2);

        await expectPopupFits();
        await desktop.screenshot(
          test.info().outputPath(`mission-usage-${viewport.name}-collapsed.png`),
        );

        await moreInfo.focus();
        await moreInfo.press("Enter");
        await expectMetrics([1400, 600, 33, 20]);
        await expectPopupFits();
        await desktop.screenshot(
          test.info().outputPath(`mission-usage-${viewport.name}-expanded.png`),
        );

        const lowerDetails = popup.locator("p").last();

        await expectReachable(lowerDetails);

        await expect
          .poll(() =>
            lowerDetails.evaluate((element) => {
              for (let parent = element.parentElement; parent; parent = parent.parentElement) {
                if (
                  parent.scrollHeight > parent.clientHeight &&
                  /^(auto|scroll)$/.test(getComputedStyle(parent).overflowY)
                ) {
                  return parent.scrollTop > 0;
                }
              }

              return false;
            }),
          )
          .toBe(true);

        await desktop.screenshot(
          test.info().outputPath(`mission-usage-${viewport.name}-expanded-scrolled.png`),
        );

        await expectReachable(moreInfo);
        await moreInfo.focus();

        await moreInfo.press("Space");
        await expectCollapsed();
        await moreInfo.press("Escape");

        await expect(popup).not.toBeVisible();
      }
    },
    { models: pricedModels },
  );
});

test("Analytics totals mission replies, titles and rephrases, and links the priciest mission", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(
    async (desktop, pi) => {
      pi.server.generate("rephrase", (request) => ({
        ...fixtureGenerations.rephrase(request),
        usage: { input: 15, output: 5 },
      }));

      const { window } = await openUsageThread(pi);

      pi.server.release("usage-initial");

      await expect(
        window.getByRole("status").filter({ hasText: /^Response complete$/ }),
      ).toBeVisible();

      const message = window.getByLabel("Message", { exact: true });

      await message.fill("tidy the readme");
      await window.getByRole("button", { name: "Rephrase prompt", exact: true }).click();

      await expect(message).toContainText("clean up the readme");

      await openMoreLink(window, "Analytics");
      const page = window.getByRole("region", { name: "Analytics", exact: true });
      const row = (label: string) => page.getByRole("listitem").filter({ hasText: label });

      await expect(page.getByText("Across 1 mission", { exact: false })).toBeVisible();
      await expect(page.getByText("$1.02", { exact: true })).toBeAttached();
      await expect(row("Mission replies")).toContainText("$0.75");
      await expect(row("Titles and branch names")).toContainText("1 mission named for you");
      await expect(row("Titles and branch names")).toContainText("$0.25");
      await expect(row("Rephrasing")).toContainText("1 prompt polished");
      await expect(row("Rephrasing")).toContainText("$0.02");
      await expect(row("Sub-agents")).toContainText("None yet");
      await expect(page.getByText("Sonnet 4.5", { exact: true })).toBeVisible();

      await expect(page.getByRole("region", { name: "Nice to know", exact: true })).toBeVisible();
      await expect(page.getByText("A typical mission", { exact: true })).toBeVisible();

      await window.waitForFunction(() =>
        document.getAnimations().every((animation) => animation.playState === "finished"),
      );

      await desktop.screenshot(test.info().outputPath("analytics.png"));

      await page.getByRole("link", { name: /Priciest mission.*\$1\.00/ }).click();

      await missionTitle(window).click();

      await expect(window.getByRole("button", { name: /^Mission usage: \$1\.00/ })).toBeVisible();
    },
    { models: pricedModels },
  );
});

test("a response shows the local screenshots it embeds, and keeps them once the files are gone", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    const screenshot = path.join(desktop.directory, "agent captures", "settings preview.png");

    await mkdir(path.dirname(screenshot), { recursive: true });
    await writeFile(
      screenshot,
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAEAAAAAkCAIAAAC2bqvFAAAAU0lEQVR4nO3PUQkAIBTAwBfHiEY0liH8OITBAtxm7fN1wwUNaEEDWtCAFjSgBQ1oQQNa0IAWNKAFDWhBA1rQgBY0oAUNaEEDWtCAFjSgBQ1owWMXW6CotXLrFqsAAAAASUVORK5CYII=",
        "base64",
      ),
    );

    pi.server.script("fixture:screenshot", () => ({
      text: [
        "Here is the capture:",
        "",
        `![Settings preview](<${screenshot}>)`,
        "",
        "![Missing capture](/chef-fixture-missing/capture.png)",
        "",
        `Quoted as code: \`![Quoted capture](<${screenshot}>)\``,
      ].join("\n"),
    }));

    const { window } = await openControlledThread(pi, "fixture:screenshot");

    const reply = (page: Page) =>
      page
        .getByRole("log", { name: "Messages", exact: true })
        .getByRole("article", { name: "Pi message", exact: true });

    const capture = (page: Page) =>
      reply(page).getByRole("img", { name: "Settings preview", exact: true });

    await expect(
      window.getByRole("status").filter({ hasText: /^Response complete$/ }),
    ).toBeVisible();

    await expect(capture(window)).toBeVisible();
    await expect
      .poll(() => capture(window).evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBe(64);

    await expect(
      reply(window).getByText("[Image: Missing capture]", { exact: true }),
    ).toBeVisible();

    await expect(reply(window).getByRole("img")).toHaveCount(1);
    await expect(reply(window).locator("code")).toContainText("![Quoted capture]");

    await reply(window).getByRole("button", { name: "Open image Settings preview" }).click();
    const viewer = window.getByRole("dialog", { name: "Settings preview", exact: true });

    await expect(viewer).toContainText("settings preview.png");
    await expect(viewer.getByRole("img", { name: "Settings preview", exact: true })).toBeVisible();

    await desktop.screenshot(test.info().outputPath("response-screenshot-viewer.png"));
    await window.keyboard.press("Escape");

    await expect(viewer).toBeHidden();

    await rm(screenshot);
    await desktop.close();
    await desktop.stopDaemon();
    const reopened = await desktop.launch();

    await expect(capture(reopened)).toBeVisible();
    await expect
      .poll(() => capture(reopened).evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBe(64);

    await desktop.screenshot(test.info().outputPath("response-screenshot-after-restart.png"));
  });
});

test("a response plays the local video it embeds and saves its other files", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    const recording = path.join(desktop.directory, "checkout demo.webm");
    const report = path.join(desktop.directory, "report.csv");

    await copyFile(path.join(process.cwd(), "tests", "fixtures", "recording.webm"), recording);
    await writeFile(report, "dish,price\nsoup,4\n");

    pi.server.script("fixture:recording", () => ({
      text: [
        `![Checkout demo](<${recording}>)`,
        `![Sales report](<${report}>)`,
        "![Missing demo](/chef-fixture-missing/demo.mp4)",
      ].join("\n\n"),
    }));

    const { window } = await openControlledThread(pi, "fixture:recording");

    const reply = window
      .getByRole("log", { name: "Messages", exact: true })
      .getByRole("article", { name: "Pi message", exact: true });

    const video = reply.getByLabel("Checkout demo", { exact: true });

    await expect(video).toBeVisible();
    await expect
      .poll(() => video.evaluate((element: HTMLVideoElement) => element.videoWidth))
      .toBe(320);

    await video.evaluate((element: HTMLVideoElement) => element.play());

    await expect
      .poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime))
      .toBeGreaterThan(0);

    await expect(reply.getByText("[File: Missing demo]", { exact: true })).toBeVisible();

    await desktop.screenshot(test.info().outputPath("response-video.png"));

    const saved = path.join(desktop.directory, "saved.csv");

    await desktop.application().evaluate(({ session }, target) => {
      session.defaultSession.once("will-download", (_event, item) => item.setSavePath(target));
    }, saved);

    await reply.getByRole("button", { name: "Save report.csv", exact: true }).click();

    await expect.poll(() => readFile(saved, "utf8").catch(() => null)).toBe("dish,price\nsoup,4\n");
  });
});

test("controlled SDK Markdown renders partial fences, safe formatted answers, and accessible reflow", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    pi.server.script("fixture:markdown-gated", () => ({
      chunks: [
        [
          "# Release checklist",
          "",
          "A **reviewed** answer with `inlineCode`.",
          "",
          "- Preserve the draft",
          "- Review the approval",
          "",
          "1. Read the response",
          "2. Send a follow-up",
          "",
          "```ts",
          'const release = "safe";',
          "",
        ].join("\n"),
        { hold: "markdown" },
        [
          "return release;",
          `// ${"long-code-boundary-".repeat(24)}`,
          "```",
          "",
          "| Check | Result |",
          "| --- | --- |",
          "| Markdown | Passed |",
          "| Replay | Durable |",
          "",
          "```mermaid",
          "graph LR",
          "  Draft --> Review",
          "```",
          "",
          "$$",
          "E = mc^2",
          "$$",
          "",
          "[HTTPS guide](https://chef-markdown.invalid/guide)",
          "[HTTP guide](http://chef-markdown.invalid/guide)",
          "[Email reviewer](mailto:reviewer@example.invalid)",
          "",
          "[Unsafe script](javascript:alert%281%29)",
          "[Unsafe data](data:text/html,unsafe)",
          "[Local file](file:///etc/passwd)",
          "[Relative path](/private)",
          "",
          "![Remote diagram](https://chef-markdown.invalid/remote.png)",
          "",
          '<div><button>Injected HTML control</button><img src="https://chef-markdown.invalid/raw.png"></div>',
          "",
          "<script>globalThis.chefMarkdownInjected = true</script>",
          "",
          "Formatted answer complete.",
        ].join("\n"),
      ],
    }));

    const { window } = await openControlledThread(pi, "fixture:markdown-gated");

    const externalRequests: string[] = [];
    await window.route(/https?:\/\/chef-markdown\.invalid\//, async (route) => {
      externalRequests.push(route.request().url());
      await route.abort();
    });

    const transcript = window.getByRole("region", { name: "Conversation transcript", exact: true });
    const messages = transcript.getByRole("log", { name: "Messages", exact: true });
    const reply = messages.getByRole("article", { name: "Pi message", exact: true });

    await expect(messages).toHaveAttribute("aria-busy", "true");
    await expect(
      reply.getByRole("heading", { name: "Release checklist", exact: true }),
    ).toBeVisible();

    await expect(reply.getByRole("list")).toHaveCount(2);
    await expect(reply.getByRole("listitem")).toHaveText([
      "Preserve the draft",
      "Review the approval",
      "Read the response",
      "Send a follow-up",
    ]);

    await expect(reply.locator("strong")).toHaveText("reviewed");
    await expect(reply.locator("p code")).toHaveText("inlineCode");

    const code = reply.locator("pre code");

    await expect(code).toHaveCount(1);
    await expect(code).toHaveText('const release = "safe";', { useInnerText: true });
    await expect(window.getByRole("button", { name: "Stop agent", exact: true })).toBeEnabled();

    await desktop.screenshot(test.info().outputPath("thread-markdown-partial-fence.png"));

    pi.server.release("markdown");

    await expect(messages).toHaveAttribute("aria-busy", "false");
    await expect(
      window.getByRole("status").filter({ hasText: /^Response complete$/ }),
    ).toBeVisible();

    await expect(code).toHaveCount(1);
    await expect(code).toHaveText(
      'const release = "safe";\nreturn release;\n// ' + "long-code-boundary-".repeat(24),
      { useInnerText: true },
    );

    await expect
      .poll(() =>
        code.evaluate(
          (element) =>
            new Set(
              Array.from(
                element.querySelectorAll("span span"),
                (token) => getComputedStyle(token).color,
              ),
            ).size,
        ),
      )
      .toBeGreaterThan(1);

    await expect(reply.getByRole("button", { name: "Copy code", exact: true })).toHaveCount(2);

    await expect(reply.locator('[data-streamdown="mermaid-block"] svg').first()).toBeVisible();
    await expect(reply.locator(".katex-display")).toBeVisible();

    const table = reply.getByRole("table");

    await expect(table.getByRole("columnheader")).toHaveText(["Check", "Result"]);
    await expect(table.getByRole("cell")).toHaveText(["Markdown", "Passed", "Replay", "Durable"]);

    for (const [name, href] of [
      ["HTTPS guide", "https://chef-markdown.invalid/guide"],
      ["HTTP guide", "http://chef-markdown.invalid/guide"],
      ["Email reviewer", "mailto:reviewer@example.invalid"],
    ] as const) {
      await expect(reply.getByRole("link", { name, exact: true })).toHaveAttribute("href", href);
    }

    for (const name of ["Unsafe script", "Unsafe data", "Local file", "Relative path"]) {
      await expect(reply.getByText(name, { exact: true })).toBeVisible();
      await expect(reply.getByRole("link", { name, exact: true })).toHaveCount(0);
    }

    await expect(
      reply.locator(
        "img:not([data-slot=agent-avatar]), script, button:not([role=toolbar] button):not([data-streamdown] button)",
      ),
    ).toHaveCount(0);

    await expect(reply).not.toContainText("Injected HTML control");
    await expect(reply).not.toContainText("chefMarkdownInjected");
    expect(externalRequests).toEqual([]);

    const missionRoute = await window.evaluate(() => location.hash);
    const opened = await desktop.captureExternalLinks(async (readOpened) => {
      const expected: string[] = [];

      for (const [name, href] of [
        ["HTTPS guide", "https://chef-markdown.invalid/guide"],
        ["HTTP guide", "http://chef-markdown.invalid/guide"],
        ["Email reviewer", "mailto:reviewer@example.invalid"],
      ] as const) {
        await reply.getByRole("link", { name, exact: true }).click();
        expected.push(href);

        await expect.poll(readOpened).toEqual(expected);
      }

      for (const name of ["Unsafe script", "Unsafe data", "Local file", "Relative path"]) {
        await reply.getByText(name, { exact: true }).click();
      }

      expect(await readOpened()).toEqual(expected);
      expect(await window.evaluate(() => location.hash)).toBe(missionRoute);
    });

    expect(opened).toEqual([
      "https://chef-markdown.invalid/guide",
      "http://chef-markdown.invalid/guide",
      "mailto:reviewer@example.invalid",
    ]);

    await openMoreLink(window, "Settings");
    await window.getByRole("link", { name: "Appearance", exact: true }).click();
    await window
      .getByRole("group", { name: "Color theme" })
      .getByRole("button", { name: "Light", exact: true })
      .click();

    await window.evaluate((route) => {
      location.hash = route;
    }, missionRoute);

    await expect(
      reply.getByRole("heading", { name: "Release checklist", exact: true }),
    ).toBeVisible();

    await transcript.focus();
    await transcript.press("Home");

    await expect.poll(() => transcript.evaluate((element) => element.scrollTop)).toBeLessThan(2);

    await desktop.screenshot(test.info().outputPath("thread-formatted-answer.png"));
    await table.scrollIntoViewIfNeeded();
    await desktop.screenshot(test.info().outputPath("thread-formatted-table-and-links.png"));
    await openMoreLink(window, "Settings");
    await window.getByRole("link", { name: "Appearance", exact: true }).click();
    await window
      .getByRole("group", { name: "Color theme" })
      .getByRole("button", { name: "Dark", exact: true })
      .click();

    await window.evaluate((route) => {
      location.hash = route;
    }, missionRoute);

    await expect(
      reply.getByRole("heading", { name: "Release checklist", exact: true }),
    ).toBeVisible();

    await transcript.focus();
    await transcript.press("Home");

    await expect.poll(() => transcript.evaluate((element) => element.scrollTop)).toBeLessThan(2);

    await desktop.screenshot(test.info().outputPath("thread-formatted-answer-dark.png"));
    await table.scrollIntoViewIfNeeded();
    await desktop.screenshot(test.info().outputPath("thread-formatted-table-and-links-dark.png"));

    for (const viewport of [
      { width: 720, height: 600, zoom: 1, name: "narrow" },
      { width: 1280, height: 900, zoom: 2, name: "200-percent" },
    ]) {
      await desktop.resize(viewport.width, viewport.height, viewport.zoom);
      await expectReachable(window.getByLabel("Message", { exact: true }));
      await expectReachable(window.getByRole("button", { name: "Send message", exact: true }));

      await expect
        .poll(() =>
          window.evaluate(() => {
            const main = document.querySelector("#main-content")!;
            const region = document.querySelector('[aria-label="Conversation transcript"]')!;

            return {
              screen: document.documentElement.scrollWidth <= innerWidth,
              main: main.scrollWidth <= main.clientWidth,
              transcript: region.scrollWidth <= region.clientWidth,
            };
          }),
        )
        .toEqual({ screen: true, main: true, transcript: true });

      await transcript.focus();
      await transcript.press("Home");

      await expect.poll(() => transcript.evaluate((element) => element.scrollTop)).toBeLessThan(2);

      await desktop.screenshot(
        test.info().outputPath(`thread-formatted-answer-${viewport.name}.png`),
      );
    }

    await window.getByLabel("Message", { exact: true }).fill("Follow up on the formatted answer.");
    await window.getByRole("button", { name: "Send message", exact: true }).click();

    await expect(
      messages.getByRole("article", { name: "Pi message", exact: true }).last(),
    ).toContainText("Fixture resumed reply.");

    await window.reload();
    const restored = window.getByRole("article", { name: "Pi message", exact: true }).first();

    await expect(
      restored.getByRole("heading", { name: "Release checklist", exact: true }),
    ).toHaveCount(1);

    await restored.locator("pre code").scrollIntoViewIfNeeded();

    await expect(restored.locator("pre code")).toHaveText(
      'const release = "safe";\nreturn release;\n// ' + "long-code-boundary-".repeat(24),
      { useInnerText: true },
    );

    await expect(restored.getByRole("table").getByRole("cell")).toHaveText([
      "Markdown",
      "Passed",
      "Replay",
      "Durable",
    ]);
  });
});

test("reader PageUp and wheel release the live edge; hidden Thread preserves draft and scroll ownership; rail navigation is instant", async () => {
  test.setTimeout(180_000);
  await withPiDesktop(async (desktop, pi) => {
    const paragraphs = (prefix: string, count: number) =>
      Array.from(
        { length: count },
        (_, index) => `${prefix} paragraph ${index}: durable streamed content for the reader.\n\n`,
      ).join("");

    pi.server.script("fixture:live-edge-gated", () => ({
      chunks: [
        "## Reading position\n\n" + paragraphs("Initial", 36),
        ...["keyboard", "following", "scroll", "hidden-reader", "resize", "hidden-follow"].flatMap(
          (phase) => [{ hold: phase }, paragraphs(phase, 12) + `Latest ${phase} boundary.\n\n`],
        ),
        { hold: "done" },
        "Live edge complete.",
      ],
    }));

    const { window } = await openControlledThread(pi, "fixture:live-edge-gated");

    await window.emulateMedia({ reducedMotion: "no-preference" });

    const transcript = window.getByRole("region", { name: "Conversation transcript", exact: true });
    const reply = transcript.getByRole("article", { name: "Pi message", exact: true });
    const jump = window.getByRole("button", { name: "Jump to latest", exact: true });
    const draft = window.getByLabel("Message", { exact: true });
    const distanceFromEnd = () =>
      transcript.evaluate(
        (element) => element.scrollHeight - element.scrollTop - element.clientHeight,
      );

    await expect(reply).toContainText("Initial paragraph 35:");
    await expect.poll(distanceFromEnd).toBeLessThan(2);

    const keyboardLatest = await transcript.evaluate((element) => element.scrollTop);
    await transcript.focus();
    const pageUpSettled = transcript.evaluate(
      (element) =>
        new Promise<void>((resolve) =>
          element.addEventListener("scrollend", () => resolve(), { once: true }),
        ),
    );

    await transcript.press("PageUp");
    await pageUpSettled;

    await expect
      .poll(() => transcript.evaluate((element) => element.scrollTop))
      .toBeLessThan(keyboardLatest - 100);

    const keyboardPosition = await transcript.evaluate((element) => element.scrollTop);

    await expect(jump).toBeVisible();

    pi.server.release("keyboard");

    await expect(reply).toContainText("Latest keyboard boundary.");
    await expect
      .poll(() => transcript.evaluate((element) => element.scrollTop))
      .toBeCloseTo(keyboardPosition, 0);

    await expect(jump).toBeVisible();

    await expectReachable(jump);
    await jump.press("Enter");

    await expect.poll(distanceFromEnd).toBeLessThan(2);
    await expect(jump).toHaveCount(0);

    pi.server.release("following");

    await expect(reply).toContainText("Latest following boundary.");
    await expect.poll(distanceFromEnd).toBeLessThan(2);

    await desktop.resize(960, 600);

    await expect.poll(distanceFromEnd).toBeLessThan(2);

    const atLatest = await transcript.evaluate((element) => element.scrollTop);
    await transcript.hover();
    const wheelSettled = transcript.evaluate(
      (element) =>
        new Promise<void>((resolve) =>
          element.addEventListener("scrollend", () => resolve(), { once: true }),
        ),
    );

    await window.mouse.wheel(0, -700);
    await wheelSettled;

    await expect
      .poll(() => transcript.evaluate((element) => element.scrollTop))
      .toBeLessThan(atLatest - 500);

    await expect(jump).toBeVisible();

    const readingPosition = await transcript.evaluate((element) => element.scrollTop);
    pi.server.release("scroll");

    await expect(reply).toContainText("Latest scroll boundary.");
    await expect
      .poll(() => transcript.evaluate((element) => element.scrollTop))
      .toBeCloseTo(readingPosition, 0);

    await desktop.resize(960, 500);

    await expect
      .poll(() => transcript.evaluate((element) => element.scrollTop))
      .toBeCloseTo(readingPosition, 0);

    await expect(jump).toBeVisible();

    await draft.fill("Keep this draft while the reply grows.");

    pi.server.release("hidden-reader");

    await expect(reply).toContainText("Latest hidden-reader boundary.");
    await expect(draft).toHaveText("Keep this draft while the reply grows.");

    await expect
      .poll(() => transcript.evaluate((element) => element.scrollTop))
      .toBeCloseTo(readingPosition, 0);

    await expect(jump).toBeVisible();

    await expectReachable(jump);
    await jump.click();

    await expect.poll(distanceFromEnd).toBeLessThan(2);

    pi.server.release("resize");

    await expect(reply).toContainText("Latest resize boundary.");
    await expect.poll(distanceFromEnd).toBeLessThan(2);

    await desktop.resize(1280, 900, 2);

    await expect.poll(distanceFromEnd).toBeLessThan(2);
    await expect(jump).toHaveCount(0);

    pi.server.release("hidden-follow");

    await expect(reply).toContainText("Latest hidden-follow boundary.");

    await expect.poll(distanceFromEnd).toBeLessThan(2);
    await expect(jump).toHaveCount(0);

    pi.server.release("done");

    await expect(reply).toContainText("Live edge complete.");
    await expect.poll(distanceFromEnd).toBeLessThan(2);
    await expect(
      window.getByRole("status").filter({ hasText: /^Response complete$/ }),
    ).toBeVisible();

    const missionRoute = await window.evaluate(() => location.hash);
    const rail = window.getByRole("navigation", { name: "Message navigation", exact: true });
    const firstMessage = rail.getByRole("button", {
      name: "Go to user message 1 of 2",
      exact: true,
    });

    const latestMessage = rail.getByRole("button", {
      name: "Go to assistant message 2 of 2",
      exact: true,
    });

    const userMessage = transcript.getByRole("article", { name: "You message", exact: true });

    for (const theme of ["Light", "Dark"]) {
      await desktop.resize(1280, 900);
      await openMoreLink(window, "Settings");
      await window.getByRole("link", { name: "Appearance", exact: true }).click();
      await window
        .getByRole("group", { name: "Color theme" })
        .getByRole("button", { name: theme, exact: true })
        .click();

      await window.evaluate((route) => {
        location.hash = route;
      }, missionRoute);

      await expect(reply).toContainText("Live edge complete.");

      for (const viewport of [
        { width: 720, height: 600, zoom: 1, name: "narrow" },
        { width: 1280, height: 900, zoom: 2, name: "200-percent" },
      ]) {
        await desktop.resize(viewport.width, viewport.height, viewport.zoom);
        await expectReachable(firstMessage);
        await expectReachable(latestMessage);

        await firstMessage.click();

        expect(await transcript.evaluate((element) => element.scrollTop)).toBeLessThan(2);
        await expect(userMessage).toBeInViewport();
        await expect(jump).toBeVisible();

        await desktop.screenshot(
          test.info().outputPath(`thread-rail-reader-${theme.toLowerCase()}-${viewport.name}.png`),
        );

        await latestMessage.click();

        expect(await distanceFromEnd()).toBeLessThan(2);
        await expect(jump).toHaveCount(0);

        await firstMessage.focus();
        await firstMessage.press("Space");

        expect(await transcript.evaluate((element) => element.scrollTop)).toBeLessThan(2);
        await expect(userMessage).toBeInViewport();

        await firstMessage.press("Tab");

        await expect(latestMessage).toBeFocused();

        await latestMessage.press("Enter");

        expect(await distanceFromEnd()).toBeLessThan(2);
        await expect(jump).toHaveCount(0);
        await expect(reply.getByText("Live edge complete.", { exact: true })).toBeInViewport();
        await expect
          .poll(() =>
            transcript.evaluate((element) => ({
              page: document.documentElement.scrollWidth <= innerWidth,
              transcript: element.scrollWidth <= element.clientWidth,
            })),
          )
          .toEqual({ page: true, transcript: true });

        await desktop.screenshot(
          test.info().outputPath(`thread-rail-latest-${theme.toLowerCase()}-${viewport.name}.png`),
        );
      }
    }
  });
});

test("a sub-agent exposes working, completed and stopped output, usable approvals, and durable keyboard replay", async () => {
  test.setTimeout(180_000);
  await withPiDesktop(async (desktop, pi) => {
    const task = "Inspect the release notes";
    const stoppedTask = "Cancel this review";

    const command = "printf release-notes";
    const stoppedCommand = "printf review";

    scriptSubagent(pi, "Start the release inspection", task);
    scriptSubagent(pi, "Start the review", stoppedTask);
    pi.server.script(subagentPrompt(task), (_request, step) =>
      step === 0
        ? { toolCall: { name: "bash", arguments: { command } } }
        : {
            chunks: [
              "before-close ",
              { hold: "closed" },
              "while-closed ",
              { hold: "reopened" },
              "after-reopen ",
              "gated-done",
            ],
          },
    );

    pi.server.script(subagentPrompt(stoppedTask), (_request, step) =>
      step === 0
        ? { toolCall: { name: "bash", arguments: { command: stoppedCommand } } }
        : { chunks: ["Child partial answer before failure."], end: "hangUntilAborted" },
    );

    const { window } = await openControlledThread(pi, "Start the release inspection");

    const approval = window.getByRole("region", { name: "Agent approval", exact: true });

    await expect(approval).toBeVisible({ timeout: 20_000 });
    await expect(approval.getByRole("heading", { name: "Run command", exact: true })).toBeVisible();
    await expect(approval.locator("pre")).toHaveText(command);

    await desktop.resize(720, 600);
    await expectReachable(approval.getByRole("button", { name: "Deny", exact: true }));

    await expectReachable(approval.getByRole("button", { name: "Allow once", exact: true }));

    await desktop.screenshot(test.info().outputPath("thread-subagent-pending-approval.png"));

    await desktop.resize(1280, 900, 2);
    await expectReachable(approval.getByRole("button", { name: "Deny", exact: true }));
    await expectReachable(approval.getByRole("button", { name: "Allow once", exact: true }));

    await desktop.screenshot(test.info().outputPath("thread-subagent-approval-200-percent.png"));

    await approval.getByRole("button", { name: "Allow once", exact: true }).click();

    const row = (await openSubagents(window)).first();
    const activity = subagentPanel(window);

    await expect(row).toContainText("In progress");
    await expect(row).toContainText(task);

    await row.getByRole("button").click();

    await expect(activity.getByText("before-close", { exact: true })).toBeVisible();
    await expect(activity.getByText(task, { exact: true }).last()).toBeVisible();
    await expect(
      activity.getByText("Tools: Read, Grep, Glob, Bash, Edit, Write", { exact: true }),
    ).toBeVisible();

    const missionRoute = await window.evaluate(() => location.hash);

    for (const theme of ["Light", "Dark"]) {
      await desktop.resize(1280, 900);
      await openMoreLink(window, "Settings");
      await window.getByRole("link", { name: "Appearance", exact: true }).click();
      await window
        .getByRole("group", { name: "Color theme" })
        .getByRole("button", { name: theme, exact: true })
        .click();

      await window.evaluate((route) => {
        location.hash = route;
      }, missionRoute);

      await openMissionTool(window, "Activity");

      await expect(activity.getByText("before-close", { exact: true })).toBeVisible();

      await desktop.screenshot(
        test.info().outputPath(`thread-subagent-activity-${theme.toLowerCase()}.png`),
      );

      for (const viewport of [
        { width: 720, height: 600, zoom: 1, name: "narrow" },
        { width: 1280, height: 900, zoom: 2, name: "200-percent" },
      ]) {
        await desktop.resize(viewport.width, viewport.height, viewport.zoom);
        await openMissionTool(window, "Activity");

        await expect(activity.getByText("before-close", { exact: true })).toBeVisible();
        await expect
          .poll(() =>
            window
              .getByRole("region", { name: "Conversation transcript", exact: true })
              .evaluate((element) => element.scrollWidth <= element.clientWidth),
          )
          .toBe(true);

        await desktop.screenshot(
          test
            .info()
            .outputPath(`thread-subagent-activity-${theme.toLowerCase()}-${viewport.name}.png`),
        );

        await closeMissionSidebar(window);
        await expectReachable(window.getByRole("button", { name: "Stop agent", exact: true }));
      }
    }

    await openMissionTool(window, "Activity");
    pi.server.release("closed");
    pi.server.release("reopened");

    await expect(activity).toContainText("Completed");
    await expect(
      activity.getByText("before-close while-closed after-reopen gated-done", { exact: true }),
    ).toBeVisible();

    await expect(
      window.getByRole("status").filter({ hasText: /^Response complete$/ }),
    ).toBeVisible();

    await window.reload();
    await openSubagents(window);

    await expect(row).toContainText("Completed");

    await row.getByRole("button").click();

    await expect(
      activity.getByText("before-close while-closed after-reopen gated-done", { exact: true }),
    ).toBeVisible();

    await closeMissionSidebar(window);
    await window.getByLabel("Message", { exact: true }).fill("Start the review");

    await window.getByRole("button", { name: "Send message", exact: true }).click();

    await expect(approval.locator("pre")).toHaveText(stoppedCommand);

    await expectReachable(approval.getByRole("button", { name: "Allow once", exact: true }));

    await approval.getByRole("button", { name: "Allow once", exact: true }).click();

    const stoppedRow = (await openSubagents(window)).filter({ hasText: stoppedTask });

    await backToActivity(window);

    await expect(stoppedRow).toContainText("In progress");

    await stoppedRow.getByRole("button").click();

    await expect(
      activity.getByText("Child partial answer before failure.", { exact: true }),
    ).toBeVisible();

    await desktop.resize(1280, 900, 2);
    await closeMissionSidebar(window);
    const stop = window.getByRole("button", { name: "Stop agent", exact: true });
    await expectReachable(stop);
    await desktop.screenshot(test.info().outputPath("thread-stoppable-200-percent.png"));
    await stop.focus();
    await stop.press("Enter");

    await expect(window.getByRole("status").filter({ hasText: /^Agent stopped$/ })).toBeVisible();

    await openMissionTool(window, "Activity");

    await expect(activity).toContainText("Stopped");
    await expect(
      activity.getByText("Child partial answer before failure.", { exact: true }),
    ).toBeVisible();

    await desktop.screenshot(test.info().outputPath("thread-subagent-stopped-200-percent.png"));

    await window.reload();
    await openSubagents(window);

    await expect(stoppedRow).toContainText("Stopped");

    await stoppedRow.getByRole("button").click();

    await expect(
      activity.getByText("Child partial answer before failure.", { exact: true }),
    ).toBeVisible();

    await closeMissionSidebar(window);
    await window.getByLabel("Message", { exact: true }).fill("Continue after stopping.");
    const send = window.getByRole("button", { name: "Send message", exact: true });
    await expectReachable(send);
    await send.click();

    await expect(
      window.getByRole("article", { name: "Pi message", exact: true }).last(),
    ).toContainText("Fixture resumed reply.");

    await openMissionTool(window, "Activity");

    await expect(activity).toContainText("Stopped");
  });
});

test("a failed sub-agent keeps its partial output and exact error after parent completion and replay, never claiming Completed", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    const task = "Inspect the failing module";
    const failure = failAfterPartial(
      ["Child partial answer before failure.", { hold: "child-error" }],
      "Controlled sub-agent failure",
    );

    scriptSubagent(pi, "Start the failure inspection", task);
    pi.server.script(subagentPrompt(task), (_request, step) =>
      step === 0
        ? { toolCall: { name: "bash", arguments: { command: "printf inspect" } } }
        : failure.turn,
    );

    const { window } = await openControlledThread(pi, "Start the failure inspection");

    const approval = window.getByRole("region", { name: "Agent approval", exact: true });
    await approval.getByRole("button", { name: "Allow once", exact: true }).click();
    const row = (await openSubagents(window)).first();
    const activity = subagentPanel(window);

    await expect(row).toContainText("In progress");

    await row.getByRole("button").click();

    await expect(
      activity.getByText("Child partial answer before failure.", { exact: true }),
    ).toBeVisible();

    pi.server.release("child-error");

    await expect(activity).toContainText("Failed");
    await expect(activity).not.toContainText("Completed");
    await expect(
      window.getByRole("status").filter({ hasText: /^Response complete$/ }),
    ).toBeVisible();

    const technical = activity.getByRole("region", {
      name: "Sub-agent error details",
      exact: true,
    });

    await expect(technical).not.toBeVisible();

    await activity.getByText("Error details", { exact: true }).click();

    expect(await technical.textContent()).toBe(failure.shown);
    await expect(
      activity.getByText("Child partial answer before failure.", { exact: true }),
    ).toBeVisible();

    await desktop.screenshot(test.info().outputPath("thread-subagent-failed.png"));

    await window.reload();
    await openSubagents(window);

    await expect(row).toContainText("Failed");

    await row.getByRole("button").click();

    await expect(
      activity.getByText("Child partial answer before failure.", { exact: true }),
    ).toBeVisible();

    await activity.getByText("Error details", { exact: true }).click();

    expect(await technical.textContent()).toBe(failure.shown);
  });
});

test("Chef questions reject blank answers with focus, deliver selected and custom answers, and durably recover after denial", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    pi.server.script("fixture:questions", (request, step) => {
      if (step > 0) {
        const result = lastToolResult(request) ?? "";
        const answer = /"Which fixture option\?"="([^"]*)"/.exec(result)?.[1];

        return {
          text: answer === undefined ? "Fixture approval denied." : `Fixture answer: ${answer}`,
        };
      }

      return {
        toolCall: {
          name: "ask_user_question",
          arguments: {
            questions: [
              {
                question: "Which fixture option?",
                multiSelect: false,
                options: [
                  { label: "Alpha", description: "First option" },
                  { label: "Beta", description: "Second option" },
                ],
              },
            ],
          },
        },
      };
    });

    const { window } = await openControlledThread(pi, "fixture:questions");

    const approval = window.getByRole("region", { name: "Agent approval", exact: true });
    const option = approval.getByRole("group", { name: "Which fixture option?", exact: true });
    const sendAnswers = approval.getByRole("button", { name: "Send answers", exact: true });
    const reply = window.getByRole("article", { name: "Pi message", exact: true });

    await expect(option).toBeVisible();

    await option.getByLabel("Other answer", { exact: true }).fill("   ");
    await sendAnswers.click();

    await expect(approval.getByRole("alert")).toHaveText(
      "Answer each question before continuing, or deny this request.",
    );

    await expect(option.getByRole("radio", { name: /^Alpha/ })).toBeFocused();

    await option.getByRole("radio", { name: /^Beta/ }).check();
    await sendAnswers.click();

    await expect(reply.getByText("Fixture answer: Beta", { exact: true })).toBeVisible();
    await expect(approval).toHaveCount(0);

    await window.getByLabel("Message", { exact: true }).fill("fixture:questions");
    await window.getByRole("button", { name: "Send message", exact: true }).click();

    await expect(option).toBeVisible();

    await option.getByRole("radio", { name: /^Alpha/ }).check();
    await option.getByLabel("Other answer", { exact: true }).fill("Gamma");
    await desktop.resize(1280, 900, 2);
    await expectReachable(option.getByLabel("Other answer", { exact: true }));
    await expectReachable(approval.getByRole("button", { name: "Deny", exact: true }));
    await expectReachable(sendAnswers);
    await desktop.screenshot(test.info().outputPath("thread-chef-questions-200-percent.png"));
    await sendAnswers.press("Enter");

    await expect(reply.last().getByText("Fixture answer: Gamma", { exact: true })).toBeVisible();

    await window.getByLabel("Message", { exact: true }).fill("fixture:questions");
    await window.getByRole("button", { name: "Send message", exact: true }).click();

    await expect(option).toBeVisible();

    await approval.getByRole("button", { name: "Deny", exact: true }).click();

    await expect(reply.last().getByText("Fixture approval denied.", { exact: true })).toBeVisible();
    await expect(approval).toHaveCount(0);

    const snapshot = await window.evaluate(() =>
      globalThis.window.chef.request({ type: "snapshot" }),
    );

    if (snapshot.type !== "snapshot") throw new Error("Expected durable question Mission");
    const mission = snapshot.snapshot.missions[0];

    if (!mission) throw new Error("Expected question Mission");
    const history = await window.evaluate(
      (missionId) => globalThis.window.chef.request({ type: "thread", missionId, after: 0 }),
      mission.id,
    );

    if (history.type !== "thread-state") throw new Error("Expected durable decisions");

    expect(
      history.events
        .filter((event) => event.type === "approval-resolved")
        .map((event) => event.decision),
    ).toEqual(["allow", "allow", "deny"]);

    await window.reload();

    await expect(approval).toHaveCount(0);
    await expect(reply.getByText("Fixture answer: Beta", { exact: true })).toBeVisible();
    await expect(reply.getByText("Fixture answer: Gamma", { exact: true })).toBeVisible();
    await expect(reply.getByText("Fixture approval denied.", { exact: true })).toBeVisible();

    await window
      .getByLabel("Message", { exact: true })
      .fill("Continue after denying the question.");

    await window.getByRole("button", { name: "Send message", exact: true }).click();

    await expect(reply.last().getByText("Fixture resumed reply.", { exact: true })).toBeVisible();
  });
});

for (const scenario of [
  { motion: "no-preference", outcome: "complete" },
  { motion: "reduce", outcome: "complete" },
  { motion: "no-preference", outcome: "error" },
  { motion: "no-preference", outcome: "cancel" },
] as const) {
  test(`streamed Markdown preserves the reader and received tail: ${scenario.motion}, ${scenario.outcome}`, async () => {
    test.setTimeout(120_000);
    await withPiDesktop(async (desktop, pi) => {
      const chunks = [
        { hold: "reveal-start" },
        "## A response in progress\n\n[Read the guide](https://example.invalid/guide)\n\n" +
          "The first paragraph stays readable while the next part arrives.\n\nA second **stream",
        { hold: "reveal-next" },
        "ed paragraph** arrives.\n\nEntities &amp; escapes \\*literal\\* and café \u{1f469}\u{1f3fd}\u200d\u{1f4bb} remain intact.\n\n" +
          '```ts\nconst answer = "ready";\n',
        { hold: "reveal-finish" },
        "return answer;\n```\n\nThe final received sentence must remain readable.",
      ];

      pi.server.script("fixture:reveal-gated", () =>
        scenario.outcome === "error"
          ? failAfterPartial(chunks, "Controlled reveal failure").turn
          : { chunks, end: scenario.outcome === "cancel" ? "hangUntilAborted" : "finish" },
      );

      const { window } = await openControlledThread(pi, "fixture:reveal-gated");

      await window.emulateMedia({ reducedMotion: scenario.motion });

      const reply = window.getByRole("article", { name: "Pi message", exact: true });
      const stop = window.getByRole("button", { name: "Stop agent", exact: true });
      const guide = reply.getByRole("link", { name: "Read the guide", exact: true });
      pi.server.release("reveal-start");

      await expect(guide).toBeVisible();
      await expect(reply).toContainText("The first paragraph stays readable");
      await expect(stop).toBeEnabled();

      await guide.focus();
      await guide.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const selection = globalThis.window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      });

      pi.server.release("reveal-next");

      await expect(reply).toContainText("A second streamed paragraph arrives.");
      await expect(reply).toContainText(
        "Entities & escapes *literal* and café \u{1f469}\u{1f3fd}\u200d\u{1f4bb} remain intact.",
      );

      await expect(reply.locator("pre code")).toHaveText('const answer = "ready";', {
        useInnerText: true,
      });

      await expect(stop).toBeEnabled();
      await expect(guide).toBeFocused();
      expect(await window.evaluate(() => globalThis.window.getSelection()?.toString())).toBe(
        "Read the guide",
      );

      await desktop.screenshot(
        test.info().outputPath(`thread-streamed-partial-${scenario.motion}.png`),
      );

      pi.server.release("reveal-finish");

      if (scenario.outcome === "cancel") {
        await expect(reply).toContainText("The final received sentence must remain readable.");

        await stop.click();

        await expect(
          window.getByRole("status").filter({ hasText: /^Agent stopped$/ }),
        ).toBeVisible();
      } else if (scenario.outcome === "error") {
        await expect(
          window.getByRole("heading", { name: "Response failed", exact: true }),
        ).toBeVisible();
      } else {
        await expect(
          window.getByRole("status").filter({ hasText: /^Response complete$/ }),
        ).toBeVisible();
      }

      expect(await reply.textContent()).toContain(
        "The final received sentence must remain readable.",
      );

      await expect
        .poll(() => reply.locator("pre code").innerText())
        .toBe('const answer = "ready";\nreturn answer;');

      await expect(stop).toHaveCount(0);

      await desktop.screenshot(
        test.info().outputPath(`thread-streamed-final-${scenario.motion}-${scenario.outcome}.png`),
      );

      await window.reload();

      await expect(reply).toBeVisible();

      expect(await reply.textContent()).toContain(
        "The final received sentence must remain readable.",
      );

      await expect
        .poll(() => reply.locator("pre code").innerText())
        .toBe('const answer = "ready";\nreturn answer;');
    });
  });
}

test("primary SDK tools start after preparation, keep collapsed-message navigation reachable, and replay real results once per Run", async () => {
  test.skip(process.platform === "win32", "Runs real POSIX shell commands");
  test.setTimeout(180_000);
  await withPiDesktop(async (desktop, pi) => {
    const repository = path.join(desktop.directory, "workspace");
    const resultGate = path.join(desktop.directory, "primary-result");

    await commitRepository(repository, {
      "src/main.ts": "export const projectConversation = 'Private tool result';\n",
    });

    pi.server.script(
      "fixture:primary-tools",
      steps(
        {
          chunks: [{ hold: "primary-start" }],
          toolCall: {
            name: "bash",
            arguments: {
              command: `until [ -e '${resultGate}' ]; do sleep 0.05; done; cat src/main.ts`,
            },
          },
        },
        {
          toolCalls: [
            { name: "bash", arguments: { command: "grep -rn projectConversation src" } },
            { name: "bash", arguments: { command: "echo bun run typecheck" } },
            {
              name: "edit",
              arguments: {
                path: "src/main.ts",
                edits: [{ oldText: "private-source-not-for-activity", newText: "updated" }],
              },
            },
            {
              name: "read",
              arguments: {
                path: "src/main.ts",
                private_token: "private-argument-not-for-activity",
              },
            },
          ],
        },
        {
          chunks: [
            { hold: "primary-answer" },
            "The primary response arrived after the tool results.",
          ],
        },
      ),
    );

    pi.server.script(
      "fixture:primary-cancel",
      steps({ toolCall: { name: "bash", arguments: { command: "sleep 3600" } } }),
    );

    const { window } = await openControlledThread(pi, "fixture:primary-tools", {
      sources: [{ type: "local", path: repository }],
      approvalMode: "auto",
    });

    const activity = window.getByRole("region", { name: "Agent activity", exact: true });
    const transcript = window.getByRole("region", { name: "Conversation transcript", exact: true });
    const proof = (name: string) =>
      path.join(process.env.CHEF_CHAT_PROOF_DIR ?? test.info().outputDir, name);

    const composer = window.getByRole("form", { name: "Send message", exact: true });
    const runStatus = window
      .getByRole("status")
      .filter({ hasText: /^(Preparing project context…|Agent responding…)$/ });

    const stop = window.getByRole("button", { name: "Stop agent", exact: true });

    await expect(stop).toHaveCount(1);

    await expect(stop).toBeEnabled();
    await expect(runStatus).toHaveCount(1);
    await expect(runStatus).toBeVisible();
    await expect(transcript.getByRole("log")).toHaveAttribute("aria-busy", "true");
    await expect(activity.getByRole("button", { name: "Thinking", exact: true })).toBeVisible();
    await expect(activity.getByRole("status")).toHaveText(/ is working$/);
    await expect(
      window.getByText("The primary response arrived after the tool results.", { exact: true }),
    ).toHaveCount(0);

    pi.server.release("primary-start");

    await expect(activity.getByRole("status")).toHaveText(/ is working: Running a command$/);
    await expect(activity.getByRole("button", { name: /^Thought for / })).toHaveCount(0);

    await unfoldThinking(activity);

    await expect(activity.getByRole("listitem")).toHaveCount(1);
    await expect(activity.getByRole("listitem")).toContainText("Running a command");
    await expect(activity.getByRole("listitem")).toContainText("cat src/main.ts");

    await expect(activity.getByText("Completed", { exact: true })).toHaveCount(0);

    await window.reload();

    await expect(activity).toBeVisible();

    await unfoldThinking(activity);

    await expect(activity.getByRole("listitem")).toHaveCount(1);
    await expect(activity.getByRole("listitem")).toContainText("Running");

    await desktop.screenshot(proof("primary-tool-running-before-answer.png"));

    await writeFile(resultGate, "");

    const edit = activity.getByRole("listitem").filter({ hasText: "Editing main.ts" });

    const worked = activity.getByRole("button", {
      name: /^Ran 3 commands, edited 1 file, read 1 file\s*1 failed$/,
    });

    await expect(worked).toBeVisible();

    await desktop.screenshot(proof("primary-tools-live.png"));

    const missionRoute = await window.evaluate(() => location.hash);
    await openMoreLink(window, "Settings");
    await window.getByRole("link", { name: "Appearance", exact: true }).click();
    await window
      .getByRole("group", { name: "Color theme" })
      .getByRole("button", { name: "Dark", exact: true })
      .click();

    await window.evaluate((route) => {
      location.hash = route;
    }, missionRoute);

    await expect(activity).toBeVisible();

    await unfoldThinking(activity);

    for (const viewport of [
      { width: 720, height: 600, zoom: 1, name: "narrow" },
      { width: 1280, height: 900, zoom: 2, name: "200-percent" },
    ]) {
      await desktop.resize(viewport.width, viewport.height, viewport.zoom);

      await expect(worked).toBeVisible();

      await expect
        .poll(() =>
          activity.evaluate((element) => ({
            page: document.documentElement.scrollWidth <= innerWidth,
            activity: element.scrollWidth <= element.clientWidth,
          })),
        )
        .toEqual({ page: true, activity: true });

      await desktop.screenshot(proof(`primary-tools-dark-${viewport.name}.png`));
    }

    await desktop.resize(1280, 900);

    await expect(
      window.getByText("The primary response arrived after the tool results.", { exact: true }),
    ).toHaveCount(0);

    await desktop.screenshot(proof("primary-tool-error-before-answer.png"));
    await activity.getByRole("button", { name: "Thinking", exact: true }).click();
    pi.server.release("primary-answer");
    const summary = activity.first().getByRole("button", { name: /^Thought for / });

    await expect(summary).toHaveAttribute("aria-expanded", "false");
    await expect(
      window.getByRole("article", { name: "Pi message", exact: true }).last(),
    ).toContainText("The primary response arrived after the tool results.");

    const pane = window.getByRole("region", { name: "Mission conversation", exact: true });
    const rail = pane.getByRole("navigation", { name: "Message navigation", exact: true });
    const firstMessage = rail.getByRole("button", {
      name: "Go to user message 1 of 2",
      exact: true,
    });

    const latestMessage = rail.getByRole("button", {
      name: "Go to assistant message 2 of 2",
      exact: true,
    });

    const draft = composer.getByLabel("Message", { exact: true });
    const send = composer.getByRole("button", { name: "Send message", exact: true });
    const jump = pane.getByRole("button", { name: "Jump to latest", exact: true });
    const userMessage = transcript.getByRole("article", { name: "You message", exact: true });
    const reply = transcript.getByRole("article", { name: "Pi message", exact: true });

    await expect
      .poll(() => transcript.evaluate((element) => element.scrollHeight - element.clientHeight))
      .toBeLessThan(2);

    await firstMessage.focus();
    await firstMessage.press("Space");

    await expect(firstMessage).toBeFocused();
    await expect(userMessage).toBeInViewport();
    await expect(reply).toBeInViewport();
    await expect(jump).toHaveCount(0);

    await firstMessage.press("Tab");

    await expect(latestMessage).toBeFocused();

    await latestMessage.press("Enter");

    await expect(reply).toBeInViewport();
    await expect(jump).toHaveCount(0);

    for (const viewport of [
      { width: 720, height: 500, zoom: 1, name: "short-narrow" },
      { width: 1280, height: 900, zoom: 2, name: "200-percent" },
    ]) {
      await desktop.resize(viewport.width, viewport.height, viewport.zoom);
      await expectNoPaneScrollAbove(transcript, pane);
      await expectReachableWithoutScrolling(draft);
      await expectReachableWithoutScrolling(send);
      await expectReachableWithoutScrolling(firstMessage);
      await expectReachableWithoutScrolling(latestMessage);
      await firstMessage.focus();
      await firstMessage.press("Space");

      expect(await transcript.evaluate((element) => element.scrollTop)).toBeLessThan(2);
      await expect(userMessage).toBeInViewport();

      await firstMessage.press("Tab");

      await expect(latestMessage).toBeFocused();

      await latestMessage.press("Enter");

      expect(
        await transcript.evaluate(
          (element) => element.scrollHeight - element.scrollTop - element.clientHeight,
        ),
      ).toBeLessThan(2);

      await expect(reply).toBeInViewport();
      await expect(summary).toHaveAttribute("aria-expanded", "false");
      await expect(jump).toHaveCount(0);

      await desktop.screenshot(proof(`primary-tools-collapsed-rail-${viewport.name}.png`));
    }

    await desktop.resize(960, 700);
    await openMissionTool(window, "Changes");
    await expectNoPaneScrollAbove(transcript, pane);
    await expectReachableWithoutScrolling(draft);
    await expectReachableWithoutScrolling(send);
    await expectReachableWithoutScrolling(latestMessage);
    await latestMessage.focus();
    await latestMessage.press("Enter");

    await expect(summary).toHaveAttribute("aria-expanded", "false");

    await desktop.screenshot(proof("primary-tools-collapsed-thread-changes-side-panel.png"));
    await closeMissionSidebar(window);
    await desktop.resize(1280, 900);

    await summary.focus();
    await summary.press("Enter");
    await worked.press("Enter");

    await expect(activity.getByRole("listitem")).toHaveCount(5);
    await expect(activity.getByText("Read main.ts", { exact: true })).toBeVisible();
    await expect(activity).toContainText("grep -rn projectConversation src");
    await expect(activity).toContainText("echo bun run typecheck");
    await expect(edit).toContainText("Failed");

    await desktop.screenshot(proof("primary-tools-completed-with-error.png"));
    await window.reload();

    await expect(activity).toHaveCount(1);

    await unfoldThinking(activity);

    await expect(activity.getByRole("listitem")).toHaveCount(5);

    await window.getByLabel("Message", { exact: true }).fill("fixture:primary-cancel");
    await window.getByRole("button", { name: "Send message", exact: true }).click();

    await expect(activity).toHaveCount(2);

    const stopped = activity.last();

    await stopped.getByRole("button", { name: "Thinking", exact: true }).click();

    await expect(stopped.getByRole("listitem")).toContainText("sleep 3600");
    await expect(stopped.getByRole("listitem")).toContainText("Running a command");

    await window.getByRole("button", { name: "Stop agent", exact: true }).click();
    const stoppedSummary = stopped.getByRole("button", { name: /^Stopped after / });

    await expect(stoppedSummary).toHaveAttribute("aria-expanded", "true");

    await expect(stopped.getByRole("listitem")).toContainText("Stopped");
    await expect(stopped.getByRole("listitem")).not.toContainText("Completed");

    await desktop.screenshot(proof("primary-tool-stopped.png"));
    await window.reload();

    await expect(activity).toHaveCount(2);
    await expect(summary).toBeVisible();
    await expect(stoppedSummary).toBeVisible();

    await stoppedSummary.click();

    await expect(stopped.getByRole("listitem")).toContainText("Stopped");
    await expect(transcript).toBeVisible();

    await window.getByLabel("Message", { exact: true }).fill("fixture:primary-cancel");
    await window.getByRole("button", { name: "Send message", exact: true }).click();

    await expect(activity).toHaveCount(3);
    await expect(activity.last().getByRole("status")).toHaveText(/ is working: Running a command$/);

    await desktop.close();
    await desktop.stopDaemon();
    const reopened = await desktop.launch();
    await reopened.emulateMedia({ reducedMotion: "reduce" });
    const restored = reopened.getByRole("region", { name: "Agent activity", exact: true });

    await expect(restored).toHaveCount(3);
    await expect(restored.first().getByRole("button", { name: /^Thought for / })).toBeVisible();
    await expect(restored.nth(1).getByRole("button", { name: /^Stopped after / })).toBeVisible();

    await restored
      .last()
      .getByRole("button", { name: /^Interrupted after / })
      .click();

    await expect(restored.last().getByRole("listitem")).toContainText("Interrupted");
    await expect(restored.last().getByRole("listitem")).not.toContainText("Completed");

    await desktop.screenshot(proof("primary-tool-interrupted-after-restart.png"));
  });
});

test("a primary Run folds its narration and tools into one collapsed activity in the order the agent produced them, also after replay", async () => {
  test.skip(process.platform === "win32", "Runs a real POSIX shell command");
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    const repository = path.join(desktop.directory, "workspace");

    await commitRepository(repository, {
      "src/main.ts": "export const bootstrap = () => undefined;\n",
    });

    pi.server.script(
      "fixture:interleaved",
      steps(
        {
          chunks: ["I read the entry point first."],
          toolCall: { name: "read", arguments: { path: "src/main.ts" } },
        },
        {
          chunks: ["Then I search for its callers."],
          toolCall: { name: "bash", arguments: { command: "grep -rn bootstrap src" } },
        },
        { text: "The entry point has one caller." },
      ),
    );

    const { window } = await openControlledThread(pi, "fixture:interleaved", {
      sources: [{ type: "local", path: repository }],
      approvalMode: "auto",
    });

    const log = window
      .getByRole("region", { name: "Conversation transcript", exact: true })
      .getByRole("log");

    const sections = log.locator(
      ':scope > article[data-from="assistant"], :scope > article[data-slot="thinking"]',
    );

    const activity = log.getByRole("region", { name: "Agent activity", exact: true });
    const answers = log.locator('article[data-from="assistant"]');
    const work = [
      "I read the entry point first.",
      "Read main.ts",
      "Then I search for its callers.",
      "grep -rn bootstrap src",
    ];

    for (const reload of [false, true]) {
      if (reload) await window.reload();

      await expect(sections).toHaveCount(1);
      await expect(sections).toContainText("The entry point has one caller.");
      await expect(answers).toHaveCount(1);
      await expect(activity.getByRole("listitem")).toHaveCount(0);

      const summary = activity.getByRole("button", { name: /^Thought for / });

      await expect(summary).toHaveAttribute("aria-expanded", "false");

      await summary.click();

      await expect(activity.getByRole("listitem")).toHaveCount(2);
      await expect(activity).toContainText(
        new RegExp([...work, "The entry point has one caller."].join("[^]*")),
      );
    }

    await desktop.screenshot(
      path.join(process.env.CHEF_CHAT_PROOF_DIR ?? test.info().outputDir, "interleaved.png"),
    );
  });
});

test("an agent's sent messages are bubbles of their own, each holding the thinking that led to it, and its plain text after the last one stays in that thinking, also after replay", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    const repository = path.join(desktop.directory, "workspace");

    await commitRepository(repository, {
      "src/main.ts": "export const bootstrap = () => undefined;\n",
    });

    const script = pi.server.script(
      "fixture:messaging",
      steps(
        {
          toolCall: {
            name: "send_message",
            arguments: { text: "On it: reading the entry point." },
          },
        },
        {
          chunks: ["Reading now."],
          toolCall: { name: "read", arguments: { path: "src/main.ts" } },
        },
        {
          toolCall: {
            name: "send_message",
            arguments: { text: "The entry point exports bootstrap." },
          },
        },
        { text: "I sent the answer." },
      ),
    );

    const { window } = await openControlledThread(pi, "fixture:messaging", {
      sources: [{ type: "local", path: repository }],
      approvalMode: "auto",
    });

    const log = window
      .getByRole("region", { name: "Conversation transcript", exact: true })
      .getByRole("log");

    const sections = log.locator(
      ':scope > article[data-from="assistant"], :scope > article[data-slot="thinking"]',
    );

    for (const reload of [false, true]) {
      if (reload) await window.reload();

      await expect(sections).toHaveCount(2);
      await expect(sections.first()).toContainText("On it: reading the entry point.");
      await expect(sections.first().getByRole("button", { name: /^Thought for / })).toHaveCount(0);
      await expect(sections.last()).toContainText("The entry point exports bootstrap.");
      await expect(log.getByRole("button", { name: /^Thought for / })).toHaveCount(1);
      await expect(log).not.toContainText("I sent the answer.");

      await sections
        .last()
        .getByRole("button", { name: /^Thought for / })
        .click();

      await expect(sections.last()).toContainText(
        /Reading now\.[^]*Read main\.ts[^]*I sent the answer\.[^]*The entry point exports bootstrap\./,
      );

      await expect(log).not.toContainText("send_message");
    }

    const first = script.requests[0]!;
    const prompt = first.messages.at(-1);

    expect(first.tools).toContain("send_message");
    expect(systemText(first)).toContain("send_message is your only way to talk to the user");
    expect(JSON.stringify(prompt)).toContain("Reply to the user only by calling send_message");

    await desktop.screenshot(
      path.join(process.env.CHEF_CHAT_PROOF_DIR ?? test.info().outputDir, "sent-messages.png"),
    );
  });
});

test("messages plain Pi sends back to back read as one burst with no agent name", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    pi.server.script(
      "fixture:burst",
      steps(
        { toolCall: { name: "send_message", arguments: { text: "Short answer: yes." } } },
        {
          toolCall: {
            name: "send_message",
            arguments: { text: "Longer answer: the shelf holds basil and thyme." },
          },
        },
        { text: "" },
      ),
    );

    const { window } = await openControlledThread(pi, "fixture:burst");
    const log = window
      .getByRole("region", { name: "Conversation transcript", exact: true })
      .getByRole("log");

    const replies = log.locator('article[data-from="assistant"]');

    await expect(replies).toHaveCount(2);
    await expect(replies.nth(1)).toContainText("Longer answer");
    await expect(replies.locator('[data-slot="message-author"]')).toHaveCount(0);
    await expect(log.getByText("Chef", { exact: true })).toHaveCount(0);

    await desktop.screenshot(
      path.join(process.env.CHEF_CHAT_PROOF_DIR ?? test.info().outputDir, "sent-burst.png"),
    );
  });
});

test("primary tool approval shows its correlated wait and denial remains a failed result after parent success", async () => {
  test.skip(process.platform === "win32", "Runs a real POSIX shell command");
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    pi.server.script("fixture:primary-approval", (request, step) =>
      step === 0
        ? {
            toolCall: {
              name: "bash",
              arguments: {
                command: "printf approval-check",
                private_token: "private-approval-argument",
              },
            },
          }
        : {
            text: lastToolResult(request)?.includes("denied")
              ? "The requested tool was denied."
              : "The requested tool was allowed.",
          },
    );

    const { window } = await openControlledThread(pi, "fixture:primary-approval");
    const activity = window.getByRole("region", { name: "Agent activity", exact: true });
    const approval = window.getByRole("region", { name: "Agent approval", exact: true });
    const proof = (name: string) =>
      path.join(process.env.CHEF_CHAT_PROOF_DIR ?? test.info().outputDir, name);

    await expect(activity.getByRole("status")).toHaveText("Waiting for your approval");

    await unfoldThinking(activity);

    await expect(activity.getByRole("listitem")).toHaveCount(1);
    await expect(activity.getByRole("listitem")).toContainText("Waiting for your approval");
    await expect(activity.getByRole("listitem")).toContainText("printf approval-check");
    await expect(activity).not.toContainText("private-approval-argument");
    await expect(approval.getByRole("button", { name: "Allow once", exact: true })).toBeVisible();

    await expect(approval.getByRole("button", { name: "Deny", exact: true })).toBeVisible();

    const activitySnapshot = async () => {
      const reply = await window.evaluate(() =>
        globalThis.window.chef.request({ type: "snapshot" }),
      );

      if (reply.type !== "snapshot") throw new Error("Expected a snapshot");

      return reply.snapshot;
    };

    const waiting = await activitySnapshot();

    expect(waiting.activity).toEqual([
      {
        missionId: waiting.lastMissionId,
        threadId: waiting.lastMissionId,
        status: "awaiting-approval",
      },
    ]);

    const sidebarMission = window
      .getByRole("navigation", { name: "Main", exact: true })
      .getByRole("link", {
        name: waiting.missions.find((mission) => mission.id === waiting.lastMissionId)?.name ?? "",
        exact: true,
      });

    await expect(sidebarMission).toHaveAccessibleDescription(/ · Waiting for your approval$/);

    await desktop.resize(1280, 1050);
    await expectReachable(activity.getByRole("status"));
    await expectReachable(activity.getByText("printf approval-check", { exact: true }));
    await desktop.screenshot(proof("primary-tool-awaiting-approval.png"));
    await desktop.resize(720, 800);
    await expectReachable(activity.getByRole("status"));
    await expectReachable(activity.getByText("printf approval-check", { exact: true }));
    await desktop.screenshot(proof("primary-tool-awaiting-approval-narrow.png"));
    await desktop.resize(1280, 1050);
    await window.reload();

    await expect(activity.getByRole("status")).toHaveText("Waiting for your approval");

    await window.evaluate((initial) => {
      const recorded = [initial];
      document.body.dataset.recordedActivity = JSON.stringify(recorded);
      globalThis.window.chef.onSnapshotChange(({ activity }) => {
        if (JSON.stringify(activity) === JSON.stringify(recorded.at(-1))) return;
        recorded.push(activity);
        document.body.dataset.recordedActivity = JSON.stringify(recorded);
      });
    }, waiting.activity);

    await approval.getByRole("button", { name: "Deny", exact: true }).click();
    const summary = activity.getByRole("button", { name: /^Thought for / });

    await expect(summary).toHaveAttribute("aria-expanded", "false");

    await summary.click();

    await expect(activity.getByRole("listitem")).toContainText("Failed");
    await expect(
      window.getByRole("article", { name: "Pi message", exact: true }).last(),
    ).toContainText("The requested tool was denied.");

    await expect
      .poll(async () =>
        JSON.parse((await window.evaluate(() => document.body.dataset.recordedActivity)) ?? "null"),
      )
      .toEqual([
        waiting.activity,
        [
          {
            missionId: waiting.lastMissionId,
            threadId: waiting.lastMissionId,
            status: "running",
          },
        ],
        [],
      ]);

    expect((await activitySnapshot()).activity).toEqual([]);

    await expect(sidebarMission).not.toHaveAccessibleDescription(
      /Waiting for your approval|Agent working|Agent starting/,
    );

    await desktop.screenshot(proof("primary-tool-denied.png"));
    await window.reload();
    await summary.click();

    await expect(activity.getByRole("listitem")).toContainText("Failed");
    await expect(activity.getByRole("listitem")).not.toContainText("Completed");
  });
});

test("always allowing a primary tool remembers the rule and skips the next identical approval", async () => {
  test.skip(process.platform === "win32", "Runs a real POSIX shell command");
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    const repository = path.join(desktop.directory, "projects", "pantry");

    await commitRepository(repository, { "README.md": "Pantry\n" });

    const prompt = "fixture:primary-approval";
    scriptApproval(pi, prompt, "printf approval-check", {
      allowed: "The requested tool was allowed.",
      denied: "The requested tool was denied.",
    });

    const { window } = await openControlledThread(pi, prompt, {
      sources: [{ type: "local", path: repository }],
    });

    const approval = window.getByRole("region", { name: "Agent approval", exact: true });
    const messages = window.getByRole("article", { name: "Pi message", exact: true });
    const proof = (name: string) =>
      path.join(process.env.CHEF_CHAT_PROOF_DIR ?? test.info().outputDir, name);

    await expect(approval.getByRole("heading", { name: "Run command", exact: true })).toBeVisible();
    await expect(approval.locator("pre")).toHaveText("printf approval-check");

    const always = approval.getByRole("button", { name: "Always allow", exact: true });

    await expect(always).toHaveAccessibleDescription(
      "Always allow remembers printf approval-check commands in pantry",
    );

    await expect(approval.getByRole("button", { name: "Allow once", exact: true })).toBeVisible();
    await expect(approval.getByRole("button", { name: "Deny", exact: true })).toBeVisible();
    await expect(window.getByText(/needs your decision before continuing\./)).toHaveCount(0);

    await desktop.screenshot(proof("primary-tool-approval-always-allow.png"));

    await always.click();

    await expect(approval).toHaveCount(0);
    await expect(messages.last()).toContainText("The requested tool was allowed.");

    await window.getByLabel("Message", { exact: true }).fill(prompt);
    await window.getByRole("button", { name: "Send message", exact: true }).click();

    await expect(messages).toHaveCount(2);
    await expect(messages.last()).toContainText("The requested tool was allowed.");
    await expect(approval).toHaveCount(0);
  });
});

test("a sent message shows inline repository and file mentions, attachment chips and an image that opens full size", async () => {
  test.setTimeout(90_000);
  await withPiDesktop(async (desktop, pi) => {
    const repository = path.join(desktop.directory, "projects", "kitchen");

    await commitRepository(repository, { "src/recipe.ts": "export const salt = 1;\n" });

    const { window } = await pi.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    const created = await window.evaluate(
      (source) =>
        globalThis.window.chef.request({
          type: "create-project",
          name: "Kitchen",
          sources: [{ type: "local", path: source }],
        }),
      repository,
    );

    if (created.type !== "project-created") throw new Error("Expected a Project");
    const project = created.snapshot.projects.find((item) => item.id === created.projectId);
    const account = created.snapshot.agentAccounts.find((item) => item.harnessId === "pi");

    if (!project?.repositories[0] || !account) throw new Error("Expected a repository and account");
    const [kitchen] = project.repositories;
    const pixel =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

    const staged = await window.evaluate(
      ([image, notes]) =>
        Promise.all([
          globalThis.window.chef.request({
            type: "stage-attachment",
            name: "plating.png",
            mediaType: "image/png",
            data: image,
          }),
          globalThis.window.chef.request({
            type: "stage-attachment",
            name: "notes.txt",
            mediaType: "text/plain",
            data: notes,
          }),
        ]),
      [pixel, Buffer.from("Less salt\n").toString("base64")] as const,
    );

    const attachmentIds = staged.map((reply) => {
      if (reply.type !== "attachment-staged") throw new Error("Expected a staged attachment");
      return reply.attachment.id;
    });

    const started = await window.evaluate((command) => globalThis.window.chef.request(command), {
      type: "start-mission",
      projectId: project.id,
      agentAccountId: account.id,
      mode: "checkout",
      prompt: "Review the plating in @kitchen and @recipe.ts",
      model: null,
      effort: null,
      approvalMode: "ask",
      context: {
        mentions: [
          { start: 22, end: 30, target: { type: "repository", repositoryId: kitchen.id } },
          {
            start: 35,
            end: 45,
            target: { type: "file", repositoryId: kitchen.id, path: "src/recipe.ts" },
          },
        ],
        attachmentIds,
      },
    } as const);

    if (started.type !== "mission-started") throw new Error("Expected a thread");
    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, started.missionId);

    const message = window.getByRole("article", { name: "You message", exact: true });
    const mentions = message.locator('[data-slot="message-mention"]');
    const attachments = message.getByRole("list", { name: "Attachments", exact: true });

    await expect(message).toContainText("Review the plating in");
    await expect.poll(() => textOutsideMentions(message)).not.toContain("@kitchen");
    await expect(mentions).toHaveCount(2);
    await expect(mentions.nth(0)).toContainText(kitchen.name);
    await expect(mentions.nth(1)).toContainText("recipe.ts");
    await expect(mentions.nth(1)).toContainText("src/recipe.ts");
    await expect(attachments.getByRole("listitem")).toHaveCount(2);

    const notes = attachments.getByRole("listitem").filter({ hasText: "notes.txt" });
    const open = attachments.getByRole("button", { name: "Open image plating.png", exact: true });
    const preview = window.locator('[data-slot="message-attachment-preview"]');

    await expect(notes).toContainText("10 B");
    await expect(open).toBeVisible();
    await expect
      .poll(() => open.locator("img").evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBe(1);

    await open.hover();

    await expect(preview.locator("img")).toBeVisible();

    await desktop.screenshot(test.info().outputPath("sent-attachment-preview.png"));
    await notes.hover();

    await expect(preview).toHaveCount(0);

    await open.focus();
    await window.keyboard.press("Enter");
    const dialog = window.getByRole("dialog", { name: "plating.png", exact: true });

    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("img", { name: "plating.png", exact: true })).toBeVisible();

    await window.keyboard.press("Escape");

    await expect(dialog).toHaveCount(0);
    await expect(open).toBeFocused();

    await open.click();

    await expect(dialog).toBeVisible();

    await dialog.getByRole("button", { name: "Close", exact: true }).click();

    await expect(dialog).toHaveCount(0);
  });
});

test("the follow-up composer sends inline repository, file and skill mentions with an image and clears them", async () => {
  test.setTimeout(90_000);
  await withPiDesktop(async (desktop, pi) => {
    const repository = path.join(desktop.directory, "projects", "kitchen");

    const skill = path.join(desktop.dataDirectory, "skills", ".agents", "skills", "better-ui");

    await commitRepository(repository, { "src/recipe.ts": "export const salt = 1;\n" });
    await mkdir(skill, { recursive: true });
    await writeFile(
      path.join(skill, "SKILL.md"),
      "---\nname: better-ui\ndescription: Polish UI details\n---\nCheck spacing twice.\n",
    );

    const { window } = await pi.launch();

    const created = await window.evaluate(
      (source) =>
        globalThis.window.chef.request({
          type: "create-project",
          name: "Kitchen",
          sources: [{ type: "local", path: source }],
        }),
      repository,
    );

    if (created.type !== "project-created") throw new Error("Expected a Project");
    const kitchen = created.snapshot.projects.find((item) => item.id === created.projectId)
      ?.repositories[0];

    const account = created.snapshot.agentAccounts.find((item) => item.harnessId === "pi");

    if (!kitchen || !account) throw new Error("Expected a repository and account");
    const started = await window.evaluate((command) => globalThis.window.chef.request(command), {
      type: "start-mission",
      projectId: created.projectId,
      agentAccountId: account.id,
      mode: "checkout",
      prompt: "Taste the dish in @kitchen",
      model: null,
      effort: null,
      approvalMode: "ask",
      context: {
        mentions: [
          { start: 18, end: 26, target: { type: "repository", repositoryId: kitchen.id } },
        ],
        attachmentIds: [],
      },
    } as const);

    if (started.type !== "mission-started") throw new Error("Expected a thread");
    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, started.missionId);

    const form = window.getByRole("form", { name: "Send message", exact: true });
    const draft = form.getByLabel("Message", { exact: true });
    const menu = window.getByRole("listbox", { name: "Context suggestions", exact: true });
    const mention = (name: string) =>
      draft.locator('[data-slot="composer-mention"]').filter({ hasText: name });

    await expect(form.getByRole("button", { name: "Send message", exact: true })).toBeEnabled();

    await draft.click();
    await draft.pressSequentially("Season it @kit");
    await menu.getByRole("option", { name: /^kitchen/ }).click();

    await expect(mention("kitchen")).toBeVisible();
    await expect.poll(() => textOutsideMentions(draft)).not.toContain("@kit");

    await draft.pressSequentially("with @recipe");
    const file = menu
      .getByRole("group", { name: "Files", exact: true })
      .getByRole("option", { name: /kitchen\/src\/recipe\.ts/ });

    await expect(file).toBeVisible();

    await draft.press("Enter");

    await expect(mention("recipe.ts")).toBeVisible();
    await expect.poll(() => textOutsideMentions(draft)).not.toContain("@recipe");

    await draft.pressSequentially("in red /better");
    const skills = window.getByRole("listbox", {
      name: "Skills, connectors and actions",
      exact: true,
    });

    await expect(skills.getByRole("option", { name: /^better-ui/ })).toBeVisible();

    await draft.press("Enter");

    await expect(mention("better-ui")).toBeVisible();
    await expect(draft).not.toContainText("/better");
    await expect(skills).toHaveCount(0);

    await form.locator('input[type="file"]').setInputFiles({
      name: "plating.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
        "base64",
      ),
    });

    const image = mention("plating.png");

    await expect(image).toBeVisible();
    await expect(image).not.toContainText("Attaching");

    await desktop.screenshot(test.info().outputPath("follow-up-inline-mentions.png"));

    await mention("plating.png").click();
    const attached = window.getByRole("dialog", { name: "plating.png", exact: true });

    await expect(attached.getByRole("img", { name: "plating.png", exact: true })).toBeVisible();

    await window.keyboard.press("Escape");

    await expect(attached).toHaveCount(0);

    await mention("recipe.ts").click();
    const opened = window.getByRole("region", { name: "File src/recipe.ts", exact: true });

    await expect(opened).toContainText("export const salt = 1;");

    await opened.getByRole("button", { name: "Close file", exact: true }).click();

    await expect(opened).toHaveCount(0);

    await draft.press("Enter");

    const sent = window.getByRole("article", { name: "You message", exact: true }).nth(1);
    const sentMentions = sent.locator('[data-slot="message-mention"]');
    const inlineAttachments = sent.locator('p [data-slot="message-attachment"]');
    const tray = sent.getByRole("list", { name: "Attachments", exact: true });

    await expect(sent).toContainText("Season it");
    await expect.poll(() => textOutsideMentions(sent)).not.toContain("@kit");
    await expect(sentMentions).toHaveCount(3);
    await expect(sentMentions.nth(0)).toContainText("kitchen");
    await expect(sentMentions.nth(1)).toContainText("src/recipe.ts");
    await expect(sentMentions.nth(2)).toContainText("better-ui");
    await expect(inlineAttachments).toHaveCount(1);
    await expect(inlineAttachments).toContainText("plating.png");
    await expect(tray.getByRole("listitem")).toHaveCount(1);
    await expect(tray).toContainText("plating.png");
    await expect(inlineAttachments).toHaveAccessibleName("Open image plating.png");

    await inlineAttachments.click();

    const preview = window.getByRole("dialog", { name: "plating.png", exact: true });

    await expect(preview.getByRole("img", { name: "plating.png", exact: true })).toBeVisible();

    await window.keyboard.press("Escape");

    await expect(draft).toHaveText("");
    await expect(mention("plating.png")).toHaveCount(0);
  });
});

test("@ also finds projects, missions and skills, and the agent receives each one", async () => {
  test.setTimeout(90_000);
  await withPiDesktop(async (desktop, pi) => {
    const { window } = await pi.launch();
    const create = async (name: string) => {
      const created = await window.evaluate(
        (projectName) =>
          globalThis.window.chef.request({
            type: "create-project",
            name: projectName,
            sources: [],
          }),
        name,
      );

      if (created.type !== "project-created") throw new Error("Expected a Project");

      return created;
    };

    await create("Wine cellar");
    const kitchen = await create("Kitchen");
    const account = kitchen.snapshot.agentAccounts.find((item) => item.harnessId === "pi");

    if (!account) throw new Error("Expected an account");
    const start = async (prompt: string) => {
      const started = await window.evaluate((command) => globalThis.window.chef.request(command), {
        type: "start-mission",
        projectId: kitchen.projectId,
        agentAccountId: account.id,
        mode: "checkout",
        prompt,
        model: null,
        effort: null,
        approvalMode: "ask",
        context: { mentions: [], attachmentIds: [] },
      } as const);

      if (started.type !== "mission-started") throw new Error("Expected a mission");

      return started.missionId;
    };

    const earlier = await start("Taste the soup base");
    const current = await start("Plan the menu");

    await window.evaluate(
      (missionId) =>
        globalThis.window.chef.request({ type: "rename-mission", missionId, name: "Soup tasting" }),
      earlier,
    );

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, current);

    await expect(
      window.getByRole("article", { name: "Pi message", exact: true }).first(),
    ).toContainText("Fixture streamed reply.");

    const form = window.getByRole("form", { name: "Send message", exact: true });
    const draft = form.getByLabel("Message", { exact: true });
    const menu = window.getByRole("listbox", { name: "Context suggestions", exact: true });
    const option = (group: string, name: RegExp) =>
      menu.getByRole("group", { name: group, exact: true }).getByRole("option", { name });

    await expect(form.getByRole("button", { name: "Send message", exact: true })).toBeEnabled();

    await draft.click();
    await draft.pressSequentially("Pair @");

    await expect(option("Projects", /^Wine cellar/)).toBeVisible();
    await expect(option("Projects", /^Kitchen/)).toHaveCount(0);
    await expect(
      window.getByText("Keep typing to find issues and pull requests").first(),
    ).toBeVisible();

    await desktop.screenshot(test.info().outputPath("mention-everything.png"));
    await draft.pressSequentially("cellar");
    await option("Projects", /^Wine cellar/).click();
    await draft.pressSequentially("with @soup");
    await option("Missions", /^Soup tasting/).click();
    await draft.pressSequentially("using @manage-ag");
    await option("Skills", /^manage-agents/).click();

    await desktop.screenshot(test.info().outputPath("mentioned-everything.png"));
    await draft.press("Enter");

    const sent = window
      .getByRole("article", { name: "You message", exact: true })
      .nth(1)
      .locator('[data-slot="message-mention"]');

    await expect(sent).toHaveCount(3);
    await expect(sent.nth(0)).toHaveAttribute("data-kind", "project");
    await expect(sent.nth(0)).toContainText("Wine cellar");
    await expect(sent.nth(1)).toHaveAttribute("data-kind", "mission");
    await expect(sent.nth(2)).toHaveAttribute("data-kind", "skill");

    const received = () =>
      pi.server
        .conversationRequests()
        .map(lastUserText)
        .findLast((item) => item.includes("Pair @Wine cellar")) ?? "";

    await expect.poll(received).toContain('means the Chef Project "Wine cellar"');

    expect(received()).toContain('means the other Chef Mission "Soup tasting"');
    expect(received()).toContain('means the skill "manage-agents"');
  });
});

test("the composer mentions a folder with @ and another Mission with #, and the agent receives both", async () => {
  test.setTimeout(90_000);
  await withPiDesktop(async (desktop, pi) => {
    const repository = path.join(desktop.directory, "projects", "kitchen");

    await commitRepository(repository, { "packages/ui/button.ts": "export {};\n" });

    const { window } = await pi.launch();

    const created = await window.evaluate(
      (source) =>
        globalThis.window.chef.request({
          type: "create-project",
          name: "Kitchen",
          sources: [{ type: "local", path: source }],
        }),
      repository,
    );

    if (created.type !== "project-created") throw new Error("Expected a Project");
    const account = created.snapshot.agentAccounts.find((item) => item.harnessId === "pi");

    if (!account) throw new Error("Expected an account");
    const start = (prompt: string) =>
      window.evaluate((command) => globalThis.window.chef.request(command), {
        type: "start-mission",
        projectId: created.projectId,
        agentAccountId: account.id,
        mode: "checkout",
        prompt,
        model: null,
        effort: null,
        approvalMode: "ask",
        context: { mentions: [], attachmentIds: [] },
      } as const);

    const earlier = await start("Taste the soup base");

    if (earlier.type !== "mission-started") throw new Error("Expected a thread");
    const current = await start("Plan the menu");

    if (current.type !== "mission-started") throw new Error("Expected a thread");
    await window.evaluate(
      (missionId) =>
        globalThis.window.chef.request({ type: "rename-mission", missionId, name: "Soup tasting" }),
      earlier.missionId,
    );

    for (const missionId of [earlier.missionId, current.missionId]) {
      await window.evaluate((id) => {
        location.hash = `/missions/${id}`;
      }, missionId);

      await expect(
        window.getByRole("article", { name: "Pi message", exact: true }).first(),
      ).toContainText("Fixture streamed reply.");
    }

    const form = window.getByRole("form", { name: "Send message", exact: true });
    const draft = form.getByLabel("Message", { exact: true });
    const mention = (kind: string) =>
      draft.locator(`[data-slot="composer-mention"][data-kind="${kind}"]`);

    await expect(form.getByRole("button", { name: "Send message", exact: true })).toBeEnabled();
    await expect(
      window.getByRole("article", { name: "You message", exact: true }).first(),
    ).toContainText("Plan the menu");

    await draft.click();
    await draft.pressSequentially("Restyle @packages/ui");
    await window
      .getByRole("listbox", { name: "Context suggestions", exact: true })
      .getByRole("group", { name: "Folders", exact: true })
      .getByRole("option", { name: /kitchen\/packages\/ui$/ })
      .click();

    await expect(mention("folder")).toContainText("ui");
    await expect.poll(() => textOutsideMentions(draft)).not.toContain("@packages");

    await draft.pressSequentially("like #soup");
    const missions = window.getByRole("listbox", { name: "Issues and missions", exact: true });

    await expect(missions.getByRole("option")).toHaveCount(1);
    await expect(missions.getByRole("option", { name: /^Soup tasting/ })).toBeVisible();

    await draft.press("Enter");

    await expect(mention("mission")).toContainText("Soup tasting");
    await expect(draft).not.toContainText("#soup");

    await draft.pressSequentially("#plan");

    await expect(missions).toHaveCount(0);

    for (let index = 0; index < "#plan".length; index += 1) await draft.press("Backspace");

    await desktop.screenshot(test.info().outputPath("folder-and-mission-mentions.png"));

    await mention("mission").getByText("Soup tasting").click();

    await expect.poll(() => new URL(window.url()).hash).toBe(`#/missions/${earlier.missionId}`);

    await window
      .getByRole("tablist", { name: "Open pages", exact: true })
      .getByRole("tab", { selected: false })
      .last()
      .click();

    await expect.poll(() => new URL(window.url()).hash).toBe(`#/missions/${current.missionId}`);

    await draft.focus();
    await draft.press("Enter");

    const sent = window.getByRole("article", { name: "You message", exact: true }).nth(1);
    const sentMentions = sent.locator('[data-slot="message-mention"]');

    await expect(sentMentions).toHaveCount(2);
    await expect(sentMentions.nth(0)).toHaveAttribute("data-kind", "folder");
    await expect(sentMentions.nth(1)).toHaveAttribute("data-kind", "mission");
    await expect(sentMentions.nth(1)).toContainText("Soup tasting");

    const prompts = () => pi.server.conversationRequests().map(lastUserText);

    await expect.poll(() => prompts().some((item) => item.includes("Restyle"))).toBe(true);

    const prompt = prompts().findLast((item) => item.includes("Restyle"))!;

    expect(prompt).toMatch(
      /- "@ui" means the folder \S+\/kitchen\/packages\/ui \(Repository kitchen\)/,
    );

    const transcript =
      /- "#Soup tasting" means the other Chef Mission "Soup tasting"; its conversation so far is in (\S+\.md)/.exec(
        prompt,
      )?.[1];

    expect(transcript).toBeDefined();

    const recorded = await readFile(transcript!, "utf8");

    expect(recorded).toContain("Taste the soup base");
    expect(recorded).toContain("Fixture streamed reply.");
    expect(recorded).not.toContain("Plan the menu");
  });
});
