import { execFileSync } from "node:child_process";
import { mkdir, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { expect, test, type Locator, type Page } from "@playwright/test";

import { installClaudeFixture } from "./claude-fixture";
import {
  expectNoPaneScrollAbove,
  expectReachableWithoutScrolling,
  withDesktop,
} from "./desktop-fixture";

type Desktop = Parameters<Parameters<typeof withDesktop>[0]>[0];

async function openControlledConversation(
  desktop: Desktop,
  prompt: string,
  environment: Record<string, string> = {},
  sources: Array<{ type: "local"; path: string }> = [],
) {
  const fixture = await installClaudeFixture(desktop.directory);
  await symlink(process.execPath, path.join(fixture.binDirectory, "node"));
  const gitExecutable = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
  await symlink(gitExecutable, path.join(fixture.binDirectory, "git"));
  const gate = path.join(desktop.directory, "conversation-gate");
  const launchEnvironment = {
    PATH: fixture.binDirectory,
    CHEF_NODE_EXECUTABLE: process.execPath,
    CHEF_FIXTURE_PID_FILE: fixture.pidFile,
    CHEF_FIXTURE_LOG_FILE: fixture.logFile,
    CHEF_FIXTURE_GATE: gate,
    ...environment,
  };

  const window = await desktop.launch(launchEnvironment);

  await window.emulateMedia({ reducedMotion: "reduce" });
  const project = await window.evaluate(
    (projectSources) =>
      globalThis.window.chef.request({
        type: "create-project",
        name: "Controlled conversation",
        sources: projectSources,
      }),
    sources,
  );

  if (project.type !== "project-created") throw new Error("Expected a real Project");
  await window.getByRole("link", { name: "New thread", exact: true }).click();
  const harness = window.getByRole("button", { name: /^Model: / });

  await expect(harness).toHaveAccessibleName(/^Model: Claude/);

  await harness.click();
  const picker = window.getByRole("dialog", { name: "Choose model", exact: true });
  await picker.getByRole("button", { name: /^Claude/ }).click();
  await picker.getByRole("option", { name: "Default (Fixture Opus)", exact: true }).click();
  await askBeforeActions(window);
  await window.getByLabel("Prompt", { exact: true }).fill(prompt);
  await window.getByRole("button", { name: "Start conversation", exact: true }).click();

  return { window, gate, launchEnvironment };
}

async function askBeforeActions(window: Page) {
  await window.getByRole("button", { name: "Approval mode: Auto", exact: true }).click();
  await window.getByRole("menuitemradio", { name: "Ask before actions", exact: true }).click();

  await expect(
    window.getByRole("button", { name: "Approval mode: Ask", exact: true }),
  ).toBeVisible();
}

async function openLiveActivity(activity: Locator) {
  if ((await activity.getByRole("button", { expanded: true }).count()) > 0) return;

  const collapsed = activity.getByRole("button", { expanded: false });

  await expect(collapsed).toBeVisible();

  await collapsed.click();

  await expect(activity.getByRole("button", { expanded: true })).toBeVisible();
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
  test.skip(process.platform === "win32", "Controlled Claude CLI fixture uses a POSIX executable");
  test.setTimeout(120_000);
  await withDesktop(async (desktop) => {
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

    const { window, gate } = await openControlledConversation(desktop, "Hi", {
      CHEF_FIXTURE_FAILURE_PROMPT: "Hi",
      CHEF_FIXTURE_FAILURE: originalError,
    });

    const conversation = window.getByRole("region", { name: "Thread conversation", exact: true });
    const draft = window.getByLabel("Message", { exact: true });
    const send = window.getByRole("button", { name: "Send message", exact: true });
    const issue = conversation.getByRole("alert");
    const disclosure = conversation.getByText("Error details", { exact: true });
    const technical = conversation.getByRole("region", {
      name: "Technical error details",
      exact: true,
    });

    const proof = (name: string) =>
      path.join(process.env.CHEF_CHAT_PROOF_DIR ?? test.info().outputDir, name);

    await expect(
      conversation.getByRole("article", { name: "You message", exact: true }),
    ).toContainText("Hi");

    await draft.fill("Keep this follow-up draft.");
    await writeFile(`${gate}.failure`, "");

    await expect(
      issue.getByRole("heading", { name: "Response failed", exact: true }),
    ).toBeVisible();

    await expect(issue).toHaveCount(1);
    await expect(technical).not.toBeVisible();
    await expect(draft).toHaveText("Keep this follow-up draft.");
    await expect(send).toBeEnabled();
    await expect(
      conversation.getByRole("link", { name: "Controlled conversation", exact: true }),
    ).toHaveCount(0);

    await expect(conversation.getByText(/ · claude · /)).toHaveCount(0);

    await desktop.screenshot(proof("failure-collapsed-short-message.png"));

    await disclosure.focus();
    await disclosure.press("Enter");

    await expect(technical).toBeVisible();
    expect(await technical.textContent()).toBe(originalError);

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

    const threadRoute = await window.evaluate(() => location.hash);

    for (const theme of ["Light", "Dark"]) {
      await window.getByRole("link", { name: "Settings", exact: true }).click();
      await window.getByRole("link", { name: "Appearance", exact: true }).click();
      await window
        .getByRole("group", { name: "Color theme" })
        .getByRole("button", { name: theme, exact: true })
        .click();

      await window.evaluate((route) => {
        location.hash = route;
      }, threadRoute);

      await expect(
        issue.getByRole("heading", { name: "Response failed", exact: true }),
      ).toBeVisible();

      await desktop.screenshot(proof(`failure-collapsed-${theme.toLowerCase()}.png`));
      await disclosure.focus();
      await disclosure.press("Enter");

      expect(await technical.textContent()).toBe(originalError);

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
          conversation.evaluate((element) => ({
            page: document.documentElement.scrollWidth <= innerWidth,
            conversation: element.scrollWidth <= element.clientWidth,
          })),
        )
        .toEqual({ page: true, conversation: true });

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

    expect(await technical.textContent()).toBe(originalError);

    const threadId = threadRoute.split("/").at(-1)!;
    const database = path.join(desktop.dataDirectory, "chef.sqlite");
    const missing = execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `
      import { DatabaseSync } from "node:sqlite";
      const db = new DatabaseSync(process.argv[1]);
      const row = db.prepare("DELETE FROM conversation_events WHERE thread_id = ? AND sequence = 2 RETURNING *").get(process.argv[2]);
      db.close();
      process.stdout.write(JSON.stringify(row));
    `,
        database,
        threadId,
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
      db.prepare("INSERT INTO conversation_events (thread_id, run_id, sequence, event) VALUES (?, ?, ?, ?)").run(row.thread_id, row.run_id, row.sequence, row.event);
      db.close();
    `,
      database,
      missing,
    ]);

    await conversation.getByRole("button", { name: "Retry conversation", exact: true }).click();

    await expect(
      issue.getByRole("heading", { name: "Response failed", exact: true }),
    ).toBeVisible();

    await expect(draft).toBeEnabled();
    await expect(
      conversation.getByRole("article", { name: "You message", exact: true }),
    ).toHaveCount(1);

    await draft.fill("Continue after restoring history.");

    await expect(send).toBeEnabled();

    await desktop.resize(1280, 900, 2);
    await expectReachable(send);
    await send.click();

    await expect(
      conversation.getByRole("article", { name: "claude message", exact: true }).last(),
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
      conversation.getByRole("article", { name: "You message", exact: true }).last(),
    ).toContainText(longPrompt);

    await expect(
      window.getByRole("status").filter({ hasText: /^Response complete$/ }),
    ).toBeVisible();

    for (const viewport of [
      { width: 1280, height: 900, zoom: 2, name: "200-percent" },
      { width: 720, height: 600, zoom: 1, name: "narrow" },
    ]) {
      await desktop.resize(viewport.width, viewport.height, viewport.zoom);
      const message = conversation
        .getByRole("article", { name: "You message", exact: true })
        .last();

      await message.scrollIntoViewIfNeeded();

      expect(await message.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
        true,
      );

      await expectReachable(draft);
      await expectReachable(send);
      await desktop.screenshot(proof(`long-user-message-${viewport.name}.png`));
    }

    await desktop.resize(1280, 900);
    await window.getByRole("link", { name: "Settings", exact: true }).click();
    await window.getByRole("link", { name: "Appearance", exact: true }).click();
    await window
      .getByRole("group", { name: "Color theme" })
      .getByRole("button", { name: "Light", exact: true })
      .click();

    await window.evaluate((route) => {
      location.hash = route;
    }, threadRoute);

    await expect(
      conversation.getByRole("article", { name: "You message", exact: true }).last(),
    ).toContainText(longPrompt);

    await desktop.resize(720, 600);
    await conversation
      .getByRole("article", { name: "You message", exact: true })
      .last()
      .scrollIntoViewIfNeeded();

    await desktop.screenshot(proof("long-user-message-light-narrow.png"));
  });
});

test("New Thread mentions repositories and files inline, preserves unavailable-account drafts, and supports an empty Project", async () => {
  test.skip(process.platform === "win32", "Uses an isolated POSIX executable PATH");
  await withDesktop(async (desktop) => {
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

    const window = await desktop.launch({ PATH: bin, CHEF_NODE_EXECUTABLE: process.execPath });
    const project = await window.evaluate(
      (paths) =>
        globalThis.window.chef.request({
          type: "create-project",
          name: "Conversation Project",
          sources: paths.map((repositoryPath) => ({ type: "local", path: repositoryPath })),
        }),
      repositories,
    );

    if (project.type !== "project-created") throw new Error("Expected real Project creation");
    await window.getByRole("link", { name: "New thread", exact: true }).click();
    const form = window.getByRole("form", { name: "New thread", exact: true });
    const prompt = form.getByLabel("Prompt", { exact: true });
    const mention = (name: string) =>
      prompt.locator('[data-slot="composer-mention"]').filter({ hasText: name });

    await expect(window.getByRole("combobox", { name: "Project", exact: true })).toContainText(
      "Conversation Project",
    );

    await expect(prompt).toBeFocused();
    await expect(form.getByRole("combobox", { name: "Repository", exact: true })).toHaveCount(0);
    await expect(form.getByLabel("Thread name", { exact: true })).toHaveCount(0);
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

    await prompt.fill("");
    await prompt.pressSequentially("Review @");
    await prompt.press("Shift+Tab");

    await expect(window.getByRole("combobox", { name: "Project", exact: true })).toBeFocused();
    await expect(prompt).toHaveText("Review @");
    await expect(suggestions).toHaveCount(0);

    await window.getByRole("combobox", { name: "Project", exact: true }).press("Tab");

    await expect(prompt).toBeFocused();
    await expect(suggestions).toHaveCount(2);

    await prompt.press("Escape");

    await expect(menu).toHaveCount(0);
    await expect(prompt).toHaveText("Review @");

    await prompt.press("Backspace");
    await prompt.pressSequentially("@");

    await expect(suggestions).toHaveCount(2);

    const frontendIndex = (await suggestions.allTextContents()).findIndex((value) =>
      value.startsWith("frontend"),
    );

    if (frontendIndex < 0) throw new Error("Expected the frontend repository suggestion");
    await prompt.press("ArrowDown");
    await prompt.press("ArrowUp");

    for (let index = 0; index < frontendIndex; index += 1) await prompt.press("ArrowDown");

    await expect(suggestions.nth(frontendIndex)).toHaveAttribute("aria-selected", "true");
    await expect(prompt).toHaveAttribute(
      "aria-activedescendant",
      (await suggestions.nth(frontendIndex).getAttribute("id"))!,
    );

    await prompt.press("Enter");

    await expect(mention("frontend")).toBeVisible();
    await expect(prompt).not.toContainText("@");
    await expect(prompt).toBeFocused();
    await expect(menu).toHaveCount(0);

    await prompt.pressSequentially("@READ");
    const files = menu.getByRole("group", { name: "Files", exact: true }).getByRole("option");

    await expect(files).toHaveCount(2);
    await expect(menu.getByRole("group", { name: "Repositories", exact: true })).toHaveCount(0);

    await menu.getByRole("option", { name: /frontend\/README\.txt/ }).click();

    await expect(mention("README.txt")).toBeVisible();
    await expect(prompt).not.toContainText("@READ");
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

    await expect(form.getByRole("button", { name: /^Model: / })).toBeDisabled();

    await form.getByRole("button", { name: "Start conversation", exact: true }).click();

    await expect(window.getByRole("alert")).toBeVisible();

    await expect(prompt).toContainText("Review");
    await expect(prompt).toBeFocused();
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

    await form.getByRole("button", { name: "Start conversation", exact: true }).click();

    await expect(prompt).toBeFocused();

    await prompt.fill("");
    await prompt.pressSequentially("Review @");
    await prompt.press("Enter");

    await expect(mention("frontend")).toBeVisible();
    await expect(prompt).not.toContainText("@");

    expect(state.snapshot.threads).toEqual([]);

    await window.getByRole("link", { name: "Settings", exact: true }).click();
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
    await desktop.screenshot(test.info().outputPath("new-conversation-unavailable-harness.png"));

    await desktop.resize(720, 600);

    await expect(window.locator("#main-content")).toHaveAttribute("aria-busy", "false");

    await prompt.scrollIntoViewIfNeeded();
    await desktop.screenshot(test.info().outputPath("new-conversation-narrow.png"));

    await desktop.resize(1280, 900, 2);

    const start = form.getByRole("button", { name: "Start conversation", exact: true });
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

    await desktop.screenshot(test.info().outputPath("new-conversation-200-percent.png"));

    const recoveredDraft = "Keep this draft while recovering native CLI availability";
    await prompt.fill(recoveredDraft);
    const fixture = await installClaudeFixture(desktop.directory);
    await symlink(path.join(fixture.binDirectory, "claude"), path.join(bin, "claude"));
    await symlink(process.execPath, path.join(bin, "node"));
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
    await expect(form.getByRole("button", { name: /^Model: / })).toHaveAccessibleName(
      /^Model: Claude/,
    );

    await expect(prompt).toHaveText(recoveredDraft);

    await desktop.screenshot(test.info().outputPath("new-conversation-200-percent-recovery.png"));
  });
});

test("real controlled CLI transcript survives navigation, paged replay, and daemon restart", async () => {
  test.skip(process.platform === "win32", "Controlled Claude CLI fixture uses a POSIX executable");
  test.setTimeout(120_000);
  await withDesktop(async (desktop) => {
    const fixture = await installClaudeFixture(desktop.directory);
    await symlink(process.execPath, path.join(fixture.binDirectory, "node"));
    const gitExecutable = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    await symlink(gitExecutable, path.join(fixture.binDirectory, "git"));
    const environment = {
      PATH: fixture.binDirectory,
      CHEF_NODE_EXECUTABLE: process.execPath,
      CHEF_FIXTURE_PID_FILE: fixture.pidFile,
      CHEF_FIXTURE_LOG_FILE: fixture.logFile,
    };

    let window = await desktop.launch(environment);
    const project = await window.evaluate(() =>
      globalThis.window.chef.request({
        type: "create-project",
        name: "Empty Conversation",
        sources: [],
      }),
    );

    if (project.type !== "project-created") throw new Error("Expected a real empty Project");
    await window.getByRole("link", { name: "New thread", exact: true }).click();
    const harness = window.getByRole("button", { name: /^Model: / });

    await expect(harness).toHaveAccessibleName(/^Model: Claude/);

    await harness.click();
    const picker = window.getByRole("dialog", { name: "Choose model", exact: true });
    await picker.getByRole("button", { name: /^Claude/ }).click();
    await picker.getByRole("option", { name: "Default (Fixture Opus)", exact: true }).click();
    await askBeforeActions(window);
    const initial = "fixture:approval";
    await window.getByLabel("Prompt", { exact: true }).fill(initial);
    const executable = path.join(fixture.binDirectory, "claude");
    await rename(executable, `${executable}-paused`);
    await harness.click();
    await picker.getByRole("button", { name: "Refresh providers", exact: true }).click();

    await expect(picker).toBeHidden();
    await expect(harness).toBeDisabled();
    await expect(harness).toHaveAccessibleName(/^Model: Claude/);

    await window.getByRole("button", { name: "Start conversation", exact: true }).click();

    await expect(window.getByRole("alert")).toContainText("Claude");
    await expect(harness).toHaveAccessibleName(/^Model: Claude/);
    await expect(window.getByLabel("Prompt", { exact: true })).toHaveText(initial);

    const failed = await window.evaluate(() =>
      globalThis.window.chef.request({ type: "snapshot" }),
    );

    if (failed.type !== "snapshot") throw new Error("Expected authoritative snapshot");

    expect(failed.snapshot.threads).toEqual([]);

    await rename(`${executable}-paused`, executable);
    await window.getByRole("button", { name: "Refresh providers", exact: true }).click();

    await expect(harness).toBeEnabled();

    await window.getByRole("button", { name: "Start conversation", exact: true }).click();
    const approval = window.getByRole("region", { name: "Agent approval", exact: true });

    await expect(approval).toBeVisible();
    await expect(window.getByRole("article", { name: "You message", exact: true })).toContainText(
      initial,
    );

    await approval.getByText("Request details", { exact: true }).click();
    await desktop.screenshot(test.info().outputPath("conversation-approval.png"));

    await approval.getByRole("button", { name: "Allow once", exact: true }).click();

    await expect(
      window.getByRole("status").filter({ hasText: /^Response complete$/ }),
    ).toBeVisible();

    await expect(
      window
        .getByRole("article", { name: "claude message", exact: true })
        .getByText("Fixture approval allowed.", { exact: true }),
    ).toBeVisible();

    const state = await window.evaluate(() => globalThis.window.chef.request({ type: "snapshot" }));

    if (state.type !== "snapshot") throw new Error("Expected authoritative conversation snapshot");
    const thread = state.snapshot.threads.find((item) => item.projectId === project.projectId);

    if (!thread) throw new Error("Expected durable generated Thread");

    expect(thread.harnessId).toBe("claude");
    expect(thread.workspaces).toEqual([]);

    await window.getByRole("button", { name: "Add pane", exact: true }).click();
    await window.getByRole("button", { name: "Add Terminal tab", exact: true }).click();

    await expect(
      window.getByRole("region", { name: "Terminal 1 pane", exact: true }),
    ).toBeVisible();

    await expect(window.getByRole("textbox", { name: "Terminal input", exact: true })).toHaveCount(
      0,
    );

    await expect(
      window.getByText(
        "This thread has no prepared workspace. A terminal needs a Repository workspace.",
        { exact: true },
      ),
    ).toBeVisible();

    await window.getByLabel("Message", { exact: true }).fill("fixture:many-deltas");
    await window.getByRole("button", { name: "Send message", exact: true }).click();
    const reply = window.getByRole("article", { name: "claude message", exact: true }).last();

    await expect(reply).toContainText("chunk-299 ");
    await expect(
      window.getByRole("status").filter({ hasText: /^Response complete$/ }),
    ).toBeVisible();

    const expectedChunks = Array.from({ length: 300 }, (_, index) => `chunk-${index} `).join("");

    await expect(reply.getByText(expectedChunks, { exact: true })).toBeVisible();

    const transcript = await reply.textContent();
    await window.getByRole("link", { name: "New thread", exact: true }).click();

    await expect(window.getByLabel("Prompt", { exact: true })).toHaveText("");

    await window.getByRole("link", { name: thread.name, exact: true }).click();

    await expect(window.getByRole("article", { name: "You message", exact: true })).toHaveCount(2);
    await expect(window.getByRole("article", { name: "claude message", exact: true })).toHaveCount(
      2,
    );

    await expect(reply).toHaveText(transcript ?? "");

    await window.reload();

    await expect(window.getByRole("article", { name: "You message", exact: true })).toHaveCount(2);
    await expect(reply).toHaveText(transcript ?? "");

    await desktop.screenshot(test.info().outputPath("conversation-paged-replay.png"));

    await desktop.close();
    await desktop.stopDaemon();
    window = await desktop.launch(environment);
    await window.evaluate((threadId) => {
      location.hash = `/threads/${threadId}`;
    }, thread.id);

    await expect(window.getByRole("heading", { name: thread.name, exact: true })).toBeVisible();
    await expect(window.getByRole("article", { name: "You message", exact: true })).toHaveCount(2);
    await expect(
      window.getByRole("article", { name: "claude message", exact: true }).last(),
    ).toHaveText(transcript ?? "");
  });
});

test("Thread usage preserves reported model costs across resume and exposes optional metrics by keyboard at narrow widths", async () => {
  test.skip(process.platform === "win32", "Controlled Claude CLI fixture uses a POSIX executable");
  test.setTimeout(120_000);
  await withDesktop(async (desktop) => {
    const { window, gate } = await openControlledConversation(desktop, "fixture:usage-gated");

    const trigger = window.getByRole("button", { name: /^Thread usage:/ });
    const popup = window.getByRole("dialog", { name: "Thread usage", exact: true });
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
              Number((await accessibleImageNames(row.locator("dd"))).join("").replaceAll(",", "")),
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

    await expect(
      window.getByRole("article", { name: "claude message", exact: true }),
    ).toContainText("Usage report pending.");

    await trigger.click();
    await expectCollapsed();
    await expectUsd(total, 0.25);
    await expectUsd(modelCost("claude-haiku-4-5-20251001"), 0.25);

    await expect(popup.getByText("Partial", { exact: true }).first()).toBeVisible();

    await writeFile(`${gate}.usage-initial`, "");

    await expect(
      window.getByRole("status").filter({ hasText: /^Response complete$/ }),
    ).toBeVisible();

    await expectUsd(total, 1);
    await expectUsd(modelCost("claude-haiku-4-5-20251001"), 0.25);
    await expectUsd(modelCost("claude-sonnet-4-5-20250929"), 0.75);

    const unknown = modelCost("controlled-model-with-an-unreported-cost-and-a-long-native-name");

    await expect(unknown).toHaveText(/^Unavailable$/i);
    await expect(unknown).toBeVisible();

    await expectCollapsed();
    await expectPopupFits();
    await desktop.screenshot(test.info().outputPath("thread-usage-collapsed.png"));
    await moreInfo.focus();
    await moreInfo.press("Enter");
    await expectMetrics([75, 25, 14, 11]);
    await expectPopupFits();
    await desktop.screenshot(test.info().outputPath("thread-usage-expanded.png"));
    await moreInfo.press("Space");
    await expectCollapsed();

    await expect(moreInfo).toBeFocused();

    await moreInfo.press("Escape");

    await expect(popup).not.toBeVisible();
    await expect(trigger).toBeFocused();

    await window.getByLabel("Message", { exact: true }).fill("fixture:usage-gated");
    await window.getByRole("button", { name: "Send message", exact: true }).click();

    await expect(
      window.getByRole("article", { name: "claude message", exact: true }).last(),
    ).toContainText("Usage report pending.");

    await trigger.click();
    await expectCollapsed();
    await expectUsd(total, 1);
    await expectUsd(modelCost("claude-sonnet-4-5-20250929"), 0.75);

    await expect(unknown).toHaveText(/^Unavailable$/i);
    await expect(popup.getByText("Partial", { exact: true }).first()).toBeVisible();

    await moreInfo.focus();
    await moreInfo.press("Enter");
    await writeFile(`${gate}.usage-resumed`, "");

    await expect(
      window.getByRole("status").filter({ hasText: /^Response complete$/ }),
    ).toBeVisible();

    await expectUsd(total, 2);
    await expectUsd(modelCost("claude-haiku-4-5-20251001"), 0.25);
    await expectUsd(modelCost("claude-sonnet-4-5-20250929"), 1.75);

    await expect(unknown).toHaveText(/^Unavailable$/i);
    await expect(unknown).toBeVisible();

    await expectMetrics([115, 45, 24, 13]);
    await moreInfo.press("Space");
    await expectCollapsed();
    await moreInfo.press("Escape");

    await expect(popup).not.toBeVisible();
    await expect(trigger).toBeFocused();

    await window.getByRole("button", { name: "Toggle sidebar", exact: true }).click();

    for (const viewport of [
      { width: 329, height: 600, zoom: 1, name: "narrow" },
      { width: 658, height: 1200, zoom: 2, name: "200-percent" },
      { width: 329, height: 600, zoom: 1, name: "dark" },
    ]) {
      await window.emulateMedia({ colorScheme: viewport.name === "dark" ? "dark" : "light" });
      await desktop.resize(viewport.width, viewport.height, viewport.zoom);
      await expectReachable(trigger);
      await trigger.click();
      await expectCollapsed();
      await expectUsd(total, 2);

      await expect(unknown).toHaveText(/^Unavailable$/i);
      await expect(unknown).toBeVisible();

      await expectPopupFits();
      await desktop.screenshot(
        test.info().outputPath(`thread-usage-${viewport.name}-collapsed.png`),
      );

      await moreInfo.focus();
      await moreInfo.press("Enter");
      await expectMetrics([115, 45, 24, 13]);
      await expectPopupFits();
      await desktop.screenshot(
        test.info().outputPath(`thread-usage-${viewport.name}-expanded.png`),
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
        test.info().outputPath(`thread-usage-${viewport.name}-expanded-scrolled.png`),
      );

      await expectReachable(moreInfo);
      await moreInfo.focus();

      await moreInfo.press("Space");
      await expectCollapsed();
      await moreInfo.press("Escape");

      await expect(popup).not.toBeVisible();
      await expect(trigger).toBeFocused();
    }
  });
});

test("Analytics totals thread replies, titles and rephrases, and links the priciest thread", async () => {
  test.skip(process.platform === "win32", "Controlled Claude CLI fixture uses a POSIX executable");
  test.setTimeout(120_000);
  await withDesktop(async (desktop) => {
    const { window, gate } = await openControlledConversation(desktop, "fixture:usage-gated");

    await writeFile(`${gate}.usage-initial`, "");

    await expect(
      window.getByRole("status").filter({ hasText: /^Response complete$/ }),
    ).toBeVisible();

    const message = window.getByLabel("Message", { exact: true });

    await message.fill("tidy the readme");
    await window.getByRole("button", { name: "Rephrase prompt", exact: true }).click();

    await expect(message).toContainText("clean up the readme");

    await window.getByRole("link", { name: "Analytics", exact: true }).click();
    const page = window.getByRole("region", { name: "Analytics", exact: true });
    const row = (label: string) => page.getByRole("listitem").filter({ hasText: label });

    await expect(page.getByText("Across 1 thread", { exact: false })).toBeVisible();
    await expect(page.getByText("$1.02", { exact: true })).toBeAttached();
    await expect(row("Thread replies")).toContainText("$0.75");
    await expect(row("Titles and branch names")).toContainText("1 thread named for you");
    await expect(row("Titles and branch names")).toContainText("$0.25");
    await expect(row("Rephrasing")).toContainText("1 prompt polished");
    await expect(row("Rephrasing")).toContainText("$0.02");
    await expect(row("Sub-agents")).toContainText("None yet");
    await expect(page.getByText("Sonnet 4.5", { exact: true })).toBeVisible();

    await expect(page.getByRole("region", { name: "Nice to know", exact: true })).toBeVisible();
    await expect(page.getByText("A typical thread", { exact: true })).toBeVisible();

    await window.waitForFunction(() =>
      document.getAnimations().every((animation) => animation.playState === "finished"),
    );

    await desktop.screenshot(test.info().outputPath("analytics.png"));

    await page.getByRole("link", { name: /Priciest thread.*\$1\.00/ }).click();

    await expect(window.getByRole("button", { name: /^Thread usage: \$1\.00/ })).toBeVisible();
  });
});

test("a response shows the local screenshots it embeds, and keeps them once the files are gone", async () => {
  test.skip(process.platform === "win32", "Controlled Claude CLI fixture uses a POSIX executable");
  test.setTimeout(120_000);
  await withDesktop(async (desktop) => {
    const screenshot = path.join(desktop.directory, "agent captures", "settings preview.png");

    await mkdir(path.dirname(screenshot), { recursive: true });
    await writeFile(
      screenshot,
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAEAAAAAkCAIAAAC2bqvFAAAAU0lEQVR4nO3PUQkAIBTAwBfHiEY0liH8OITBAtxm7fN1wwUNaEEDWtCAFjSgBQ1oQQNa0IAWNKAFDWhBA1rQgBY0oAUNaEEDWtCAFjSgBQ1owWMXW6CotXLrFqsAAAAASUVORK5CYII=",
        "base64",
      ),
    );

    const { window, launchEnvironment } = await openControlledConversation(
      desktop,
      "fixture:screenshot",
      { CHEF_FIXTURE_SCREENSHOT: screenshot },
    );

    const reply = (page: Page) =>
      page
        .getByRole("log", { name: "Messages", exact: true })
        .getByRole("article", { name: "claude message", exact: true });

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
    const reopened = await desktop.launch(launchEnvironment);

    await expect(capture(reopened)).toBeVisible();
    await expect
      .poll(() => capture(reopened).evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBe(64);

    await desktop.screenshot(test.info().outputPath("response-screenshot-after-restart.png"));
  });
});

test("controlled SDK Markdown renders partial fences, safe formatted answers, and accessible reflow", async () => {
  test.skip(process.platform === "win32", "Controlled Claude CLI fixture uses a POSIX executable");
  test.setTimeout(120_000);
  await withDesktop(async (desktop) => {
    const { window, gate } = await openControlledConversation(desktop, "fixture:markdown-gated");

    const externalRequests: string[] = [];
    await window.route(/https?:\/\/chef-markdown\.invalid\//, async (route) => {
      externalRequests.push(route.request().url());
      await route.abort();
    });

    const transcript = window.getByRole("region", { name: "Conversation transcript", exact: true });
    const messages = transcript.getByRole("log", { name: "Messages", exact: true });
    const reply = messages.getByRole("article", { name: "claude message", exact: true });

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
    await expect(code).toHaveText('const release = "safe";\n');
    await expect(window.getByRole("button", { name: "Stop agent", exact: true })).toBeEnabled();

    await desktop.screenshot(test.info().outputPath("conversation-markdown-partial-fence.png"));

    await writeFile(`${gate}.markdown`, "");

    await expect(messages).toHaveAttribute("aria-busy", "false");
    await expect(
      window.getByRole("status").filter({ hasText: /^Response complete$/ }),
    ).toBeVisible();

    await expect(code).toHaveCount(1);
    await expect(code).toHaveText(
      'const release = "safe";\nreturn release;\n// ' + "long-code-boundary-".repeat(24) + "\n",
    );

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

    await expect(reply.locator("img, script, button")).toHaveCount(0);
    await expect(reply).not.toContainText("Injected HTML control");
    await expect(reply).not.toContainText("chefMarkdownInjected");
    expect(externalRequests).toEqual([]);

    const threadRoute = await window.evaluate(() => location.hash);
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
      expect(await window.evaluate(() => location.hash)).toBe(threadRoute);
    });

    expect(opened).toEqual([
      "https://chef-markdown.invalid/guide",
      "http://chef-markdown.invalid/guide",
      "mailto:reviewer@example.invalid",
    ]);

    await window.getByRole("link", { name: "Settings", exact: true }).click();
    await window.getByRole("link", { name: "Appearance", exact: true }).click();
    await window
      .getByRole("group", { name: "Color theme" })
      .getByRole("button", { name: "Light", exact: true })
      .click();

    await window.evaluate((route) => {
      location.hash = route;
    }, threadRoute);

    await expect(
      reply.getByRole("heading", { name: "Release checklist", exact: true }),
    ).toBeVisible();

    await transcript.focus();
    await transcript.press("Home");

    await expect.poll(() => transcript.evaluate((element) => element.scrollTop)).toBeLessThan(2);

    await desktop.screenshot(test.info().outputPath("conversation-formatted-answer.png"));
    await table.scrollIntoViewIfNeeded();
    await desktop.screenshot(test.info().outputPath("conversation-formatted-table-and-links.png"));
    await window.getByRole("link", { name: "Settings", exact: true }).click();
    await window.getByRole("link", { name: "Appearance", exact: true }).click();
    await window
      .getByRole("group", { name: "Color theme" })
      .getByRole("button", { name: "Dark", exact: true })
      .click();

    await window.evaluate((route) => {
      location.hash = route;
    }, threadRoute);

    await expect(
      reply.getByRole("heading", { name: "Release checklist", exact: true }),
    ).toBeVisible();

    await transcript.focus();
    await transcript.press("Home");

    await expect.poll(() => transcript.evaluate((element) => element.scrollTop)).toBeLessThan(2);

    await desktop.screenshot(test.info().outputPath("conversation-formatted-answer-dark.png"));
    await table.scrollIntoViewIfNeeded();
    await desktop.screenshot(
      test.info().outputPath("conversation-formatted-table-and-links-dark.png"),
    );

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
        test.info().outputPath(`conversation-formatted-answer-${viewport.name}.png`),
      );
    }

    await window.getByLabel("Message", { exact: true }).fill("Follow up on the formatted answer.");
    await window.getByRole("button", { name: "Send message", exact: true }).click();

    await expect(
      messages.getByRole("article", { name: "claude message", exact: true }).last(),
    ).toContainText("Fixture resumed reply.");

    await window.reload();
    const restored = window.getByRole("article", { name: "claude message", exact: true }).first();

    await expect(
      restored.getByRole("heading", { name: "Release checklist", exact: true }),
    ).toHaveCount(1);

    await expect(restored.locator("pre code")).toHaveText(
      'const release = "safe";\nreturn release;\n// ' + "long-code-boundary-".repeat(24) + "\n",
    );

    await expect(restored.getByRole("table").getByRole("cell")).toHaveText([
      "Markdown",
      "Passed",
      "Replay",
      "Durable",
    ]);
  });
});

test("reader PageUp and wheel release the live edge; hidden Chat preserves draft and scroll ownership; rail navigation is instant", async () => {
  test.skip(process.platform === "win32", "Controlled Claude CLI fixture uses a POSIX executable");
  test.setTimeout(180_000);
  await withDesktop(async (desktop) => {
    const { window, gate } = await openControlledConversation(desktop, "fixture:live-edge-gated");

    await window.emulateMedia({ reducedMotion: "no-preference" });

    const transcript = window.getByRole("region", { name: "Conversation transcript", exact: true });
    const reply = transcript.getByRole("article", { name: "claude message", exact: true });
    const jump = window.getByRole("button", { name: "Jump to latest", exact: true });
    const draft = window.getByLabel("Message", { exact: true });
    const closeChat = window.getByRole("button", { name: "Close tab: Chat", exact: true });
    const hiddenReply = window
      .getByRole("region", {
        name: "Conversation transcript",
        exact: true,
        includeHidden: true,
      })
      .getByRole("article", { name: "claude message", exact: true, includeHidden: true });

    const reopenChat = async () => {
      await window.getByRole("button", { name: "Reopen closed tab", exact: true }).click();
      await window.getByRole("menuitem", { name: "Reopen Chat", exact: true }).click();

      await expect(transcript).toBeVisible();
      await expect(draft).toHaveText("Keep this draft while Chat is hidden.");
    };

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

    await writeFile(`${gate}.keyboard`, "");

    await expect(reply).toContainText("Latest keyboard boundary.");
    await expect
      .poll(() => transcript.evaluate((element) => element.scrollTop))
      .toBeCloseTo(keyboardPosition, 0);

    await expect(jump).toBeVisible();

    await expectReachable(jump);
    await jump.press("Enter");

    await expect.poll(distanceFromEnd).toBeLessThan(2);
    await expect(jump).toHaveCount(0);

    await writeFile(`${gate}.following`, "");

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
    await writeFile(`${gate}.scroll`, "");

    await expect(reply).toContainText("Latest scroll boundary.");
    await expect
      .poll(() => transcript.evaluate((element) => element.scrollTop))
      .toBeCloseTo(readingPosition, 0);

    await desktop.resize(960, 500);

    await expect
      .poll(() => transcript.evaluate((element) => element.scrollTop))
      .toBeCloseTo(readingPosition, 0);

    await expect(jump).toBeVisible();

    await draft.fill("Keep this draft while Chat is hidden.");
    await closeChat.focus();
    await closeChat.press("Enter");

    await expect(transcript).toBeHidden();
    await expect(draft).toBeHidden();

    await writeFile(`${gate}.hidden-reader`, "");

    await expect(hiddenReply).toContainText("Latest hidden-reader boundary.");

    await reopenChat();

    await expect
      .poll(() => transcript.evaluate((element) => element.scrollTop))
      .toBeCloseTo(readingPosition, 0);

    await expect(jump).toBeVisible();

    await expectReachable(jump);
    await jump.click();

    await expect.poll(distanceFromEnd).toBeLessThan(2);

    await writeFile(`${gate}.resize`, "");

    await expect(reply).toContainText("Latest resize boundary.");
    await expect.poll(distanceFromEnd).toBeLessThan(2);

    await desktop.resize(1280, 900, 2);

    await expect.poll(distanceFromEnd).toBeLessThan(2);
    await expect(jump).toHaveCount(0);

    await closeChat.focus();
    await closeChat.press("Enter");

    await expect(transcript).toBeHidden();

    await writeFile(`${gate}.hidden-follow`, "");

    await expect(hiddenReply).toContainText("Latest hidden-follow boundary.");

    await reopenChat();

    await expect.poll(distanceFromEnd).toBeLessThan(2);
    await expect(jump).toHaveCount(0);

    await writeFile(`${gate}.done`, "");

    await expect(reply).toContainText("Live edge complete.");
    await expect.poll(distanceFromEnd).toBeLessThan(2);
    await expect(
      window.getByRole("status").filter({ hasText: /^Response complete$/ }),
    ).toBeVisible();

    const threadRoute = await window.evaluate(() => location.hash);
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
      await window.getByRole("link", { name: "Settings", exact: true }).click();
      await window.getByRole("link", { name: "Appearance", exact: true }).click();
      await window
        .getByRole("group", { name: "Color theme" })
        .getByRole("button", { name: theme, exact: true })
        .click();

      await window.evaluate((route) => {
        location.hash = route;
      }, threadRoute);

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
          test
            .info()
            .outputPath(`conversation-rail-reader-${theme.toLowerCase()}-${viewport.name}.png`),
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
          test
            .info()
            .outputPath(`conversation-rail-latest-${theme.toLowerCase()}-${viewport.name}.png`),
        );
      }
    }
  });
});

test("real Chef delegated activity exposes working, completed and stopped output, usable approvals, and durable keyboard replay", async () => {
  test.skip(process.platform === "win32", "Controlled Claude CLI fixture uses a POSIX executable");
  test.setTimeout(180_000);
  await withDesktop(async (desktop) => {
    const task = "Inspect the release fixture:child-gated";
    const { window, gate } = await openControlledConversation(
      desktop,
      `fixture:delegate=${JSON.stringify([{ task, tools: ["Read"] }])}`,
    );

    const approval = window.getByRole("region", { name: "Agent approval", exact: true });

    await expect(approval).toBeVisible();
    await expect(approval.getByText(task, { exact: true })).toBeVisible();
    await expect(approval.getByText("Tools: Read", { exact: true })).toBeVisible();

    await desktop.resize(720, 600);
    await expectReachable(approval.getByRole("button", { name: "Deny", exact: true }));
    await approval.getByText("Request details", { exact: true }).click();

    await expect(approval.locator("pre")).toContainText(task);

    await expectReachable(approval.getByRole("button", { name: "Allow once", exact: true }));

    await desktop.screenshot(
      test.info().outputPath("conversation-delegation-pending-approval.png"),
    );

    await desktop.resize(1280, 900, 2);
    await expectReachable(approval.getByRole("button", { name: "Deny", exact: true }));
    await expectReachable(approval.getByRole("button", { name: "Allow once", exact: true }));

    await desktop.screenshot(
      test.info().outputPath("conversation-delegation-approval-200-percent.png"),
    );

    await approval.getByRole("button", { name: "Allow once", exact: true }).click();

    const activity = window.getByRole("region", { name: "Delegated task", exact: true });
    const disclosure = activity.getByRole("button", {
      name: "Delegated task · Completed",
      exact: true,
    });

    await expect(
      activity.getByRole("status").filter({ hasText: /^Delegated task · Running$/ }),
    ).toBeVisible();

    await expect(activity.getByText("before-close", { exact: true })).toBeVisible();
    await expect(activity.getByText(task, { exact: true })).toBeVisible();
    await expect(activity.getByText("Tools: Read", { exact: true })).toBeVisible();

    const threadRoute = await window.evaluate(() => location.hash);

    for (const theme of ["Light", "Dark"]) {
      await desktop.resize(1280, 900);
      await window.getByRole("link", { name: "Settings", exact: true }).click();
      await window.getByRole("link", { name: "Appearance", exact: true }).click();
      await window
        .getByRole("group", { name: "Color theme" })
        .getByRole("button", { name: theme, exact: true })
        .click();

      await window.evaluate((route) => {
        location.hash = route;
      }, threadRoute);

      await expect(activity.getByText("before-close", { exact: true })).toBeVisible();

      await desktop.screenshot(
        test.info().outputPath(`conversation-delegated-activity-${theme.toLowerCase()}.png`),
      );

      for (const viewport of [
        { width: 720, height: 600, zoom: 1, name: "narrow" },
        { width: 1280, height: 900, zoom: 2, name: "200-percent" },
      ]) {
        await desktop.resize(viewport.width, viewport.height, viewport.zoom);
        await expectReachable(window.getByRole("button", { name: "Stop agent", exact: true }));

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
            .outputPath(
              `conversation-delegated-activity-${theme.toLowerCase()}-${viewport.name}.png`,
            ),
        );
      }
    }

    await writeFile(`${gate}.closed`, "");
    await writeFile(`${gate}.reopened`, "");

    await expect(disclosure).toBeVisible();

    await expectReachable(disclosure);
    await disclosure.focus();
    await disclosure.press("Enter");

    await expect(
      activity.getByText("before-close while-closed after-reopen gated-done", { exact: true }),
    ).toBeVisible();

    await expect(disclosure).toHaveAttribute("aria-expanded", "true");

    await disclosure.press("Space");

    await expect(disclosure).toHaveAttribute("aria-expanded", "false");
    await expect(
      activity.getByRole("region", { name: "Delegated task · Completed", exact: true }),
    ).toHaveCount(0);

    await expect
      .poll(() =>
        activity
          .getByRole("region", {
            name: "Delegated task · Completed",
            exact: true,
            includeHidden: true,
          })
          .evaluate((element) => element.getBoundingClientRect().height),
      )
      .toBe(0);

    await disclosure.press("Enter");

    await expect(
      window.getByRole("status").filter({ hasText: /^Response complete$/ }),
    ).toBeVisible();

    await window.reload();

    await expect(disclosure).toBeVisible();

    await expectReachable(disclosure);
    await disclosure.focus();
    await disclosure.press("Enter");

    await expect(
      activity.getByText("before-close while-closed after-reopen gated-done", { exact: true }),
    ).toBeVisible();

    const stoppedTask = "Cancel this delegated review fixture:child-error-gated";
    await window
      .getByLabel("Message", { exact: true })
      .fill(`fixture:delegate=${JSON.stringify([{ task: stoppedTask, tools: ["Read"] }])}`);

    await window.getByRole("button", { name: "Send message", exact: true }).click();

    await expect(approval.getByText(stoppedTask, { exact: true })).toBeVisible();

    await expectReachable(approval.getByRole("button", { name: "Allow once", exact: true }));

    await approval.getByRole("button", { name: "Allow once", exact: true }).click();

    const stoppedActivity = window
      .getByRole("region", { name: "Delegated task", exact: true })
      .last();

    const stoppedDisclosure = stoppedActivity.getByRole("button", {
      name: "Delegated task · Stopped",
      exact: true,
    });

    await expect(
      stoppedActivity.getByRole("status").filter({ hasText: /^Delegated task · Running$/ }),
    ).toBeVisible();

    await expect(
      stoppedActivity.getByText("Child partial answer before failure.", { exact: true }),
    ).toBeVisible();

    await desktop.resize(1280, 900, 2);
    const stop = window.getByRole("button", { name: "Stop agent", exact: true });
    await expectReachable(stop);
    await desktop.screenshot(test.info().outputPath("conversation-stoppable-200-percent.png"));
    await stop.focus();
    await stop.press("Enter");

    await expect(window.getByRole("status").filter({ hasText: /^Agent stopped$/ })).toBeVisible();
    await expect(stoppedDisclosure).toBeVisible();
    await expect(
      stoppedActivity.getByRole("button", { name: "Delegated task · Completed", exact: true }),
    ).toHaveCount(0);

    await expect(
      stoppedActivity.getByRole("button", { name: "Delegated task · Failed", exact: true }),
    ).toHaveCount(0);

    await expectReachable(stoppedDisclosure);
    await stoppedDisclosure.focus();
    await stoppedDisclosure.press("Enter");

    await expect(
      stoppedActivity.getByText("Child partial answer before failure.", { exact: true }),
    ).toBeVisible();

    await desktop.screenshot(
      test.info().outputPath("conversation-delegated-stopped-200-percent.png"),
    );

    await window.reload();

    await expect(stoppedDisclosure).toBeVisible();

    await expectReachable(stoppedDisclosure);
    await stoppedDisclosure.focus();
    await stoppedDisclosure.press("Enter");

    await expect(
      stoppedActivity.getByText("Child partial answer before failure.", { exact: true }),
    ).toBeVisible();

    await window.getByLabel("Message", { exact: true }).fill("Continue after stopping.");
    const send = window.getByRole("button", { name: "Send message", exact: true });
    await expectReachable(send);
    await send.click();

    await expect(
      window.getByRole("article", { name: "claude message", exact: true }).last(),
    ).toContainText("Fixture resumed reply.");

    await expect(stoppedDisclosure).toBeVisible();
    await expect(
      stoppedActivity.getByText("Child partial answer before failure.", { exact: true }),
    ).toBeVisible();
  });
});

test("a failed delegated response keeps its partial output and exact error after parent completion and replay, never claiming Completed", async () => {
  test.skip(process.platform === "win32", "Controlled Claude CLI fixture uses a POSIX executable");
  test.setTimeout(120_000);
  await withDesktop(async (desktop) => {
    const task = "Inspect failure fixture:child-error-gated";
    const { window, gate } = await openControlledConversation(
      desktop,
      `fixture:delegate=${JSON.stringify([{ task, tools: ["Read"] }])}`,
    );

    const approval = window.getByRole("region", { name: "Agent approval", exact: true });
    await approval.getByRole("button", { name: "Allow once", exact: true }).click();
    const activity = window.getByRole("region", { name: "Delegated task", exact: true });

    await expect(
      activity.getByRole("status").filter({ hasText: /^Delegated task · Running$/ }),
    ).toBeVisible();

    await expect(
      activity.getByText("Child partial answer before failure.", { exact: true }),
    ).toBeVisible();

    await writeFile(`${gate}.child-error`, "");

    const failed = activity.getByRole("button", { name: "Delegated task · Failed", exact: true });

    await expect(failed).toBeVisible();
    await expect(activity.getByRole("alert")).toHaveText("The delegated task failed.");
    await expect(
      activity.getByRole("button", { name: "Delegated task · Completed", exact: true }),
    ).toHaveCount(0);

    await expect(
      window.getByRole("status").filter({ hasText: /^Response complete$/ }),
    ).toBeVisible();

    const technical = activity.getByRole("region", {
      name: "Delegated task error details",
      exact: true,
    });

    await expect(technical).not.toBeVisible();

    await activity.getByText("Error details", { exact: true }).click();

    expect(await technical.textContent()).toBe("Controlled delegated execution failure");

    await failed.focus();
    await failed.press("Enter");

    await expect(
      activity.getByText("Child partial answer before failure.", { exact: true }),
    ).toBeVisible();

    await desktop.screenshot(test.info().outputPath("conversation-delegated-failed.png"));

    await window.reload();

    await expect(failed).toBeVisible();
    await expect(
      activity.getByRole("button", { name: "Delegated task · Completed", exact: true }),
    ).toHaveCount(0);

    await failed.click();

    await expect(
      activity.getByText("Child partial answer before failure.", { exact: true }),
    ).toBeVisible();

    await activity.getByText("Error details", { exact: true }).click();

    expect(await technical.textContent()).toBe("Controlled delegated execution failure");
  });
});

test("Chef questions reject blank answers with focus, deliver selected and custom answers, and durably recover after denial", async () => {
  test.skip(process.platform === "win32", "Controlled Claude CLI fixture uses a POSIX executable");
  test.setTimeout(120_000);
  await withDesktop(async (desktop) => {
    const { window } = await openControlledConversation(desktop, "fixture:questions");

    const approval = window.getByRole("region", { name: "Agent approval", exact: true });
    const option = approval.getByRole("group", { name: "Which fixture option?", exact: true });
    const sendAnswers = approval.getByRole("button", { name: "Send answers", exact: true });
    const reply = window.getByRole("article", { name: "claude message", exact: true });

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
    await desktop.screenshot(test.info().outputPath("conversation-chef-questions-200-percent.png"));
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

    if (snapshot.type !== "snapshot") throw new Error("Expected durable question Thread");
    const thread = snapshot.snapshot.threads[0];

    if (!thread) throw new Error("Expected question Thread");
    const history = await window.evaluate(
      (threadId) => globalThis.window.chef.request({ type: "conversation", threadId, after: 0 }),
      thread.id,
    );

    if (history.type !== "conversation-state") throw new Error("Expected durable decisions");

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
    test.skip(
      process.platform === "win32",
      "Controlled Claude CLI fixture uses a POSIX executable",
    );

    test.setTimeout(120_000);
    await withDesktop(async (desktop) => {
      const { window, gate } = await openControlledConversation(
        desktop,
        `fixture:reveal-gated fixture:reveal-${scenario.outcome}`,
      );

      await window.emulateMedia({ reducedMotion: scenario.motion });

      const reply = window.getByRole("article", { name: "claude message", exact: true });
      const stop = window.getByRole("button", { name: "Stop agent", exact: true });
      const guide = reply.getByRole("link", { name: "Read the guide", exact: true });
      await writeFile(`${gate}.reveal-start`, "");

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

      await writeFile(`${gate}.reveal-next`, "");

      await expect(reply).toContainText("A second streamed paragraph arrives.");
      await expect(reply).toContainText(
        "Entities & escapes *literal* and café \u{1f469}\u{1f3fd}\u200d\u{1f4bb} remain intact.",
      );

      await expect(reply.locator("pre code")).toHaveText('const answer = "ready";\n');
      await expect(stop).toBeEnabled();
      await expect(guide).toBeFocused();
      expect(await window.evaluate(() => globalThis.window.getSelection()?.toString())).toBe(
        "Read the guide",
      );

      await desktop.screenshot(
        test.info().outputPath(`conversation-streamed-partial-${scenario.motion}.png`),
      );

      await writeFile(`${gate}.reveal-finish`, "");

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

      expect(await reply.locator("pre code").textContent()).toBe(
        'const answer = "ready";\nreturn answer;\n',
      );

      await expect(stop).toHaveCount(0);

      await desktop.screenshot(
        test
          .info()
          .outputPath(`conversation-streamed-final-${scenario.motion}-${scenario.outcome}.png`),
      );

      await window.reload();

      await expect(reply).toBeVisible();

      expect(await reply.textContent()).toContain(
        "The final received sentence must remain readable.",
      );

      expect(await reply.locator("pre code").textContent()).toBe(
        'const answer = "ready";\nreturn answer;\n',
      );
    });
  });
}

test("primary SDK tools start after preparation, keep collapsed-message navigation reachable, and replay real results once per Run", async () => {
  test.skip(process.platform === "win32", "Controlled Claude CLI fixture uses a POSIX executable");
  test.setTimeout(180_000);
  await withDesktop(async (desktop) => {
    const { window, gate, launchEnvironment } = await openControlledConversation(
      desktop,
      "fixture:primary-tools",
    );

    const activity = window.getByRole("region", { name: "Agent activity", exact: true });
    const transcript = window.getByRole("region", { name: "Conversation transcript", exact: true });
    const proof = (name: string) =>
      path.join(process.env.CHEF_CHAT_PROOF_DIR ?? test.info().outputDir, name);

    const composer = window.getByRole("form", { name: "Send message", exact: true });
    const runStatus = window.locator("header").getByRole("status");
    const stop = window.getByRole("button", { name: "Stop agent", exact: true });

    await expect(stop).toHaveCount(1);

    await expect(stop).toBeEnabled();
    await expect(runStatus).toHaveCount(1);
    await expect(runStatus).toBeVisible();
    await expect(transcript.getByRole("status")).toHaveCount(0);
    await expect(activity).toHaveCount(0);

    await expect(runStatus).toHaveCount(1);
    await expect(transcript.getByRole("status")).toHaveCount(0);
    await expect(transcript.getByRole("log")).toHaveAttribute("aria-busy", "true");
    await expect(activity).toHaveCount(0);
    await expect(
      window.getByText("The primary response arrived after the tool results.", { exact: true }),
    ).toHaveCount(0);

    await writeFile(`${gate}.primary-start`, "");

    await expect(activity).toBeVisible();
    await expect(activity.getByRole("listitem")).toHaveCount(0);
    await expect(activity.getByRole("status")).toContainText("1 tool");

    await openLiveActivity(activity);

    await expect(activity.getByRole("listitem")).toHaveCount(1);
    await expect(activity.getByRole("listitem")).toContainText("Read");
    await expect(activity.getByRole("listitem")).toContainText("Receiving input");

    await writeFile(`${gate}.primary-input`, "");

    await expect(activity.getByRole("listitem")).toContainText("/workspace/src/main.ts");
    await expect(activity.getByRole("listitem")).toContainText("Running");
    await expect(activity.getByText("Completed", { exact: true })).toHaveCount(0);

    await window.reload();
    await openLiveActivity(activity);

    await expect(activity.getByRole("listitem")).toHaveCount(1);
    await expect(activity.getByRole("listitem")).toContainText("Running");

    await desktop.screenshot(proof("primary-tool-running-before-answer.png"));

    await writeFile(`${gate}.primary-result`, "");

    await expect(activity.getByRole("listitem")).toHaveCount(5);
    await expect(activity.getByText("projectConversation", { exact: false })).toBeVisible();
    await expect(activity.getByText("bun run typecheck", { exact: false })).toBeVisible();
    await expect(activity.getByText("custom_workspace_probe", { exact: true })).toBeVisible();
    await expect(activity).not.toContainText("/private/child-only.ts");
    await expect(activity).not.toContainText("private-argument-not-for-activity");
    await expect(activity).not.toContainText("private-source-not-for-activity");
    await expect(activity).not.toContainText("Private tool result");

    await desktop.screenshot(proof("primary-tools-live.png"));

    const threadRoute = await window.evaluate(() => location.hash);
    await window.getByRole("link", { name: "Settings", exact: true }).click();
    await window.getByRole("link", { name: "Appearance", exact: true }).click();
    await window
      .getByRole("group", { name: "Color theme" })
      .getByRole("button", { name: "Dark", exact: true })
      .click();

    await window.evaluate((route) => {
      location.hash = route;
    }, threadRoute);

    await openLiveActivity(activity);

    for (const viewport of [
      { width: 720, height: 600, zoom: 1, name: "narrow" },
      { width: 1280, height: 900, zoom: 2, name: "200-percent" },
    ]) {
      await desktop.resize(viewport.width, viewport.height, viewport.zoom);

      await expect(activity.getByText("custom_workspace_probe", { exact: true })).toBeVisible();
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
    await writeFile(`${gate}.primary-rest`, "");

    await expect(activity.getByRole("listitem").filter({ hasText: "Edit" })).toContainText(
      "Failed",
    );

    await expect(
      window.getByText("The primary response arrived after the tool results.", { exact: true }),
    ).toHaveCount(0);

    await desktop.screenshot(proof("primary-tool-error-before-answer.png"));
    await writeFile(`${gate}.primary-answer`, "");
    const summary = activity.getByRole("button", {
      name: "5 tools · 4 completed · 1 failed",
      exact: true,
    });

    await expect(summary).toHaveAttribute("aria-expanded", "true");
    await expect(
      window.getByRole("article", { name: "claude message", exact: true }).last(),
    ).toContainText("The primary response arrived after the tool results.");

    await summary.click();

    await expect(summary).toHaveAttribute("aria-expanded", "false");

    const pane = window.getByRole("region", { name: "Chat pane", exact: true });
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
    const reply = transcript.getByRole("article", { name: "claude message", exact: true });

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
    await pane.getByRole("button", { name: "Pane actions for Chat", exact: true }).click();
    await window.getByRole("menuitem", { name: "Split below", exact: true }).click();
    await window.getByRole("button", { name: "Add Changes tab", exact: true }).click();
    await expectNoPaneScrollAbove(transcript, pane);
    await expectReachableWithoutScrolling(draft);
    await expectReachableWithoutScrolling(send);
    await expectReachableWithoutScrolling(latestMessage);
    await latestMessage.focus();
    await latestMessage.press("Enter");

    await expect(summary).toHaveAttribute("aria-expanded", "false");

    await desktop.screenshot(proof("primary-tools-collapsed-chat-changes-short-split.png"));
    await window.getByRole("button", { name: "Pane actions for Changes 1", exact: true }).click();
    await window.getByRole("menuitem", { name: "Close pane", exact: true }).click();
    await desktop.resize(1280, 900);

    await summary.focus();
    await summary.press("Enter");

    await expect(activity.getByRole("listitem")).toHaveCount(5);
    await expect(activity.getByRole("listitem").filter({ hasText: "Edit" })).toContainText(
      "Failed",
    );

    await desktop.screenshot(proof("primary-tools-completed-with-error.png"));
    await window.reload();

    await expect(activity).toHaveCount(1);

    await summary.click();

    await expect(activity.getByRole("listitem")).toHaveCount(5);

    await window.getByLabel("Message", { exact: true }).fill("fixture:primary-cancel");
    await window.getByRole("button", { name: "Send message", exact: true }).click();

    await expect(activity).toHaveCount(2);

    const stopped = activity.last();

    await openLiveActivity(stopped);

    await expect(stopped.getByRole("listitem")).toContainText("sleep 3600");
    await expect(stopped.getByRole("listitem")).toContainText("Running");

    await window.getByRole("button", { name: "Stop agent", exact: true }).click();
    const stoppedSummary = stopped.getByRole("button", { name: "1 tool · Stopped", exact: true });

    await expect(stoppedSummary).toBeVisible();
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

    await openLiveActivity(activity.last());

    await expect(activity.last().getByRole("listitem")).toContainText("Running");

    await desktop.close();
    await desktop.stopDaemon();
    const reopened = await desktop.launch(launchEnvironment);
    await reopened.emulateMedia({ reducedMotion: "reduce" });
    const restored = reopened.getByRole("region", { name: "Agent activity", exact: true });

    await expect(restored).toHaveCount(3);
    await expect(
      restored.getByRole("button", { name: "5 tools · 4 completed · 1 failed", exact: true }),
    ).toBeVisible();

    await expect(
      restored.getByRole("button", { name: "1 tool · Stopped", exact: true }),
    ).toBeVisible();

    await restored
      .last()
      .getByRole("button", { name: "1 tool · Interrupted", exact: true })
      .click();

    await expect(restored.last().getByRole("listitem")).toContainText("Interrupted");
    await expect(restored.last().getByRole("listitem")).not.toContainText("Completed");

    await desktop.screenshot(proof("primary-tool-interrupted-after-restart.png"));
  });
});

test("a primary Run folds its narration and tools into one collapsed activity in the order the agent produced them, also after replay", async () => {
  test.skip(process.platform === "win32", "Controlled Claude CLI fixture uses a POSIX executable");
  test.setTimeout(120_000);
  await withDesktop(async (desktop) => {
    const { window } = await openControlledConversation(desktop, "fixture:interleaved");
    const log = window
      .getByRole("region", { name: "Conversation transcript", exact: true })
      .getByRole("log");

    const sections = log.locator(
      ':scope > article[data-from="assistant"], :scope > section[aria-label="Agent activity"]',
    );

    const activity = log.getByRole("region", { name: "Agent activity", exact: true });
    const answers = log.locator('article[data-from="assistant"]');
    const work = [
      "I read the entry point first.",
      "Read",
      "Then I search for its callers.",
      "Grep",
    ];

    for (const reload of [false, true]) {
      if (reload) await window.reload();

      await expect(sections).toHaveCount(2);
      await expect(sections.first()).toHaveAttribute("aria-label", "Agent activity");
      await expect(sections.last()).toContainText("The entry point has one caller.");
      await expect(answers).toHaveCount(1);
      await expect(activity.getByRole("listitem")).toHaveCount(0);

      const summary = activity.getByRole("button", { name: "2 tools · 2 completed", exact: true });

      await expect(summary).toHaveAttribute("aria-expanded", "false");

      await summary.click();

      const steps = activity.getByRole("listitem");

      await expect(steps).toHaveCount(work.length);

      for (const [index, text] of work.entries())
        await expect(steps.nth(index)).toContainText(text);
    }

    await desktop.screenshot(
      path.join(process.env.CHEF_CHAT_PROOF_DIR ?? test.info().outputDir, "interleaved.png"),
    );
  });
});

test("primary tool approval shows its correlated wait and denial remains a failed result after parent success", async () => {
  test.skip(process.platform === "win32", "Controlled Claude CLI fixture uses a POSIX executable");
  test.setTimeout(120_000);
  await withDesktop(async (desktop) => {
    const { window } = await openControlledConversation(desktop, "fixture:primary-approval");
    const activity = window.getByRole("region", { name: "Agent activity", exact: true });
    const approval = window.getByRole("region", { name: "Agent approval", exact: true });
    const proof = (name: string) =>
      path.join(process.env.CHEF_CHAT_PROOF_DIR ?? test.info().outputDir, name);

    await expect(activity.getByRole("status")).toHaveText("Waiting for your approval");
    await expect(activity.getByRole("listitem")).toHaveCount(0);

    await openLiveActivity(activity);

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
        threadId: waiting.lastThreadId,
        conversationId: waiting.lastThreadId,
        status: "awaiting-approval",
      },
    ]);

    const sidebarThread = window
      .getByRole("navigation", { name: "Main", exact: true })
      .getByRole("link", {
        name: waiting.threads.find((thread) => thread.id === waiting.lastThreadId)?.name ?? "",
        exact: true,
      });

    await expect(sidebarThread).toHaveAccessibleDescription(/^Waiting for your approval/);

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
    await openLiveActivity(activity);

    await expect(activity.getByRole("listitem")).toHaveCount(1);
    await expect(activity.getByRole("listitem")).toContainText("Waiting for your approval");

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
    const summary = activity.getByRole("button", { name: "1 tool · 1 failed", exact: true });

    await expect(summary).toHaveAttribute("aria-expanded", "true");
    await expect(activity.getByRole("listitem")).toContainText("Failed");
    await expect(
      window.getByRole("article", { name: "claude message", exact: true }).last(),
    ).toContainText("The requested tool was denied.");

    await expect
      .poll(async () =>
        JSON.parse((await window.evaluate(() => document.body.dataset.recordedActivity)) ?? "null"),
      )
      .toEqual([
        waiting.activity,
        [
          {
            threadId: waiting.lastThreadId,
            conversationId: waiting.lastThreadId,
            status: "running",
          },
        ],
        [],
      ]);

    expect((await activitySnapshot()).activity).toEqual([]);

    await expect(sidebarThread).not.toHaveAccessibleDescription(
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
  test.skip(process.platform === "win32", "Controlled Claude CLI fixture uses a POSIX executable");
  test.setTimeout(120_000);
  await withDesktop(async (desktop) => {
    const repository = path.join(desktop.directory, "projects", "pantry");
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

    await mkdir(repository, { recursive: true });
    git("init", "--initial-branch=main");
    await writeFile(path.join(repository, "README.md"), "Pantry\n");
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

    const prompt = "fixture:primary-approval";
    const { window } = await openControlledConversation(desktop, prompt, {}, [
      { type: "local", path: repository },
    ]);

    const approval = window.getByRole("region", { name: "Agent approval", exact: true });
    const messages = window.getByRole("article", { name: "claude message", exact: true });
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
    await expect(
      window.getByText("Claude Code needs your decision before continuing."),
    ).toHaveCount(0);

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
  test.skip(process.platform === "win32", "Controlled Claude CLI fixture uses a POSIX executable");
  test.setTimeout(90_000);
  await withDesktop(async (desktop) => {
    const fixture = await installClaudeFixture(desktop.directory);
    await symlink(process.execPath, path.join(fixture.binDirectory, "node"));
    const gitExecutable = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    await symlink(gitExecutable, path.join(fixture.binDirectory, "git"));
    const repository = path.join(desktop.directory, "projects", "kitchen");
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

    await mkdir(path.join(repository, "src"), { recursive: true });
    git("init", "--initial-branch=main");
    await writeFile(path.join(repository, "src", "recipe.ts"), "export const salt = 1;\n");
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

    const window = await desktop.launch({
      PATH: fixture.binDirectory,
      CHEF_NODE_EXECUTABLE: process.execPath,
      CHEF_FIXTURE_PID_FILE: fixture.pidFile,
      CHEF_FIXTURE_LOG_FILE: fixture.logFile,
    });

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
    const account = created.snapshot.agentAccounts.find(
      (item) => item.harnessId === "claude" && item.configDirectory === null,
    );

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
      type: "start-conversation",
      projectId: project.id,
      agentAccountId: account.id,
      mode: "checkout",
      prompt: "Review the plating in @kitchen and @recipe.ts",
      model: null,
      effort: null,
      fastMode: false,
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

    if (started.type !== "conversation-started") throw new Error("Expected a conversation");
    await window.evaluate((id) => {
      location.hash = `/threads/${id}`;
    }, started.threadId);

    const message = window.getByRole("article", { name: "You message", exact: true });
    const mentions = message.locator('[data-slot="composer-mention"]');
    const files = message.getByRole("list", { name: "Attached files", exact: true });

    await expect(message).toContainText("Review the plating in");
    await expect(message).not.toContainText("@kitchen");
    await expect(mentions).toHaveCount(2);
    await expect(mentions.nth(0)).toContainText(kitchen.name);
    await expect(mentions.nth(1)).toContainText("recipe.ts");
    await expect(mentions.nth(1)).toContainText("src/recipe.ts");
    await expect(files.getByRole("listitem")).toHaveCount(1);
    await expect(files.getByRole("listitem").nth(0)).toContainText("notes.txt");
    await expect(files.getByRole("listitem").nth(0)).toContainText("10 B");

    const images = message.getByRole("list", { name: "Attached images", exact: true });
    const open = images.getByRole("button", { name: "Open image plating.png", exact: true });

    await expect(images.getByRole("listitem")).toHaveCount(1);
    await expect(open).toBeVisible();
    await expect
      .poll(() => images.locator("img").evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBe(1);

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
  test.skip(process.platform === "win32", "Controlled Claude CLI fixture uses a POSIX executable");
  test.setTimeout(90_000);
  await withDesktop(async (desktop) => {
    const fixture = await installClaudeFixture(desktop.directory);
    await symlink(process.execPath, path.join(fixture.binDirectory, "node"));
    const gitExecutable = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    await symlink(gitExecutable, path.join(fixture.binDirectory, "git"));
    const repository = path.join(desktop.directory, "projects", "kitchen");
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

    await mkdir(path.join(repository, "src"), { recursive: true });
    git("init", "--initial-branch=main");
    await writeFile(path.join(repository, "src", "recipe.ts"), "export const salt = 1;\n");
    await mkdir(path.join(repository, ".claude", "skills", "better-ui"), { recursive: true });
    await writeFile(
      path.join(repository, ".claude", "skills", "better-ui", "SKILL.md"),
      "---\nname: better-ui\ndescription: Polish UI details\n---\nCheck spacing twice.\n",
    );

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

    const window = await desktop.launch({
      PATH: fixture.binDirectory,
      CHEF_NODE_EXECUTABLE: process.execPath,
      CHEF_FIXTURE_PID_FILE: fixture.pidFile,
      CHEF_FIXTURE_LOG_FILE: fixture.logFile,
    });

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

    const account = created.snapshot.agentAccounts.find(
      (item) => item.harnessId === "claude" && item.configDirectory === null,
    );

    if (!kitchen || !account) throw new Error("Expected a repository and account");
    const started = await window.evaluate((command) => globalThis.window.chef.request(command), {
      type: "start-conversation",
      projectId: created.projectId,
      agentAccountId: account.id,
      mode: "checkout",
      prompt: "Taste the dish in @kitchen",
      model: null,
      effort: null,
      fastMode: false,
      approvalMode: "ask",
      context: {
        mentions: [
          { start: 18, end: 26, target: { type: "repository", repositoryId: kitchen.id } },
        ],
        attachmentIds: [],
      },
    } as const);

    if (started.type !== "conversation-started") throw new Error("Expected a conversation");
    await window.evaluate((id) => {
      location.hash = `/threads/${id}`;
    }, started.threadId);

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
    await expect(draft).not.toContainText("@kit");

    await draft.pressSequentially("with @recipe");
    const file = menu
      .getByRole("group", { name: "Files", exact: true })
      .getByRole("option", { name: /kitchen\/src\/recipe\.ts/ });

    await expect(file).toBeVisible();

    await draft.press("Enter");

    await expect(mention("recipe.ts")).toBeVisible();
    await expect(draft).not.toContainText("@recipe");

    await draft.pressSequentially("in red /better");
    const skills = window.getByRole("listbox", { name: "Skills and actions", exact: true });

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

    await draft.press("Enter");

    const sent = window.getByRole("article", { name: "You message", exact: true }).nth(1);
    const sentMentions = sent.locator('[data-slot="composer-mention"]');

    await expect(sent).toContainText("Season it");
    await expect(sent).not.toContainText("@kit");
    await expect(sentMentions).toHaveCount(4);
    await expect(sentMentions.nth(0)).toContainText("kitchen");
    await expect(sentMentions.nth(1)).toContainText("src/recipe.ts");
    await expect(sentMentions.nth(2)).toContainText("better-ui");
    await expect(sentMentions.nth(3)).toContainText("plating.png");
    await expect(sent.getByRole("list", { name: "Attached images", exact: true })).toHaveCount(0);

    await sent.getByRole("button", { name: "Open image plating.png", exact: true }).click();
    const preview = window.getByRole("dialog", { name: "plating.png", exact: true });

    await expect(preview.getByRole("img", { name: "plating.png", exact: true })).toBeVisible();

    await window.keyboard.press("Escape");

    await expect(draft).toHaveText("");
    await expect(mention("plating.png")).toHaveCount(0);
  });
});

test("the composer mentions a folder with @ and another Thread with #, and the agent receives both", async () => {
  test.skip(process.platform === "win32", "Controlled Claude CLI fixture uses a POSIX executable");
  test.setTimeout(90_000);
  await withDesktop(async (desktop) => {
    const fixture = await installClaudeFixture(desktop.directory);
    await symlink(process.execPath, path.join(fixture.binDirectory, "node"));
    const gitExecutable = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    await symlink(gitExecutable, path.join(fixture.binDirectory, "git"));
    const repository = path.join(desktop.directory, "projects", "kitchen");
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

    await mkdir(path.join(repository, "packages", "ui"), { recursive: true });
    git("init", "--initial-branch=main");
    await writeFile(path.join(repository, "packages", "ui", "button.ts"), "export {};\n");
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

    const window = await desktop.launch({
      PATH: fixture.binDirectory,
      CHEF_NODE_EXECUTABLE: process.execPath,
      CHEF_FIXTURE_PID_FILE: fixture.pidFile,
      CHEF_FIXTURE_LOG_FILE: fixture.logFile,
    });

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
    const account = created.snapshot.agentAccounts.find(
      (item) => item.harnessId === "claude" && item.configDirectory === null,
    );

    if (!account) throw new Error("Expected an account");
    const start = (prompt: string) =>
      window.evaluate((command) => globalThis.window.chef.request(command), {
        type: "start-conversation",
        projectId: created.projectId,
        agentAccountId: account.id,
        mode: "checkout",
        prompt,
        model: null,
        effort: null,
        fastMode: false,
        approvalMode: "ask",
        context: { mentions: [], attachmentIds: [] },
      } as const);

    const earlier = await start("Taste the soup base");

    if (earlier.type !== "conversation-started") throw new Error("Expected a conversation");
    const current = await start("Plan the menu");

    if (current.type !== "conversation-started") throw new Error("Expected a conversation");
    await window.evaluate(
      (threadId) =>
        globalThis.window.chef.request({ type: "rename-thread", threadId, name: "Soup tasting" }),
      earlier.threadId,
    );

    for (const threadId of [earlier.threadId, current.threadId]) {
      await window.evaluate((id) => {
        location.hash = `/threads/${id}`;
      }, threadId);

      await expect(
        window.getByRole("article", { name: "claude message", exact: true }).first(),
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
    await expect(draft).not.toContainText("@packages");

    await draft.pressSequentially("like #soup");
    const threads = window.getByRole("listbox", { name: "Threads", exact: true });

    await expect(threads.getByRole("option")).toHaveCount(1);
    await expect(threads.getByRole("option", { name: /^Soup tasting/ })).toBeVisible();

    await draft.press("Enter");

    await expect(mention("thread")).toContainText("Soup tasting");
    await expect(draft).not.toContainText("#soup");

    await draft.pressSequentially("#plan");

    await expect(threads).toHaveCount(0);

    for (let index = 0; index < "#plan".length; index += 1) await draft.press("Backspace");

    await desktop.screenshot(test.info().outputPath("folder-and-thread-mentions.png"));
    await draft.press("Enter");

    const sent = window.getByRole("article", { name: "You message", exact: true }).nth(1);
    const sentMentions = sent.locator('[data-slot="composer-mention"]');

    await expect(sentMentions).toHaveCount(2);
    await expect(sentMentions.nth(0)).toHaveAttribute("data-kind", "folder");
    await expect(sentMentions.nth(1)).toHaveAttribute("data-kind", "thread");
    await expect(sentMentions.nth(1)).toContainText("Soup tasting");

    // SAFETY: the controlled CLI writes one JSON record per line with these fields.
    const prompts = async () =>
      (await readFile(fixture.logFile, "utf8"))
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line) as { kind: string; prompt?: string })
        .flatMap((entry) => (entry.kind === "prompt" && entry.prompt ? [entry.prompt] : []));

    await expect
      .poll(async () => (await prompts()).some((item) => item.includes("Restyle")))
      .toBe(true);

    const prompt = (await prompts()).findLast((item) => item.includes("Restyle"))!;

    expect(prompt).toMatch(
      /- "@ui" means the folder \S+\/kitchen\/packages\/ui \(Repository kitchen\)/,
    );

    const transcript =
      /- "#Soup tasting" means the other Chef Thread "Soup tasting"; its conversation so far is in (\S+\.md)/.exec(
        prompt,
      )?.[1];

    expect(transcript).toBeDefined();

    const recorded = await readFile(transcript!, "utf8");

    expect(recorded).toContain("Taste the soup base");
    expect(recorded).toContain("Fixture streamed reply.");
    expect(recorded).not.toContain("Plan the menu");
  });
});
