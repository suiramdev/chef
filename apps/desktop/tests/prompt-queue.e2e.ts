import { execFileSync } from "node:child_process";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test, type Page } from "@playwright/test";

import { installClaudeFixture } from "./claude-fixture";
import { withDesktop, type DesktopFixture } from "./desktop-fixture";

function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

async function completedRuns(window: Page, threadId: string) {
  let completed = 0;
  let cursor = 0;

  for (;;) {
    const reply = await request(window, { type: "conversation", threadId, after: cursor });

    if (reply.type !== "conversation-state") throw new Error("Expected conversation replay");
    completed += reply.events.filter(
      (event) => event.type === "run-status" && event.status === "completed",
    ).length;

    if (reply.cursor >= reply.watermark) return completed;
    cursor = reply.cursor;
  }
}

async function openCompletedThread(desktop: DesktopFixture) {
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

  const window = await desktop.launch(environment);
  await window.emulateMedia({ reducedMotion: "reduce" });
  const project = await request(window, { type: "create-project", name: "Queue", sources: [] });

  if (project.type !== "project-created") throw new Error("Expected a real empty Project");

  expect(project.snapshot.conversationSettings).toEqual({ busyDelivery: "queue" });

  const account = project.snapshot.agentAccounts.find(
    (item) => item.harnessId === "claude" && item.configDirectory === null,
  );

  if (!account) throw new Error("Expected the default Claude account");
  const started = await request(window, {
    type: "start-conversation",
    projectId: project.projectId,
    agentAccountId: account.id,
    mode: "checkout",
    prompt: "Say hello",
    context: { mentions: [], attachmentIds: [] },
    model: null,
    effort: null,
    fastMode: false,
    approvalMode: "auto",
  });

  if (started.type !== "conversation-started") throw new Error("Expected a conversation");
  const { threadId } = started;

  await expect.poll(() => completedRuns(window, threadId), { timeout: 20_000 }).toBe(1);

  await window.evaluate((id) => {
    location.hash = `/threads/${id}`;
  }, threadId);

  return { window, threadId, environment };
}

