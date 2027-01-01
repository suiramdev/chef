import type { Command, Reply } from "@chef/protocol";
import { expect, test, type Page } from "@playwright/test";

import { createTeam, chefAccount, fixtureModelId, withModelDesktop } from "./model-fixture";
import { messageText, type ModelRequest, type ModelTurn } from "./model-server";
import { openAgentWork, unfoldThinking } from "./thinking";

const systemOf = (request: ModelRequest) =>
  request.messages
    .filter((message) => message.role === "system" || message.role === "developer")
    .map(messageText)
    .join("\n");

const speaks = (name: string) => (request: ModelRequest) =>
  request.kind === "conversation" && systemOf(request).includes(`You are ${name}, `);

const lastPrompt = (request: ModelRequest) =>
  messageText(request.messages.findLast((message) => message.role === "user"));

function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

const settled = (window: Page) =>
  window.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (animation) =>
          !(animation.timeline instanceof DocumentTimeline) || animation.playState !== "running",
      ),
  );

test("an agent saves a rule and a memory from a correction: each shows in its chat with its diff and Undo, and its settings list, edit and delete the memory", async () => {
  test.setTimeout(180_000);
  await withModelDesktop(async (desktop, fixture) => {
    const rule = "Run the e2e tests before reporting a task done.";
    const turns: ModelTurn[] = [
      { toolCall: { name: "add_rule", arguments: { rule } } },
      {
        toolCall: {
          name: "write",
          arguments: {
            path: "memory/2025-01-31-release-owner.md",
            content: "# Ana owns releases\n\nAsk Ana before tagging a release.\n",
          },
        },
      },
      { text: "Noted. I'll run the e2e tests first, and ask Ana before tagging a release." },
    ];

    fixture.server.script(
      (sent) => speaks("Dev")(sent) && lastPrompt(sent).includes("fixture:learn"),
      (_sent, step) => turns[step],
    );

    const { window } = await fixture.launch();

    await createTeam(window);

    await window.emulateMedia({ reducedMotion: "reduce" });

    const snapshot = await request(window, { type: "snapshot" });

    if (snapshot.type !== "snapshot") throw new Error("Expected a snapshot");
    const dev = snapshot.snapshot.bots.find((bot) => bot.name === "Dev");

    if (!dev) throw new Error("Expected the created agents");

    await window.evaluate((id) => {
      location.hash = `/agents/${id}`;
    }, dev.id);

    const form = window.getByRole("form", { name: "Message Dev", exact: true });

    await form.getByLabel("Message", { exact: true }).click();
    await window.keyboard.type(
      "From now on, always run the e2e tests before you say you're done. Ana owns releases. fixture:learn",
    );

    await window.keyboard.press("Enter");

    const transcript = window.getByRole("log", { name: "Messages", exact: true });

    await expect(transcript.getByText("Noted. I'll run the e2e tests first")).toBeVisible({
      timeout: 30_000,
    });

    const work = await openAgentWork(window);
    const trace = work.locator('[data-slot="run-trace"]');

    await unfoldThinking(trace);

    const steps = trace.locator('[data-slot="agent-trace-step"]');

    for (const title of ["Added a rule", "Saved a memory"])
      await steps.filter({ hasText: title }).getByRole("button").first().click();

    const lines = work.locator('[data-slot="agent-learned"]');

    await expect(lines).toHaveCount(2);
    await expect(lines.nth(0)).toContainText(`Rule${rule}`);
    await expect(lines.nth(1)).toContainText("MemoryAna owns releases");

    await lines
      .nth(0)
      .getByRole("button", { name: new RegExp(`^Rule`) })
      .click();

    const undo = lines.nth(0).getByRole("button", { name: "Undo", exact: true });

    await expect(undo).toBeVisible();

    await undo.scrollIntoViewIfNeeded();
    await settled(window);
    await desktop.screenshot(test.info().outputPath("agent-learning-chat.png"));

    await undo.click();

    await expect(lines.nth(0)).toContainText("Undone");
    await expect(undo).toBeHidden();

    const undone = await request(window, { type: "snapshot" });

    if (undone.type !== "snapshot") throw new Error("Expected a snapshot");

    expect(
      undone.snapshot.bots.find((bot) => bot.id === dev.id)?.instructions,
      "undo restores the instructions the user wrote",
    ).toBe(dev.instructions);

    await window.evaluate((id) => {
      location.hash = `/settings/agents/${id}`;
    }, dev.id);

    const memory = window.getByRole("list", { name: "Dev’s memory", exact: true });

    await expect(memory.getByText("Ana owns releases")).toBeVisible();

    await memory.scrollIntoViewIfNeeded();
    await settled(window);
    await desktop.screenshot(test.info().outputPath("agent-learning-settings.png"));

    await memory.getByRole("button", { name: "Edit 2025-01-31-release-owner.md" }).click();

    const dialog = window.getByRole("dialog", { name: "Edit memory" });

    await dialog.getByLabel("Content").fill("# Ana and Bo own releases\n");
    await dialog.getByRole("button", { name: "Save" }).click();

    await expect(memory.getByText("Ana and Bo own releases")).toBeVisible();

    await memory.getByRole("button", { name: "Delete 2025-01-31-release-owner.md" }).click();
    await window
      .getByRole("alertdialog", { name: "Delete this memory?" })
      .getByRole("button", { name: "Delete memory" })
      .click();

    await expect(window.getByText("No memory yet.", { exact: false })).toBeVisible();
  });
});

