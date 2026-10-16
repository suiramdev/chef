import { execFileSync } from "node:child_process";
import { symlink } from "node:fs/promises";
import path from "node:path";

import type { ConversationEvent } from "@chef/domain";
import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { installClaudeFixture } from "./claude-fixture";
import { withDesktop } from "./desktop-fixture";

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

async function snapshot(window: Page) {
  const reply = await request(window, { type: "snapshot" });

  if (reply.type !== "snapshot") throw new Error("Expected snapshot");
  return reply.snapshot;
}

async function events(window: Page, threadId: string): Promise<ConversationEvent[]> {
  const collected: ConversationEvent[] = [];
  let cursor = 0;

  for (;;) {
    const reply = await request(window, { type: "conversation", threadId, after: cursor });

    if (reply.type !== "conversation-state") throw new Error("Expected conversation replay");
    collected.push(...reply.events);

    if (reply.cursor >= reply.watermark) return collected;
    cursor = reply.cursor;
  }
}

test("auto-approve runs a Thread's commands without approval cards, survives restart, and switching back to ask restores approvals", async () => {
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

    const prompt = "fixture:primary-approval";
    let window = await desktop.launch(environment);

    await window.emulateMedia({ reducedMotion: "reduce" });
    const created = await request(window, {
      type: "create-project",
      name: "Approval modes",
      sources: [],
    });

    if (created.type !== "project-created") throw new Error("Expected a real Project");
    await window.getByRole("link", { name: "New thread", exact: true }).click();
    const form = window.getByRole("form", { name: "New thread", exact: true });
    const harness = form.getByRole("button", { name: /^Model: / });

    await expect(harness).toHaveAccessibleName(/^Model: Claude/);

    await harness.click();
    const picker = window.getByRole("dialog", { name: "Choose model", exact: true });
    await picker.getByRole("button", { name: /^Claude/ }).click();
    await picker.getByRole("option", { name: "Default (Fixture Opus)", exact: true }).click();

    const newThreadMode = form.getByRole("button", { name: "Approval mode: Ask", exact: true });

    await expect(newThreadMode).toHaveText("Ask");

    await newThreadMode.click();

    await expect(
      window.getByRole("menuitemradio", { name: "Ask before actions", exact: true }),
    ).toBeChecked();

    await window.getByRole("menuitemradio", { name: "Auto-approve actions", exact: true }).click();
    const autoMode = form.getByRole("button", { name: "Approval mode: Auto", exact: true });

    await expect(autoMode).toBeVisible();
    await expect(autoMode).toHaveText("Auto");

    await window.evaluate(() => {
      document.body.dataset.sawAwaitingApproval = "false";
      globalThis.window.chef.onSnapshotChange(({ activity }) => {
        if (activity.some((item) => item.status === "awaiting-approval"))
          document.body.dataset.sawAwaitingApproval = "true";
      });
    });

    await form.getByLabel("Prompt", { exact: true }).fill(prompt);
    await form.getByRole("button", { name: "Start conversation", exact: true }).click();

    await expect(window).toHaveURL(/#\/threads\//);

    const locate = (page: typeof window) => ({
      approval: page.getByRole("region", { name: "Agent approval", exact: true }),
      activity: page.getByRole("region", { name: "Agent activity", exact: true }),
      messages: page.getByRole("article", { name: "claude message", exact: true }),
    });

    let { approval, activity, messages } = locate(window);

    await expect(messages.last()).toContainText("The requested tool was allowed.", {
      timeout: 20_000,
    });

    await expect(approval).toHaveCount(0);

    const autoSummary = activity.getByRole("button", {
      name: "1 tool · 1 completed",
      exact: true,
    });

    await autoSummary.click();

    await expect(activity.getByRole("listitem")).toContainText("Completed");
    await expect(activity.getByRole("listitem")).toContainText("printf approval-check");
    await expect(activity).not.toContainText("Waiting for your approval");

    const started = await snapshot(window);
    const thread = started.threads.find((item) => item.projectId === created.projectId);

    if (!thread) throw new Error("Expected the durable Thread");

    expect(thread.approvalMode).toBe("auto");
    expect(
      (await events(window, thread.id)).filter((event) => event.type === "approval-requested"),
    ).toHaveLength(0);

    expect(await window.evaluate(() => document.body.dataset.sawAwaitingApproval)).toBe("false");

    await desktop.close();
    await desktop.stopDaemon();
    window = await desktop.launch(environment);
    await window.emulateMedia({ reducedMotion: "reduce" });
    await window.evaluate((threadId) => {
      location.hash = `/threads/${threadId}`;
    }, thread.id);

    await expect(window.getByRole("heading", { name: thread.name, exact: true })).toBeVisible();

    ({ approval, activity, messages } = locate(window));

    const chat = window.getByRole("form", { name: "Send message", exact: true });
    const restoredMode = chat.getByRole("button", { name: "Approval mode: Auto", exact: true });

    await expect(restoredMode).toBeVisible();
    await expect(restoredMode).toHaveText("Auto");

    await restoredMode.click();

    await expect(
      window.getByRole("menuitemradio", { name: "Auto-approve actions", exact: true }),
    ).toBeChecked();

    await window.getByRole("menuitemradio", { name: "Ask before actions", exact: true }).click();
    const askMode = chat.getByRole("button", { name: "Approval mode: Ask", exact: true });

    await expect(askMode).toBeVisible();
    await expect(askMode).toHaveText("Ask");

    await chat.getByLabel("Message", { exact: true }).fill(prompt);
    await chat.getByRole("button", { name: "Send message", exact: true }).click();

    await expect(approval).toBeVisible({ timeout: 20_000 });
    await expect(approval.locator("pre")).toHaveText("printf approval-check");
    await expect(activity.last().getByRole("listitem")).toContainText("Waiting for your approval");

    expect(
      (await events(window, thread.id)).filter((event) => event.type === "approval-requested"),
    ).toHaveLength(1);

    await expect
      .poll(
        async () =>
          (await snapshot(window)).threads.find((item) => item.id === thread.id)?.approvalMode,
      )
      .toBe("ask");

    await approval.getByRole("button", { name: "Allow once", exact: true }).click();

    await expect(approval).toHaveCount(0);
    await expect(messages).toHaveCount(2);
    await expect(messages.last()).toContainText("The requested tool was allowed.");
    await expect(
      activity.last().getByRole("button", { name: "1 tool · 1 completed", exact: true }),
    ).toBeVisible();

    await expect(
      chat.getByRole("button", { name: "Approval mode: Ask", exact: true }),
    ).toBeVisible();
  });
});