test("Messages sent while the agent works queue above the composer, survive a reload and wait after Stop", async () => {
  test.skip(process.platform === "win32", "Controlled Claude CLI fixture uses a POSIX executable");
  test.setTimeout(120_000);
  await withDesktop(async (desktop) => {
    const opened = await openCompletedThread(desktop);
    const { threadId, environment } = opened;
    let window = opened.window;

    const chat = window.getByRole("form", { name: "Send message", exact: true });
    const message = chat.getByLabel("Message", { exact: true });
    const stop = chat.getByRole("button", { name: "Stop agent", exact: true });
    const queue = window.getByRole("region", { name: /queued/ });
    const queued = queue.getByRole("listitem").locator("[title]");

    await message.fill("fixture:wait Keep going");
    await message.press("Enter");

    await expect(stop).toBeEnabled();
    await expect(chat.getByRole("button", { name: "Queue message", exact: true })).toHaveCount(0);

    await message.fill("Queued follow-up");

    await expect(chat.getByRole("button", { name: "Queue message", exact: true })).toBeEnabled();

    await desktop.screenshot(test.info().outputPath("composer-queue-message.png"));
    await message.press("Enter");

    await expect(queue).toHaveAccessibleName("1 message queued");
    await expect(queued).toHaveText(["Queued follow-up"]);
    await expect(message).toHaveText("");
    await expect(window.getByRole("status").filter({ hasText: /^Queued\./ })).toHaveText(
      "Queued. 1 message waiting.",
    );

    const steer = queue.getByRole("button", { name: "Steer", exact: true });

    await expect(steer).toBeDisabled();
    await expect(steer).toHaveAccessibleDescription("This agent can't take messages mid-response.");

    await message.fill("Second follow-up");
    await chat.getByRole("button", { name: "Queue message", exact: true }).click();

    await expect(queued).toHaveText(["Queued follow-up", "Second follow-up"]);

    await message.fill("Dropped follow-up");
    await message.press("Enter");

    await expect(queued).toHaveText(["Queued follow-up", "Second follow-up", "Dropped follow-up"]);

    const handles = queue.getByRole("button", { name: "Reorder message", exact: true });
    const movement = window.getByRole("status", { name: "Queued message movement" });

    await expect(handles.first()).toHaveAccessibleDescription(/Press Enter or Space to pick up/);

    await handles.last().dragTo(queue.getByRole("listitem").first(), {
      targetPosition: { x: 60, y: 2 },
    });

    await expect(queued).toHaveText(["Dropped follow-up", "Queued follow-up", "Second follow-up"]);

    await desktop.screenshot(test.info().outputPath("queued-message-reordered.png"));
    await handles.first().dragTo(message);

    await expect(queued).toHaveText(["Dropped follow-up", "Queued follow-up", "Second follow-up"]);

    await queued.first().dblclick();

    await expect(queue.getByRole("listitem").first()).not.toHaveAttribute("data-dragging");

    await handles.first().focus();
    await handles.first().press("Enter");
    await handles.first().press("ArrowDown");

    await expect(movement).toHaveText("Message moved to position 2 of 3.");
    await expect(queue.getByRole("listitem").nth(1)).toHaveAttribute("data-drop", "after");

    await handles.first().press("Escape");

    await expect(movement).toHaveText("Move cancelled. Message stays at position 1 of 3.");
    await expect(queued).toHaveText(["Dropped follow-up", "Queued follow-up", "Second follow-up"]);

    await handles.first().press("Enter");
    await handles.first().press("ArrowDown");
    await handles.first().press("ArrowDown");
    await handles.first().press("Space");

    await expect(queued).toHaveText(["Queued follow-up", "Second follow-up", "Dropped follow-up"]);
    await expect(movement).toHaveText("Message moved to position 3 of 3.");
    await expect(handles.last()).toBeFocused();

    await queue.getByRole("button", { name: "Remove queued message", exact: true }).last().click();

    await expect(queued).toHaveText(["Queued follow-up", "Second follow-up"]);

    const toggle = queue.getByRole("button", { name: "2 messages queued", exact: true });

    await expect(toggle).toHaveAttribute("aria-expanded", "true");

    await toggle.click();

    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(queued.first()).toBeHidden();

    await desktop.screenshot(test.info().outputPath("queued-message-collapsed.png"));

    await toggle.click();

    await expect(queued).toHaveText(["Queued follow-up", "Second follow-up"]);

    await desktop.screenshot(test.info().outputPath("queued-message-running.png"));
    await window.reload();

    await expect(queued).toHaveText(["Queued follow-up", "Second follow-up"]);
    await expect(stop).toBeEnabled();

    await stop.click();

    await expect(queue).toHaveAccessibleName("2 messages queued, paused after the run stopped");
    expect(await completedRuns(window, threadId)).toBe(1);

    await desktop.screenshot(test.info().outputPath("queued-message-paused.png"));
    await handles.last().dragTo(queue.getByRole("listitem").first(), {
      targetPosition: { x: 60, y: 2 },
    });

    await expect(queued).toHaveText(["Second follow-up", "Queued follow-up"]);

    await queue.getByRole("button", { name: "Send", exact: true }).first().click();

    await expect.poll(() => completedRuns(window, threadId), { timeout: 20_000 }).toBe(2);
    await expect(queue).toHaveAccessibleName("1 message queued, paused after the run stopped");
    await expect(queued).toHaveText(["Queued follow-up"]);
    await expect(handles).toBeDisabled();

    await queue.getByRole("button", { name: "Resume", exact: true }).click();

    await expect.poll(() => completedRuns(window, threadId), { timeout: 20_000 }).toBe(3);
    await expect(queue).toHaveCount(0);
    await expect(
      window.getByRole("region", { name: "Conversation transcript", exact: true }),
    ).toContainText(/Second follow-up[\s\S]*Queued follow-up/);

    await window.evaluate(() => {
      location.hash = "/settings/general";
    });

    const delivery = window.getByRole("group", { name: "While the agent is working" });
    const queueOption = delivery.getByRole("button", { name: "Queue", exact: true });
    const steerOption = delivery.getByRole("button", { name: "Steer", exact: true });

    await expect(queueOption).toHaveAttribute("aria-pressed", "true");

    await steerOption.click();

    await expect(steerOption).toHaveAttribute("aria-pressed", "true");

    await desktop.screenshot(test.info().outputPath("conversation-settings-steer.png"));
    await desktop.close();
    await desktop.stopDaemon();
    window = await desktop.launch(environment);
    await window.evaluate(() => {
      location.hash = "/settings/general";
    });

    await expect(
      window
        .getByRole("group", { name: "While the agent is working" })
        .getByRole("button", { name: "Steer", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");

    await window.evaluate((id) => {
      location.hash = `/threads/${id}`;
    }, threadId);

    const restartedChat = window.getByRole("form", { name: "Send message", exact: true });
    const restartedMessage = restartedChat.getByLabel("Message", { exact: true });

    await restartedMessage.fill("fixture:wait Keep going");
    await restartedMessage.press("Enter");

    await expect(
      restartedChat.getByRole("button", { name: "Stop agent", exact: true }),
    ).toBeEnabled();

    await restartedMessage.fill("Steer if you can");

    await expect(
      restartedChat.getByRole("button", { name: "Queue message", exact: true }),
    ).toBeEnabled();

    await restartedMessage.press("Enter");

    await expect(
      window.getByRole("status").filter({ hasText: "Your message is queued instead." }),
    ).toHaveText("This agent can't take messages mid-response. Your message is queued instead.");

    await desktop.screenshot(test.info().outputPath("steer-fallback-notice.png"));

    const restartedQueue = window.getByRole("region", { name: /queued/ });

    await expect(restartedQueue.getByRole("listitem").locator("[title]")).toHaveText([
      "Steer if you can",
    ]);

    await restartedChat.getByRole("button", { name: "Stop agent", exact: true }).click();
    await restartedQueue.getByRole("button", { name: "Clear all", exact: true }).click();

    await expect(restartedQueue).toHaveCount(0);
  });
});

test("Queued messages show their reply, skill and attachment badges", async () => {
  test.skip(process.platform === "win32", "Controlled Claude CLI fixture uses a POSIX executable");
  test.setTimeout(120_000);
  await withDesktop(async (desktop) => {
    const { window, threadId } = await openCompletedThread(desktop);
    const chat = window.getByRole("form", { name: "Send message", exact: true });
    const message = chat.getByLabel("Message", { exact: true });
    const stop = chat.getByRole("button", { name: "Stop agent", exact: true });
    const queue = window.getByRole("region", { name: /queued/ });
    const rows = queue.getByRole("listitem");

    await message.fill("fixture:wait Keep going");
    await message.press("Enter");

    await expect(stop).toBeEnabled();

    await window
      .getByRole("toolbar", { name: "Message actions" })
      .first()
      .getByRole("button", { name: "Reply", exact: true })
      .click();

    await message.pressSequentially("Expand on this");
    await message.press("Enter");

    await expect(queue).toHaveAccessibleName("1 message queued");

    const skill = path.join(desktop.directory, "claude", "skills", "plating");
    await mkdir(skill, { recursive: true });
    await writeFile(
      path.join(skill, "SKILL.md"),
      "---\nname: plating\ndescription: Plate the dish\n---\nWipe every rim.\n",
    );

    const staged = await request(window, {
      type: "stage-attachment",
      name: "notes.txt",
      mediaType: "text/plain",
      data: Buffer.from("Less salt\n").toString("base64"),
    });

    if (staged.type !== "attachment-staged") throw new Error("Expected a staged attachment");
    const prompt = "/plating then read notes.txt";
    const queued = await request(window, {
      type: "send-message",
      threadId,
      prompt,
      context: {
        mentions: [
          { start: 0, end: "/plating".length, target: { type: "skill", name: "plating" } },
          {
            start: prompt.indexOf("notes.txt"),
            end: prompt.length,
            target: { type: "attachment", attachmentId: staged.attachment.id },
          },
        ],
        attachmentIds: [staged.attachment.id],
      },
      model: null,
      effort: null,
      fastMode: false,
      approvalMode: "auto",
    });

    expect(queued).toMatchObject({ type: "conversation-ack", delivery: "queued" });
    await expect(queue).toHaveAccessibleName("2 messages queued");

    const reply = rows.first().locator('[data-slot="composer-mention"]');
    const mentions = rows.last().locator('[data-slot="composer-mention"]');

    await expect(reply).toHaveAttribute("data-kind", "message");
    await expect(reply).toContainText("Say hello");
    await expect(rows.first()).toContainText("Expand on this");
    await expect(mentions).toHaveCount(2);
    await expect(mentions.first()).toHaveAttribute("data-kind", "skill");
    await expect(mentions.first()).toContainText("plating");
    await expect(mentions.last()).toHaveAttribute("data-kind", "file");
    await expect(mentions.last()).toContainText("notes.txt");
    await expect(rows.last()).not.toContainText("(1 attachment)");

    await desktop.screenshot(test.info().outputPath("queued-message-badges.png"));

    await stop.click();
    await queue.getByRole("button", { name: "Clear all", exact: true }).click();

    await expect(queue).toHaveCount(0);
  });
});