test("an agent proposes a rule under its reply in a mission: nothing changes until the user edits and saves it, and a refused one goes away", async () => {
  test.setTimeout(180_000);
  await withModelDesktop(async (desktop, fixture) => {
    const rule = "Never edit generated files.";
    const edited = "Never edit generated files: change the source they come from.";
    const propose = (tag: string, text: string, reply: string) =>
      fixture.server.script(
        (sent) => speaks("Dev")(sent) && lastPrompt(sent).includes(tag),
        (_sent, step): ModelTurn | undefined =>
          [{ toolCall: { name: "propose_rule", arguments: { rule: text } } }, { text: reply }][
            step
          ],
      );

    propose(
      "fixture:generated",
      rule,
      "Understood. I put the generated client back and changed its schema instead.",
    );

    propose("fixture:commits", "Write commit subjects in French.", "This commit is in French.");

    const { window } = await fixture.launch();

    await createTeam(window);
    await window.emulateMedia({ reducedMotion: "reduce" });

    const account = await chefAccount(window);
    const bots = async () => {
      const reply = await request(window, { type: "snapshot" });

      if (reply.type !== "snapshot") throw new Error("Expected a snapshot");

      return reply.snapshot.bots;
    };

    const dev = (await bots()).find((bot) => bot.name === "Dev");

    if (!dev) throw new Error("Expected the created agents");

    const instructions = async () => (await bots()).find((bot) => bot.id === dev.id)?.instructions;

    const started = await request(window, {
      type: "start-mission",
      projectId: null,
      agentAccountId: account.id,
      ownerBotId: dev.id,
      mode: "checkout",
      prompt: "From now on, never edit generated files. fixture:generated",
      context: { mentions: [], attachmentIds: [] },
      model: fixtureModelId,
      effort: null,
      approvalMode: "auto",
    });

    if (started.type !== "mission-started") throw new Error("Expected Dev's mission");

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, started.missionId);

    const log = window.getByRole("log", { name: "Messages", exact: true });
    const proposal = log.getByRole("region", { name: "Remember this for next time?" });

    await expect(proposal).toContainText(rule, { timeout: 30_000 });
    expect(await instructions(), "nothing changes until the user saves").toBe(dev.instructions);

    await settled(window);
    await desktop.screenshot(test.info().outputPath("rule-proposal.png"));

    await proposal.getByRole("button", { name: "Edit", exact: true }).click();
    await proposal.getByRole("textbox", { name: "Rule", exact: true }).fill(edited);

    await settled(window);
    await desktop.screenshot(test.info().outputPath("rule-proposal-edit.png"));

    await proposal.getByRole("button", { name: "Save rule", exact: true }).click();

    const line = log.locator('[data-slot="agent-learned"]');

    await expect(line).toContainText(`Rule${edited}`);
    await expect(proposal).toHaveCount(0);
    await expect.poll(instructions).toBe(`${dev.instructions}\n\n- ${edited}`.trimStart());

    await line.getByRole("button", { name: /^Rule/ }).click();

    const undo = line.getByRole("button", { name: "Undo", exact: true });

    await expect(undo).toBeVisible();

    await undo.scrollIntoViewIfNeeded();
    await settled(window);
    await desktop.screenshot(test.info().outputPath("rule-proposal-saved.png"));

    await undo.click();

    await expect(line).toContainText("Undone");
    await expect.poll(instructions).toBe(dev.instructions);

    await window.getByLabel("Message", { exact: true }).click();
    await window.keyboard.type("Always write commit subjects in French. fixture:commits");
    await window.keyboard.press("Enter");

    await expect(proposal).toContainText("Write commit subjects in French.", { timeout: 30_000 });

    await proposal.getByRole("button", { name: "No thanks", exact: true }).click();

    await expect(proposal).toHaveCount(0);
    await expect.poll(instructions).toBe(dev.instructions);
  });
});
