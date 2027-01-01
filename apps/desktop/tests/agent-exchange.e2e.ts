import type { Command, Reply } from "@chef/protocol";
import { expect, test, type Page } from "@playwright/test";

import { createTeam, withModelDesktop } from "./model-fixture";
import { messageText, type ModelRequest, type ModelTurn } from "./model-server";
import { openAgentWork } from "./thinking";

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

test("messages an agent sends to another agent fold into its chain of thought, each opening in place by keyboard and pointer on its recipient and text", async () => {
  test.setTimeout(180_000);
  await withModelDesktop(async (desktop, fixture) => {
    const hinge = "fixture:exchange Is the pantry hinge safe?";
    const shelves = "fixture:exchange Are the shelves level too?";

    const leadTurns: ModelTurn[] = [
      { toolCall: { name: "message_agent", arguments: { agent: "Reviewer", message: hinge } } },
      { toolCall: { name: "message_agent", arguments: { agent: "Reviewer", message: shelves } } },
      { text: "I sent Reviewer two questions." },
    ];

    fixture.server.script(
      (sent) => speaks("Lead")(sent) && lastPrompt(sent).includes("fixture:ask-twice"),
      (_sent, step) => leadTurns[step],
    );

    fixture.server.script(
      (sent) => speaks("Reviewer")(sent) && lastPrompt(sent).includes("fixture:exchange"),
      () => ({ text: "Noted." }),
    );

    const { window } = await fixture.launch();

    await createTeam(window);

    await window.emulateMedia({ reducedMotion: "reduce" });

    const snapshot = await request(window, { type: "snapshot" });

    if (snapshot.type !== "snapshot") throw new Error("Expected a snapshot");
    const lead = snapshot.snapshot.bots.find((bot) => bot.name === "Lead");

    if (!lead) throw new Error("Expected the created agents");

    await window.evaluate((id) => {
      location.hash = `/agents/${id}`;
    }, lead.id);

    const form = window.getByRole("form", { name: "Message Lead", exact: true });

    await form.getByLabel("Message", { exact: true }).click();
    await window.keyboard.type("Ask Reviewer two things. fixture:ask-twice");
    await window.keyboard.press("Enter");

    const transcript = window.getByRole("log", { name: "Messages", exact: true });

    await expect(transcript.getByText("I sent Reviewer two questions.")).toBeVisible({
      timeout: 30_000,
    });

    const work = await openAgentWork(window);
    const trace = work.locator('[data-slot="run-trace"]');
    const worked = trace.getByRole("button", { name: /^Thought for / });

    await expect(transcript.locator('[data-slot="agent-exchange"]')).toHaveCount(0);
    await expect(transcript.getByText("Is the pantry hinge safe?")).toHaveCount(0);
    await expect(
      transcript.getByRole("article", { name: "You message", exact: true }),
    ).toContainText("Ask Reviewer two things.");

    await worked.focus();
    await window.keyboard.press("Enter");
    await trace.getByRole("button", { name: "Sent 2 messages", exact: true }).press("Enter");

    const rows = trace.locator('[data-slot="agent-trace-step"]');
    const first = rows.nth(0).getByRole("button").first();
    const second = rows.nth(1).getByRole("button").first();

    await expect(rows).toHaveCount(2);
    await expect(first).toHaveAccessibleName(/^Messaged Reviewer/);
    await expect(second).toHaveAccessibleName(/^Messaged Reviewer/);

    await first.focus();
    await window.keyboard.press("Enter");

    await expect(first).toHaveAttribute("aria-expanded", "true");
    await expect(first).toBeFocused();
    await expect(rows.nth(0)).toContainText(hinge);
    await expect(second).toHaveAttribute("aria-expanded", "false");

    await window.waitForFunction(() =>
      document
        .getAnimations()
        .every(
          (animation) =>
            !(animation.timeline instanceof DocumentTimeline) || animation.playState !== "running",
        ),
    );

    await desktop.screenshot(test.info().outputPath("agent-exchange-expanded.png"));

    await second.click();

    await expect(rows.nth(1)).toContainText(shelves);

    await first.click();

    await expect(first).toHaveAttribute("aria-expanded", "false");
    await expect(second).toHaveAttribute("aria-expanded", "true");
  });
});
