import type { Command, Reply } from "@chef/protocol";
import { expect, test, type Page } from "@playwright/test";

import { type ModelFixture, withModelDesktop } from "./model-fixture";
import { lastUserText, messageText, steps } from "./model-server";
import { openAgentWork, typingBubble } from "./thinking";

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

async function openCompletedMission(fixture: ModelFixture) {
  const { window } = await fixture.launch();
  await window.emulateMedia({ reducedMotion: "reduce" });
  const project = await request(window, { type: "create-project", name: "Steering", sources: [] });

  if (project.type !== "project-created") throw new Error("Expected a real empty Project");

  expect(project.snapshot.threadSettings).toEqual({
    approvalMode: "auto",
    generativeUi: "when-asked",
  });

  const account = project.snapshot.agentAccounts.find((item) => item.harnessId === "chef");

  if (!account) throw new Error("Expected the seeded Chef account");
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

test("A message sent while the agent works steers its running turn, with no queue and no Queue/Steer setting", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(async (desktop, fixture) => {
    fixture.server.script("fixture:steer", () => ({
      chunks: ["Working ", { hold: "steer" }, "on it."],
    }));

    const { window, missionId } = await openCompletedMission(fixture);
    const chat = window.getByRole("form", { name: "Send message", exact: true });
    const message = chat.getByLabel("Message", { exact: true });
    const stop = chat.getByRole("button", { name: "Stop agent", exact: true });

    await message.fill("fixture:steer Keep going");
    await message.press("Enter");
    await fixture.server.waiting("steer");

    await expect(stop).toBeEnabled();
    await expect(message).toBeEditable();

    await message.fill("Use pnpm instead");

    await expect(chat.getByRole("button", { name: "Send message", exact: true })).toBeEnabled();
    await expect(chat.getByRole("button", { name: /^(Queue|Steer) message$/ })).toHaveCount(0);

    await desktop.screenshot(test.info().outputPath("composer-while-working.png"));
    await message.press("Enter");

    await expect(message).toHaveText("");
    await expect(
      window.getByRole("article", { name: "You message", exact: true }).last(),
    ).toContainText("Use pnpm instead");

    await expect(window.getByText(/Steered into/)).toHaveCount(0);
    await expect(window.getByRole("region", { name: /queued|waiting/ })).toHaveCount(0);
    await expect(stop).toBeEnabled();

    await desktop.screenshot(test.info().outputPath("steered-message.png"));
    fixture.server.release("steer");

    await expect
      .poll(() =>
        fixture.server.conversationRequests().map((request) => lastUserText(request).trim()),
      )
      .toContain("Use pnpm instead");

    await expect.poll(() => completedRuns(window, missionId), { timeout: 20_000 }).toBe(2);
    await expect(window.getByRole("region", { name: /queued|waiting/ })).toHaveCount(0);

    await window.evaluate(() => {
      location.hash = "/settings/behavior";
    });

    await expect(window.getByRole("group", { name: "Approve agent actions" })).toBeVisible();
    await expect(window.getByRole("group", { name: "While the agent is working" })).toHaveCount(0);

    await desktop.screenshot(test.info().outputPath("behavior-settings.png"));
  });
});

test("steering a working agent closes the thinking it interrupts, each stretch of thinking gets its own entry in the sidebar, and only the bubbles stay in the chat, and the agent goes on in the same session", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(async (desktop, fixture) => {
    fixture.server.script(
      "fixture:steer-cot",
      steps(
        {
          chunks: [{ reasoning: "Plan the install." }],
          toolCall: { name: "bash", arguments: { command: "echo planned" } },
        },
        {
          chunks: [{ reasoning: "Installing with npm." }, { hold: "mid" }],
          toolCall: { name: "bash", arguments: { command: "echo npm" } },
        },
      ),
    );

    const after = fixture.server.script(
      "Use pnpm instead",
      steps(
        {
          chunks: [{ hold: "npm" }],
          toolCall: {
            name: "send_message",
            arguments: { text: "Switching to pnpm now." },
          },
        },
        { toolCall: { name: "bash", arguments: { command: "echo pnpm" } } },
        { chunks: [{ hold: "pnpm" }, "Switched to pnpm."] },
      ),
    );

    const { window, missionId } = await openCompletedMission(fixture);
    const chat = window.getByRole("form", { name: "Send message", exact: true });
    const message = chat.getByLabel("Message", { exact: true });
    const log = window.getByRole("log", { name: "Messages", exact: true });
    const work = await openAgentWork(window);
    const traces = work.locator('[data-slot="run-trace"]');
    const before = await traces.count();
    const line = (index: number, name: RegExp | string) =>
      traces.nth(before + index).getByRole("button", { name, exact: true });

    await message.fill("Install the dependencies fixture:steer-cot");
    await message.press("Enter");
    await fixture.server.waiting("mid");

    await expect(line(0, "Thinking")).toHaveAttribute("aria-expanded", "true");
    await expect(traces.last()).toContainText("Installing with npm.");

    await message.fill("Use pnpm instead");
    await message.press("Enter");

    await expect(
      window.getByRole("article", { name: "You message", exact: true }).last(),
    ).toContainText("Use pnpm instead");

    await expect(line(0, /^Thought for /)).toHaveAttribute("aria-expanded", "true");
    await expect(typingBubble(log)).toBeVisible();

    await desktop.screenshot(test.info().outputPath("steered-live.png"));
    fixture.server.release("mid");

    for (const [index, held] of ["npm", "pnpm"].entries()) {
      await fixture.server.waiting(held);

      await expect(line(index + 1, "Thinking")).toHaveAttribute("aria-expanded", "true");

      fixture.server.release(held);
    }

    await expect(
      window.getByRole("article", { name: "Agent message", exact: true }).last(),
    ).toContainText("Switched to pnpm.", { timeout: 30_000 });

    await expect.poll(() => completedRuns(window, missionId), { timeout: 20_000 }).toBe(2);
    await expect(traces).toHaveCount(before + 3);

    for (const index of [0, 1, 2])
      await expect(line(index, /^Thought for /)).toHaveAttribute("aria-expanded", "true");

    await expect(traces.nth(before)).toContainText(
      /Plan the install\.[^]*echo planned[^]*Installing with npm\./,
    );

    await expect(traces.nth(before + 1)).toContainText("echo npm");
    await expect(traces.nth(before + 2)).toContainText("echo pnpm");
    await expect(log).not.toContainText("Plan the install.");

    const said = await log.locator(":scope > article").allTextContents();

    expect(said.slice(-4)).toEqual([
      expect.stringContaining("Install the dependencies"),
      expect.stringContaining("Use pnpm instead"),
      expect.stringContaining("Switching to pnpm now."),
      expect.stringContaining("Switched to pnpm."),
    ]);

    await expect(log.getByText(/Steered into/)).toHaveCount(0);

    const resumed = after.requests[0]!;

    expect(resumed.messages.some((item) => messageText(item).includes("fixture:steer-cot"))).toBe(
      true,
    );

    expect(resumed.messages.filter((item) => item.role === "tool").length).toBeGreaterThanOrEqual(
      2,
    );

    await desktop.screenshot(test.info().outputPath("steered-done.png"));
  });
});
