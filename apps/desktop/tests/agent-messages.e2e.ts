import type { Command, Reply } from "@chef/protocol";
import { expect, test, type Page } from "@playwright/test";

import { createTeam, withModelDesktop } from "./model-fixture";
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

test("an agent messages another agent's chat and asks for an answer: the message is an action of its chain of thought, the answer shows in both chats, the names link to each other's chats, and Chef stops a repeated message with a visible reason", async () => {
  test.setTimeout(180_000);
  await withModelDesktop(async (desktop, fixture) => {
    const question = "fixture:review-hinge Is the pantry hinge safe?";

    const leadTurns: ModelTurn[] = [
      {
        toolCall: {
          name: "message_agent",
          arguments: { agent: "Reviewer", message: question, ask: true },
        },
      },
      {
        toolCall: {
          name: "message_agent",
          arguments: { agent: "Reviewer", message: question },
        },
      },
      { text: "I asked Reviewer about the hinge." },
    ];

    fixture.server.script(
      (sent) => speaks("Lead")(sent) && lastPrompt(sent).includes("fixture:ask-reviewer"),
      (_sent, step) => leadTurns[step],
    );

    fixture.server.script(
      (sent) => speaks("Reviewer")(sent) && lastPrompt(sent).includes("fixture:review-hinge"),
      () => ({ text: "The hinge is safe: both screws are tight." }),
    );

    fixture.server.script(
      (sent) => speaks("Lead")(sent) && lastPrompt(sent).includes("Answer from Reviewer:"),
      () => ({ text: "Thanks, Reviewer. The hinge is fine." }),
    );

    const { window } = await fixture.launch();

    await createTeam(window);

    await window.emulateMedia({ reducedMotion: "reduce" });

    const snapshot = await request(window, { type: "snapshot" });

    if (snapshot.type !== "snapshot") throw new Error("Expected a snapshot");
    const lead = snapshot.snapshot.bots.find((bot) => bot.name === "Lead");
    const reviewer = snapshot.snapshot.bots.find((bot) => bot.name === "Reviewer");

    if (!lead || !reviewer) throw new Error("Expected the created agents");

    await window.evaluate((id) => {
      location.hash = `/agents/${id}`;
    }, lead.id);

    const form = window.getByRole("form", { name: "Message Lead", exact: true });

    await form.getByLabel("Message", { exact: true }).click();
    await window.keyboard.type("Ask Reviewer about the hinge. fixture:ask-reviewer");
    await window.keyboard.press("Enter");

    const transcript = window.getByRole("log", { name: "Messages", exact: true });

    await expect(transcript.getByText("Thanks, Reviewer. The hinge is fine.")).toBeVisible({
      timeout: 30_000,
    });

    const work = await openAgentWork(window);
    const trace = work.locator('[data-slot="run-trace"]').first();

    await expect(transcript.locator('[data-slot="agent-message-stopped"]')).toHaveCount(0);

    await expect(trace.getByRole("button", { name: /^Thought for / })).toBeVisible();

    await unfoldThinking(trace);

    const rows = trace.locator('[data-slot="agent-trace-step"]');
    const asked = rows.filter({ hasText: "Asked Reviewer" });
    const stoppedRow = rows.filter({ hasText: "Chef stopped a message to Reviewer" });

    await expect(asked).toHaveCount(1);
    await expect(stoppedRow).toHaveCount(1);

    await stoppedRow.getByRole("button").first().click();

    await expect(stoppedRow.locator('[data-slot="agent-message-stopped"]')).toHaveText(
      "Chef stopped Lead messaging Reviewer: the same message was already sent in this exchange. A message from you starts fresh.",
    );

    const answerLine = work.getByRole("button", {
      name: "Reviewer messaged Lead",
      exact: true,
    });

    await expect(answerLine).toHaveAttribute("aria-expanded", "false");

    await answerLine.click();

    const answer = work.getByRole("list", { name: "Reviewer messaged Lead", exact: true });

    await expect(answer).toContainText("The hinge is safe: both screws are tight.");

    await asked.getByRole("button").first().click();

    const sent = asked.locator('[data-slot="agent-trace-step-body"]');

    await expect(sent).toContainText(question);
    await expect(sent).toContainText("Asked for an answer.");

    await window.waitForFunction(() =>
      document
        .getAnimations()
        .every(
          (animation) =>
            !(animation.timeline instanceof DocumentTimeline) || animation.playState !== "running",
        ),
    );

    await desktop.screenshot(test.info().outputPath("agent-messages-sender.png"));

    await sent.getByRole("link", { name: "Reviewer", exact: true }).click();

    await expect(window).toHaveURL(new RegExp(`#/agents/${reviewer.id}`));

    const receiverLog = window.getByRole("log", { name: "Messages", exact: true });

    await expect(receiverLog).not.toContainText(question);

    const receiverWork = await openAgentWork(window);
    const receivedLine = receiverWork.getByRole("button", {
      name: "Lead messaged Reviewer",
      exact: true,
    });

    await expect(receivedLine).toHaveAttribute("aria-expanded", "false");

    await receivedLine.click();

    const received = receiverWork.getByRole("list", {
      name: "Lead messaged Reviewer",
      exact: true,
    });

    await expect(received).toContainText(question);
    await expect(
      window.getByRole("article", { name: "Reviewer message", exact: true }).last(),
    ).toContainText("The hinge is safe: both screws are tight.");

    await window.waitForFunction(() =>
      document
        .getAnimations()
        .every(
          (animation) =>
            !(animation.timeline instanceof DocumentTimeline) || animation.playState !== "running",
        ),
    );

    await desktop.screenshot(test.info().outputPath("agent-messages-receiver.png"));

    await received.getByRole("link", { name: "Lead", exact: true }).click();

    await expect(window).toHaveURL(new RegExp(`#/agents/${lead.id}`));
  });
});

