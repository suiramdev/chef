import type { Command, Reply } from "@chef/protocol";
import { expect, test, type Page } from "@playwright/test";

import { createTeam, withModelDesktop } from "./model-fixture";
import { lastToolResult, lastUserText, messageText, type ModelRequest } from "./model-server";

const systemOf = (request: ModelRequest) =>
  request.messages
    .filter((message) => message.role === "system" || message.role === "developer")
    .map(messageText)
    .join("\n");

function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

test("a mission owned by an agent waits on the user in the agent's chat, where its approval is answered, and its result stays in the mission until the user asks", async () => {
  test.setTimeout(150_000);
  await withModelDesktop(async (desktop, fixture) => {
    fixture.server.script("fixture:owned-approval", (sent, step) =>
      step === 0
        ? { toolCall: { name: "bash", arguments: { command: "printf pantry-stocked" } } }
        : {
            text: lastToolResult(sent)?.includes("pantry-stocked")
              ? "The pantry is stocked."
              : "The command was denied.",
          },
    );

    fixture.server.script(
      (sent) =>
        sent.kind === "conversation" &&
        systemOf(sent).includes("You are Dev, ") &&
        lastUserText(sent).includes("How is the pantry?"),
      () => ({ text: "Your pantry mission is done: the pantry is stocked." }),
    );

    const { window, account } = await fixture.launch();

    await createTeam(window);

    await window.emulateMedia({ reducedMotion: "reduce" });
    const snapshot = await request(window, { type: "snapshot" });

    if (snapshot.type !== "snapshot") throw new Error("Expected a snapshot");
    const dev = snapshot.snapshot.bots.find((bot) => bot.name === "Dev");

    if (!dev) throw new Error("Expected the created agent Dev");
    const started = await request(window, {
      type: "start-mission",
      projectId: null,
      agentAccountId: account.id,
      mode: "checkout",
      prompt: "Stock the pantry fixture:owned-approval",
      context: { mentions: [], attachmentIds: [] },
      model: null,
      effort: null,
      approvalMode: "ask",
      ownerBotId: dev.id,
    });

    if (started.type !== "mission-started") throw new Error("Expected a mission");

    await window.evaluate((id) => {
      location.hash = `/agents/${id}`;
    }, dev.id);

    await expect(window.getByRole("heading", { level: 1, name: "Dev", exact: true })).toBeVisible();

    const chat = window.getByRole("region", { name: "Chat with Dev", exact: true });
    const waiting = chat.getByRole("region", { name: "Waiting on you", exact: true });

    await expect(waiting).toBeVisible({ timeout: 30_000 });

    const mission = await request(window, { type: "snapshot" });

    if (mission.type !== "snapshot") throw new Error("Expected a snapshot");
    const name = mission.snapshot.missions.find((item) => item.id === started.missionId)?.name;

    if (!name) throw new Error("Expected the started mission");
    const entry = waiting.getByRole("listitem", { name: `${name} waits on you`, exact: true });
    const approval = entry.getByRole("region", { name: "Agent approval", exact: true });

    await expect(entry).toContainText("needs 1 approval");
    await expect(approval).toContainText("printf pantry-stocked");

    await desktop.screenshot(test.info().outputPath("agent-chat-waiting-on-you.png"));

    await approval.getByRole("button", { name: "Allow once", exact: true }).click();

    await expect(waiting).toHaveCount(0);

    await expect
      .poll(
        async () => {
          const replay = await request(window, {
            type: "thread",
            missionId: started.missionId,
            after: 0,
          });

          return replay.type === "thread-state"
            ? replay.events.findLast((event) => event.type === "run-status")?.status
            : undefined;
        },
        { timeout: 30_000 },
      )
      .toBe("completed");

    const answers = window.getByRole("article", { name: "Dev message", exact: true });

    await expect(answers).toHaveCount(0);

    const sent = await request(window, {
      type: "send-agent-message",
      botId: dev.id,
      prompt: "How is the pantry?",
      context: { mentions: [], attachmentIds: [] },
    });

    expect(sent.type).not.toBe("error");

    await expect(answers.last()).toContainText(
      "Your pantry mission is done: the pantry is stocked.",
      { timeout: 30_000 },
    );

    expect(
      fixture.server
        .conversationRequests()
        .some(
          (sent) =>
            systemOf(sent).includes("You are Dev, ") &&
            lastUserText(sent).includes("How is the pantry?") &&
            lastUserText(sent).includes("The pantry is stocked."),
        ),
      "Dev knows the mission's final message when asked",
    ).toBe(true);

    await desktop.screenshot(test.info().outputPath("agent-chat-mission-report.png"));
  });
});
