import { execFileSync } from "node:child_process";
import { mkdir, rename, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { installClaudeFixture } from "./claude-fixture";
import { withDesktop } from "./desktop-fixture";

test("New Thread uses prompt mentions, preserves unavailable-harness drafts, and supports an empty Project", async () => {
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

    await expect(window.getByRole("combobox", { name: "Project", exact: true })).toContainText(
      "Conversation Project",
    );

    await expect(prompt).toBeFocused();
    await expect(form.getByRole("combobox", { name: "Repository", exact: true })).toHaveCount(0);
    await expect(form.getByLabel("Thread name", { exact: true })).toHaveCount(0);
    await expect(form.getByLabel("Branch name", { exact: true })).toHaveCount(0);

    await prompt.fill("Review @");
    const suggestions = window
      .getByRole("listbox", { name: "Repositories", exact: true })
      .getByRole("option");

    await expect(suggestions).toHaveCount(2);

    await prompt.press("Shift+Enter");

    await expect(prompt).toHaveValue("Review @\n");
    await expect(suggestions).toHaveCount(0);

    await prompt.fill("Review @");
    await prompt.press("Shift+Tab");

    await expect(window.getByRole("combobox", { name: "Project", exact: true })).toBeFocused();
    await expect(prompt).toHaveValue("Review @");
    await expect(suggestions).toHaveCount(0);

    await window.getByRole("combobox", { name: "Project", exact: true }).press("Tab");

    await expect(prompt).toBeFocused();
    await expect(suggestions).toHaveCount(2);

    const frontendIndex = (await suggestions.allTextContents()).findIndex((value) =>
      value.startsWith("@frontend"),
    );

    if (frontendIndex < 0) throw new Error("Expected the frontend repository suggestion");
    await prompt.press("ArrowDown");
    await prompt.press("ArrowUp");

    for (let index = 0; index < frontendIndex; index += 1) await prompt.press("ArrowDown");

    await expect(suggestions.nth(frontendIndex)).toHaveAttribute("aria-selected", "true");

    await prompt.press("Enter");

    await expect(prompt).toHaveValue("Review @frontend ");
    await expect(prompt).toBeFocused();
    await expect(window.getByRole("listbox", { name: "Repositories", exact: true })).toHaveCount(0);

    await prompt.press("Shift+Enter");

    await expect(prompt).toHaveValue("Review @frontend \n");

    await form.getByRole("combobox", { name: "Workspace", exact: true }).click();
    await window.getByRole("option", { name: "Existing checkout", exact: true }).click();

    await expect(form.getByRole("combobox", { name: "Harness", exact: true })).toBeDisabled();

    await form.getByRole("button", { name: "Start conversation", exact: true }).click();

    await expect(window.getByRole("alert")).toContainText(
      "Install and sign in to a supported harness",
    );

    await expect(prompt).toHaveValue("Review @frontend \n");
    await expect(prompt).toBeFocused();
    await expect(
      window.getByRole("link", { name: "Open Tools settings", exact: true }),
    ).toBeVisible();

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

    await expect(prompt).toHaveValue("Review @frontend \n");
    await expect(window.getByRole("alert")).toContainText(
      "Repository mentions came from another Project",
    );

    await form.getByRole("button", { name: "Start conversation", exact: true }).click();

    await expect(prompt).toBeFocused();

    await prompt.fill("Review @");
    await prompt.press("Enter");

    await expect(prompt).toHaveValue("Review @frontend ");
    await expect(
      window.getByText("Repository mentions came from another Project.", { exact: false }),
    ).toHaveCount(0);

    expect(state.snapshot.threads).toEqual([]);

    await window.getByRole("link", { name: "Settings", exact: true }).click();
    await window.goBack();

    await expect(prompt).toHaveValue("");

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
    await expect(
      window.getByText(
        "This Project has no repositories. The conversation can start without repository context.",
        { exact: true },
      ),
    ).toBeVisible();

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
    await expect(form.getByRole("combobox", { name: "Workspace", exact: true })).toBeInViewport();
    await expect(form.getByRole("combobox", { name: "Harness", exact: true })).toBeInViewport();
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

    const tools = window.getByRole("link", { name: "Open Tools settings", exact: true });
    await tools.scrollIntoViewIfNeeded();

    await expect(tools).toBeInViewport();
    await expect(
      window.getByRole("button", { name: "Refresh harnesses", exact: true }),
    ).toBeInViewport();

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
    const harness = window.getByRole("combobox", { name: "Harness", exact: true });

    await expect(harness).toContainText("Claude");

    await harness.click();
    await window.getByRole("option", { name: /^Claude/ }).click();
    const initial = "fixture:no-repositories fixture:approval";
    await window.getByLabel("Prompt", { exact: true }).fill(initial);
    const executable = path.join(fixture.binDirectory, "claude");
    await rename(executable, `${executable}-paused`);
    await window.getByRole("button", { name: "Refresh harnesses", exact: true }).click();

    await expect(harness).toBeDisabled();
    await expect(harness).toContainText("Claude");

    await window.getByRole("button", { name: "Start conversation", exact: true }).click();

    await expect(window.getByRole("alert")).toContainText("Claude");
    await expect(harness).toContainText("Claude");
    await expect(window.getByLabel("Prompt", { exact: true })).toHaveValue(initial);

    const failed = await window.evaluate(() =>
      globalThis.window.chef.request({ type: "snapshot" }),
    );

    if (failed.type !== "snapshot") throw new Error("Expected authoritative snapshot");

    expect(failed.snapshot.threads).toEqual([]);

    await rename(`${executable}-paused`, executable);
    await window.getByRole("button", { name: "Refresh harnesses", exact: true }).click();

    await expect(harness).toBeEnabled();

    await window.getByRole("button", { name: "Start conversation", exact: true }).click();
    const approval = window.getByRole("region", { name: "Agent approval", exact: true });

    await expect(approval).toBeVisible();
    await expect(window.getByRole("article", { name: "You message", exact: true })).toContainText(
      initial,
    );

    await approval.getByText("Review request details", { exact: true }).click();
    await desktop.screenshot(test.info().outputPath("conversation-approval.png"));

    await approval.getByRole("button", { name: "Allow this request", exact: true }).click();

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

    await window
      .locator("summary")
      .filter({ hasText: /^Terminal$/ })
      .click();

    await expect(window.getByRole("button", { name: "Open terminal", exact: true })).toHaveCount(0);
    await expect(
      window.getByText(
        "This thread has no prepared workspace. A terminal needs a Repository workspace.",
        { exact: true },
      ),
    ).toBeVisible();

    await window
      .locator("summary")
      .filter({ hasText: /^Terminal$/ })
      .click();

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

    await expect(window.getByLabel("Prompt", { exact: true })).toHaveValue("");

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
