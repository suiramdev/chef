import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test, type Page } from "@playwright/test";

import { type PiFixture, withPiDesktop } from "./pi-fixture";
import { lastUserText } from "./pi-model-server";

function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

async function completedRuns(window: Page, missionId: string) {
  let completed = 0;
  let cursor = 0;

  for (;;) {
    const reply = await request(window, { type: "thread", missionId, after: cursor });

    if (reply.type !== "thread-state") throw new Error("Expected thread replay");
    completed += reply.events.filter(
      (event) => event.type === "run-status" && event.status === "completed",
    ).length;

    if (reply.cursor >= reply.watermark) return completed;
    cursor = reply.cursor;
  }
}

async function openCompletedMission(pi: PiFixture) {
  const { window } = await pi.launch();
  await window.emulateMedia({ reducedMotion: "reduce" });
  const project = await request(window, { type: "create-project", name: "Queue", sources: [] });

  if (project.type !== "project-created") throw new Error("Expected a real empty Project");

  expect(project.snapshot.threadSettings).toEqual({
    busyDelivery: "queue",
    approvalMode: "auto",
    generativeUi: "when-asked",
  });

  const account = project.snapshot.agentAccounts.find((item) => item.harnessId === "pi");

  if (!account) throw new Error("Expected the seeded Pi account");
  const started = await request(window, {
    type: "start-mission",
    projectId: project.projectId,
    agentAccountId: account.id,
    mode: "checkout",
    prompt: "Say hello",
    context: { mentions: [], attachmentIds: [] },
    model: null,
    effort: null,
    approvalMode: "auto",
  });

  if (started.type !== "mission-started") throw new Error("Expected a thread");
  const { missionId } = started;

  await expect.poll(() => completedRuns(window, missionId), { timeout: 20_000 }).toBe(1);

  await window.evaluate((id) => {
    location.hash = `/missions/${id}`;
  }, missionId);

  return { window, missionId };
}

test("Messages sent while the agent works queue above the composer, survive a reload and wait after Stop", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    pi.server.script("fixture:wait", () => ({ chunks: ["Working "], end: "hangUntilAborted" }));
    pi.server.script("fixture:steer", () => ({
      chunks: ["Working ", { hold: "steer" }, "on it."],
    }));

    const opened = await openCompletedMission(pi);
    const { missionId } = opened;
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

    await expect(queue.getByRole("button", { name: "Steer", exact: true })).toBeEnabled();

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
    expect(await completedRuns(window, missionId)).toBe(1);

    await desktop.screenshot(test.info().outputPath("queued-message-paused.png"));
    await handles.last().dragTo(queue.getByRole("listitem").first(), {
      targetPosition: { x: 60, y: 2 },
    });

    await expect(queued).toHaveText(["Second follow-up", "Queued follow-up"]);

    await queue.getByRole("button", { name: "Send", exact: true }).first().click();

    await expect.poll(() => completedRuns(window, missionId), { timeout: 20_000 }).toBe(2);
    await expect(queue).toHaveAccessibleName("1 message queued, paused after the run stopped");
    await expect(queued).toHaveText(["Queued follow-up"]);
    await expect(handles).toBeDisabled();

    await queue.getByRole("button", { name: "Resume", exact: true }).click();

    await expect.poll(() => completedRuns(window, missionId), { timeout: 20_000 }).toBe(3);
    await expect(queue).toHaveCount(0);
    await expect(
      window.getByRole("region", { name: "Conversation transcript", exact: true }),
    ).toContainText(/Second follow-up[\s\S]*Queued follow-up/);

    await window.evaluate(() => {
      location.hash = "/settings/behavior";
    });

    const delivery = window.getByRole("group", { name: "While the agent is working" });
    const queueOption = delivery.getByRole("button", { name: "Queue", exact: true });
    const steerOption = delivery.getByRole("button", { name: "Steer", exact: true });

    await expect(queueOption).toHaveAttribute("aria-pressed", "true");

    await steerOption.click();

    await expect(steerOption).toHaveAttribute("aria-pressed", "true");

    await desktop.screenshot(test.info().outputPath("thread-settings-steer.png"));
    await desktop.close();
    await desktop.stopDaemon();
    ({ window } = await pi.launch());
    await window.evaluate(() => {
      location.hash = "/settings/behavior";
    });

    await expect(
      window
        .getByRole("group", { name: "While the agent is working" })
        .getByRole("button", { name: "Steer", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, missionId);

    const restartedChat = window.getByRole("form", { name: "Send message", exact: true });
    const restartedMessage = restartedChat.getByLabel("Message", { exact: true });

    await restartedMessage.fill("fixture:steer Keep going");
    await restartedMessage.press("Enter");
    await pi.server.waiting("steer");

    await expect(
      restartedChat.getByRole("button", { name: "Stop agent", exact: true }),
    ).toBeEnabled();

    await restartedMessage.fill("Steer if you can");

    await expect(
      restartedChat.getByRole("button", { name: "Queue message", exact: true }),
    ).toHaveCount(0);

    await desktop.screenshot(test.info().outputPath("composer-steer-message.png"));
    await restartedChat.getByRole("button", { name: "Steer message", exact: true }).click();

    await expect(restartedMessage).toHaveText("");
    await expect(
      window.getByRole("article", { name: "You message", exact: true }).last(),
    ).toContainText("Steer if you can");

    await expect(window.getByRole("region", { name: /queued/ })).toHaveCount(0);
    await expect(
      window.getByRole("status").filter({ hasText: "Your message is queued instead." }),
    ).toHaveCount(0);

    pi.server.release("steer");

    await expect
      .poll(() => pi.server.conversationRequests().map((request) => lastUserText(request).trim()))
      .toContain("Steer if you can");

    await expect.poll(() => completedRuns(window, missionId), { timeout: 20_000 }).toBe(4);
    await expect(
      window.getByRole("article", { name: "Chef message", exact: true }).last(),
    ).toContainText("Fixture resumed reply.");

    await expect(window.getByRole("region", { name: /queued/ })).toHaveCount(0);
  });
});

test("Queued messages show their reply, skill and attachment badges", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    pi.server.script("fixture:wait", () => ({ chunks: ["Working "], end: "hangUntilAborted" }));

    const { window, missionId } = await openCompletedMission(pi);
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

    const skill = path.join(desktop.dataDirectory, "skills", ".agents", "skills", "plating");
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
      missionId,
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
      approvalMode: "auto",
    });

    expect(queued).toMatchObject({ type: "thread-ack", delivery: "queued" });
    await expect(queue).toHaveAccessibleName("2 messages queued");

    const reply = rows.first().locator('[data-slot="message-mention"]');
    const mentions = rows.last().locator('[data-slot="message-mention"]');
    const attachments = rows.last().locator('[data-slot="message-attachment"]');

    await expect(reply).toHaveAttribute("data-kind", "message");
    await expect(reply).toContainText("Say hello");
    await expect(rows.first()).toContainText("Expand on this");
    await expect(mentions).toHaveCount(1);
    await expect(mentions).toHaveAttribute("data-kind", "skill");
    await expect(mentions).toContainText("plating");
    await expect(attachments).toHaveCount(1);
    await expect(attachments).toContainText("notes.txt");
    await expect(rows.last()).not.toContainText("(1 attachment)");

    await desktop.screenshot(test.info().outputPath("queued-message-badges.png"));

    await stop.click();
    await queue.getByRole("button", { name: "Clear all", exact: true }).click();

    await expect(queue).toHaveCount(0);
  });
});
