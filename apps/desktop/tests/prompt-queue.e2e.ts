import type { Command, Reply } from "@chef/protocol";
import { expect, test, type Page } from "@playwright/test";

import { withPiDesktop } from "./pi-fixture";
import { lastUserText } from "./pi-model-server";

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

test("Messages sent while the agent works queue above the composer, survive a reload and wait after Stop", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    pi.server.script("fixture:wait", () => ({ chunks: ["Working "], end: "hangUntilAborted" }));
    pi.server.script("fixture:steer", () => ({
      chunks: ["Working ", { hold: "steer" }, "on it."],
    }));

    let { window } = await pi.launch();
    await window.emulateMedia({ reducedMotion: "reduce" });
    const project = await request(window, { type: "create-project", name: "Queue", sources: [] });

    if (project.type !== "project-created") throw new Error("Expected a real empty Project");

    expect(project.snapshot.conversationSettings).toEqual({ busyDelivery: "queue" });

    const account = project.snapshot.agentAccounts.find((item) => item.harnessId === "pi");

    if (!account) throw new Error("Expected the seeded Pi account");
    const started = await request(window, {
      type: "start-conversation",
      projectId: project.projectId,
      agentAccountId: account.id,
      mode: "checkout",
      prompt: "Say hello",
      context: { mentions: [], attachmentIds: [] },
      model: null,
      effort: null,
      approvalMode: "auto",
    });

    if (started.type !== "conversation-started") throw new Error("Expected a conversation");
    const { threadId } = started;

    await expect.poll(() => completedRuns(window, threadId), { timeout: 20_000 }).toBe(1);

    await window.evaluate((id) => {
      location.hash = `/threads/${id}`;
    }, threadId);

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
    await queue.getByRole("button", { name: "Send", exact: true }).first().click();

    await expect.poll(() => completedRuns(window, threadId), { timeout: 20_000 }).toBe(2);
    await expect(queue).toHaveAccessibleName("1 message queued, paused after the run stopped");
    await expect(queued).toHaveText(["Second follow-up"]);

    await queue.getByRole("button", { name: "Resume", exact: true }).click();

    await expect.poll(() => completedRuns(window, threadId), { timeout: 20_000 }).toBe(3);
    await expect(queue).toHaveCount(0);
    await expect(
      window.getByRole("region", { name: "Conversation transcript", exact: true }),
    ).toContainText("Second follow-up");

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
    ({ window } = await pi.launch());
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

    await expect.poll(() => completedRuns(window, threadId), { timeout: 20_000 }).toBe(4);
    await expect(
      window.getByRole("article", { name: "Pi message", exact: true }).last(),
    ).toContainText("Fixture resumed reply.");

    await expect(window.getByRole("region", { name: /queued/ })).toHaveCount(0);
  });
});
