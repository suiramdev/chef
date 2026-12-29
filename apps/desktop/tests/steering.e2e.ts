import type { Command, Reply } from "@chef/protocol";
import { expect, test, type Page } from "@playwright/test";

import { type PiFixture, withPiDesktop } from "./pi-fixture";
import { lastUserText, messageText, steps } from "./pi-model-server";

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
  const project = await request(window, { type: "create-project", name: "Steering", sources: [] });

  if (project.type !== "project-created") throw new Error("Expected a real empty Project");

  expect(project.snapshot.threadSettings).toEqual({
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

test("A message sent while the agent works steers its running turn, with no queue and no Queue/Steer setting", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    pi.server.script("fixture:steer", () => ({
      chunks: ["Working ", { hold: "steer" }, "on it."],
    }));

    const { window, missionId } = await openCompletedMission(pi);
    const chat = window.getByRole("form", { name: "Send message", exact: true });
    const message = chat.getByLabel("Message", { exact: true });
    const stop = chat.getByRole("button", { name: "Stop agent", exact: true });

    await message.fill("fixture:steer Keep going");
    await message.press("Enter");
    await pi.server.waiting("steer");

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
    pi.server.release("steer");

    await expect
      .poll(() => pi.server.conversationRequests().map((request) => lastUserText(request).trim()))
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

test("steering a working agent closes the thinking it interrupts, new thinking stays open under the guidance and under each message the agent sends, and the agent goes on in the same session", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    pi.server.script(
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

    const after = pi.server.script(
      "Use pnpm instead",
      steps(
        {
          toolCall: {
            name: "send_message",
            arguments: { text: "Switching to pnpm now." },
          },
        },
        { toolCall: { name: "bash", arguments: { command: "echo pnpm" } } },
        { text: "Switched to pnpm." },
      ),
    );

    const { window, missionId } = await openCompletedMission(pi);
    const chat = window.getByRole("form", { name: "Send message", exact: true });
    const message = chat.getByLabel("Message", { exact: true });
    const log = window.getByRole("log", { name: "Messages", exact: true });
    const traces = log.locator('[data-slot="run-trace"]');
    const before = await traces.count();
    const line = (index: number, name: RegExp | string) =>
      traces.nth(before + index).getByRole("button", { name, exact: true });

    await message.fill("Install the dependencies fixture:steer-cot");
    await message.press("Enter");
    await pi.server.waiting("mid");
    await line(0, "Thinking").click();

    await expect(traces.last()).toContainText("Installing with npm.");

    await message.fill("Use pnpm instead");
    await message.press("Enter");

    await expect(
      window.getByRole("article", { name: "You message", exact: true }).last(),
    ).toContainText("Use pnpm instead");

    await expect(line(0, /^Thought for /)).toHaveAttribute("aria-expanded", "true");
    await expect(line(1, "Thinking")).toHaveAttribute("aria-expanded", "true");
    await expect(traces.last().getByRole("status")).toBeVisible();

    await desktop.screenshot(test.info().outputPath("steered-live.png"));
    pi.server.release("mid");

    await expect(
      window.getByRole("article", { name: "Pi message", exact: true }).last(),
    ).toContainText("Switched to pnpm.", { timeout: 30_000 });

    await expect.poll(() => completedRuns(window, missionId), { timeout: 20_000 }).toBe(2);
    await expect(traces).toHaveCount(before + 3);

    for (const index of [0, 1, 2])
      await expect(line(index, /^Thought for /)).toHaveAttribute("aria-expanded", "true");

    const rows = log.locator(":scope > article");
    const said = async () => (await rows.allTextContents()).slice(-4);

    await expect
      .poll(said)
      .toEqual([
        expect.stringMatching(/Plan the install\.[^]*echo planned[^]*Installing with npm\./),
        expect.stringContaining("Use pnpm instead"),
        expect.stringMatching(/echo npm[^]*Switching to pnpm now\./),
        expect.stringMatching(/echo pnpm[^]*Switched to pnpm\./),
      ]);

    await line(0, /^Thought for /).click();

    await expect(rows.nth((await rows.count()) - 4)).not.toContainText("Plan the install.");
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
