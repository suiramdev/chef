import { execFileSync } from "node:child_process";
import { readFile, symlink } from "node:fs/promises";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { installClaudeFixture } from "./claude-fixture";
import { withDesktop } from "./desktop-fixture";

test("message actions copy, quote, time and rewind prompts and responses", async () => {
  test.skip(process.platform === "win32", "Controlled Claude CLI fixture uses a POSIX executable");
  test.setTimeout(120_000);
  await withDesktop(async (desktop) => {
    const fixture = await installClaudeFixture(desktop.directory);
    await symlink(process.execPath, path.join(fixture.binDirectory, "node"));
    const gitExecutable = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    await symlink(gitExecutable, path.join(fixture.binDirectory, "git"));

    const window = await desktop.launch({
      PATH: fixture.binDirectory,
      CHEF_NODE_EXECUTABLE: process.execPath,
      CHEF_FIXTURE_PID_FILE: fixture.pidFile,
      CHEF_FIXTURE_LOG_FILE: fixture.logFile,
    });

    await window.emulateMedia({ reducedMotion: "reduce" });
    const project = await window.evaluate(() =>
      globalThis.window.chef.request({
        type: "create-project",
        name: "Message actions",
        sources: [],
      }),
    );

    if (project.type !== "project-created") throw new Error("Expected a real Project");
    await window.getByRole("link", { name: "New thread", exact: true }).click();
    const harness = window.getByRole("button", { name: /^Model: / });

    await expect(harness).toHaveAccessibleName(/^Model: Claude/);

    await harness.click();
    const picker = window.getByRole("dialog", { name: "Choose model", exact: true });
    await picker.getByRole("button", { name: /^Claude/ }).click();
    await picker.getByRole("option", { name: "Default (Fixture Opus)", exact: true }).click();
    await window.getByLabel("Prompt", { exact: true }).fill("Where is the flour?");
    await window.getByRole("button", { name: "Start conversation", exact: true }).click();
    const complete = window.getByRole("status").filter({ hasText: /^Response complete$/ });

    await expect(complete).toBeVisible();

    const composer = window.getByLabel("Message", { exact: true });
    await composer.fill("And the sugar?");
    await window.getByRole("button", { name: "Send message", exact: true }).click();
    const prompts = window.getByRole("article", { name: "You message", exact: true });
    const responses = window.getByRole("article", { name: "claude message", exact: true });

    await expect(responses).toHaveCount(2);
    await expect(complete).toBeVisible();

    const firstResponse = responses.first().getByRole("toolbar", { name: "Message actions" });
    const sent = firstResponse.locator("time");

    await expect(sent).toHaveAttribute("datetime", /^\d{4}-\d{2}-\d{2}T/);
    await expect(sent).toHaveText(/\d{2}:\d{2}/);

    await responses.first().hover();
    await desktop.screenshot(test.info().outputPath("message-actions.png"), responses.first());

    await prompts.first().getByRole("button", { name: "Copy message", exact: true }).click();

    await expect(
      prompts.first().getByRole("button", { name: "Copied", exact: true }),
    ).toBeVisible();

    expect(await window.evaluate(() => navigator.clipboard.readText())).toBe("Where is the flour?");

    await firstResponse.getByRole("button", { name: "Reply", exact: true }).click();

    const chips = composer.locator('[data-slot="composer-mention"]');

    await expect(composer).toBeFocused();
    await expect(chips).toHaveCount(1);
    await expect(chips.first()).toContainText("Fixture streamed reply.");

    await composer.fill("");

    await expect(chips).toHaveCount(0);

    const latestRewind = responses
      .last()
      .getByRole("button", { name: /^Rewind to here\. Nothing follows this response/ });

    await expect(latestRewind).toHaveAttribute("aria-disabled", "true");

    await prompts.last().getByRole("button", { name: "Rewind to here", exact: true }).click();

    const confirm = window.getByRole("alertdialog", { name: "Rewind the conversation?" });
    await confirm.getByRole("button", { name: "Rewind", exact: true }).click();

    await expect(confirm).toBeHidden();
    await expect(prompts).toHaveCount(1);
    await expect(responses).toHaveCount(1);
    await expect(composer).toHaveText("And the sugar?");
    await expect(composer).toBeFocused();

    await window.getByRole("button", { name: "Send message", exact: true }).click();

    await expect(responses).toHaveCount(2);
    await expect(complete).toBeVisible();

    const forks = (await readFile(fixture.logFile, "utf8"))
      .split("\n")
      .filter((line) => line.includes('"kind":"spawn"') && line.includes('"--fork-session"'));

    expect(forks).toHaveLength(1);
    expect(forks[0]).toContain('"--resume-session-at=');

    const caretAtEnd = () =>
      window.evaluate(() => {
        const selection = getSelection();
        const root = document.querySelector('[data-slot="composer-input"]');

        if (!selection?.focusNode || !root?.contains(selection.focusNode)) return false;
        const rest = document.createRange();
        rest.selectNodeContents(root);
        rest.setStart(selection.focusNode, selection.focusOffset);

        return rest.toString().trim() === "";
      });

    const replyTo = async (message: typeof responses) => {
      await message.hover();
      await message
        .getByRole("toolbar", { name: "Message actions" })
        .getByRole("button", { name: "Reply", exact: true })
        .click();

      await expect.poll(caretAtEnd).toBe(true);
    };

    await replyTo(responses.first());

    await expect(chips).toHaveCount(1);

    await window.keyboard.type("which shelf? And ");
    await replyTo(prompts.first());

    await expect(chips).toHaveCount(2);

    await window.keyboard.type("why ask?");

    await expect(composer).toHaveText(
      /^Fixture streamed reply\..* which shelf\? And Where is the flour\?.* why ask\?$/,
    );

    await expect(composer).toBeFocused();

    await desktop.screenshot(test.info().outputPath("pending-reply.png"));

    await window.getByRole("button", { name: "Send message", exact: true }).click();

    await expect(responses).toHaveCount(3);
    await expect(chips).toHaveCount(0);

    const sentChips = prompts.last().locator('[data-slot="composer-mention"]');

    await expect(sentChips).toHaveCount(2);
    await expect(sentChips.first()).toContainText("Fixture streamed reply.");
    await expect(sentChips.last()).toContainText("Where is the flour?");
    await expect(prompts.last()).toContainText("why ask?");
    await expect
      .poll(async () => readFile(fixture.logFile, "utf8"))
      .toContain("replying to this excerpt of one of your earlier responses");

    await expect
      .poll(async () => readFile(fixture.logFile, "utf8"))
      .toContain("replying to this excerpt of one of their earlier prompts");

    await desktop.screenshot(test.info().outputPath("sent-reply.png"));
  });
});