test("an agent the user mentions in a mission it doesn't own, asked by the mission's agent, answers read-only as a collaborator, under its name, and the mission's agent receives its message", async () => {
  test.setTimeout(180_000);
  await withModelDesktop(async (desktop, fixture) => {
    fixture.server.script(
      (sent) =>
        sent.kind === "conversation" &&
        !speaks("Dev")(sent) &&
        lastPrompt(sent).includes("fixture:collaborate"),
      (_sent, step) =>
        step === 0
          ? { toolCall: { name: "ask_mentioned_agent", arguments: { agent: "Dev" } } }
          : { text: "I'll wait for Dev's look at the shelves." },
    );

    fixture.server.script(
      (sent) => speaks("Dev")(sent) && lastPrompt(sent).includes("fixture:collaborate"),
      () => ({ text: "The shelves are level." }),
    );

    fixture.server.script(
      (sent) =>
        sent.kind === "conversation" &&
        !speaks("Dev")(sent) &&
        lastPrompt(sent).includes("Message from Dev:"),
      () => ({ text: "Thanks, Dev. The shelves are fine." }),
    );

    const { window } = await fixture.launch();

    await createTeam(window);

    await window.emulateMedia({ reducedMotion: "reduce" });

    const project = await request(window, {
      type: "create-project",
      name: "Pantry",
      sources: [],
    });

    if (project.type !== "project-created") throw new Error("Expected a real Project");
    const account = project.snapshot.agentAccounts.find((item) => item.harnessId === "chef");
    const dev = project.snapshot.bots.find((bot) => bot.name === "Dev");

    if (!account || !dev) throw new Error("Expected the Chef account and Dev");
    const prompt = "@Dev are the shelves level? fixture:collaborate";
    const started = await request(window, {
      type: "start-mission",
      projectId: project.projectId,
      agentAccountId: account.id,
      mode: "checkout",
      prompt,
      context: {
        mentions: [{ start: 0, end: 4, target: { type: "bot", botId: dev.id } }],
        attachmentIds: [],
      },
      model: null,
      effort: null,
      approvalMode: "auto",
    });

    if (started.type !== "mission-started") throw new Error("Expected a mission");

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, started.missionId);

    const transcript = window.getByRole("log", { name: "Messages", exact: true });

    await expect(
      transcript.getByRole("article", { name: "Agent message", exact: true }).last(),
    ).toContainText("Thanks, Dev. The shelves are fine.", { timeout: 30_000 });

    const work = await openAgentWork(window);
    const collaboratorLine = work.getByRole("button", {
      name: "Message from Dev",
      exact: true,
    });

    await expect(collaboratorLine).toHaveAttribute("aria-expanded", "false", { timeout: 30_000 });

    await collaboratorLine.click();

    await expect(work.getByRole("list", { name: "Message from Dev", exact: true })).toContainText(
      "The shelves are level.",
    );

    await expect(
      transcript.getByRole("article", { name: "Agent message", exact: true }).last(),
    ).toContainText("Thanks, Dev. The shelves are fine.", { timeout: 30_000 });

    expect(
      fixture.server
        .conversationRequests()
        .filter(speaks("Dev"))
        .every((sent) => systemOf(sent).includes("a collaborator in this Chef mission")),
      "Dev answers as a collaborator",
    ).toBe(true);

    const snapshot = await request(window, { type: "snapshot" });

    if (snapshot.type !== "snapshot") throw new Error("Expected a snapshot");

    expect(
      snapshot.snapshot.missions.find((mission) => mission.id === started.missionId)?.ownerBotId,
      "a collaborator never becomes the owner",
    ).toBeNull();

    await window.waitForFunction(() =>
      document
        .getAnimations()
        .every(
          (animation) =>
            !(animation.timeline instanceof DocumentTimeline) || animation.playState !== "running",
        ),
    );

    await desktop.screenshot(test.info().outputPath("agent-messages-collaborator.png"));
  });
});
