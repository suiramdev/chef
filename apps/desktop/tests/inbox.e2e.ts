import type { Command, Reply } from "@chef/protocol";
import { expect, test, type Page } from "@playwright/test";

import { setApprovalMode } from "./desktop-fixture";
import { createTeam, withModelDesktop } from "./model-fixture";
import { lastToolResult, type ModelTurn } from "./model-server";

function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

const threadText = async (window: Page, missionId: string) => {
  const replay = await request(window, { type: "thread", missionId, after: 0 });

  return replay.type === "thread-state" ? JSON.stringify(replay.events) : "";
};

test("the Inbox answers a question and an approval, replies to finished work and opens its mission, one at a time", async () => {
  test.setTimeout(180_000);
  await withModelDesktop(async (desktop, fixture) => {
    fixture.server.script("fixture:finished", () => ({ text: "The toggle is in Settings." }));
    fixture.server.script("Open the pull request", () => ({ text: "Pull request opened." }));
    fixture.server.script("fixture:chat", () => ({ text: "Dish plated." }));
    fixture.server.script("fixture:blocked-chat", (_modelRequest, step): ModelTurn =>
      step === 0
        ? {
            toolCall: {
              name: "ask_user_question",
              arguments: {
                questions: [
                  {
                    question: "Which dish?",
                    multiSelect: false,
                    options: [
                      { label: "Soup", description: "Warm" },
                      { label: "Salad", description: "Cold" },
                    ],
                  },
                ],
              },
            },
          }
        : step === 1
          ? {
              toolCall: {
                name: "request_credential",
                arguments: {
                  reason: "To order the ingredients.",
                  credentials: [{ name: "FIXTURE_API_KEY", label: "Fixture API key" }],
                },
              },
            }
          : { text: "Ingredients ordered." },
    );

    fixture.server.script("fixture:question", (modelRequest, step) =>
      step > 0
        ? { text: `Fixture answer: ${lastToolResult(modelRequest) ?? ""}` }
        : {
            toolCall: {
              name: "ask_user_question",
              arguments: {
                questions: [
                  {
                    question: "Which fix should I ship?",
                    multiSelect: false,
                    options: [
                      { label: "Lock", description: "The others wait" },
                      { label: "Retry", description: "Smaller change" },
                    ],
                  },
                ],
              },
            },
          },
    );

    fixture.server.script("fixture:command", (_modelRequest, step) =>
      step > 0
        ? { text: "Command done." }
        : { toolCall: { name: "bash", arguments: { command: "printf inbox-fixture" } } },
    );

    const { window, account } = await fixture.launch();

    await createTeam(window);
    await window.emulateMedia({ reducedMotion: "reduce" });
    await setApprovalMode(window, "ask");

    const start = async (prompt: string) => {
      const started = await request(window, {
        type: "start-mission",
        projectId: null,
        agentAccountId: account.id,
        mode: "checkout",
        prompt,
        context: { mentions: [], attachmentIds: [] },
        model: fixture.model,
        effort: null,
        approvalMode: "ask",
      });

      if (started.type !== "mission-started") throw new Error("Expected a mission");

      return started.missionId;
    };

    const main = window.getByRole("navigation", { name: "Main" });
    const inboxLink = main.getByRole("link", { name: "Inbox", exact: true });
    const count = (value: number) =>
      expect(main.getByText("Waiting for you:").locator("..")).toHaveText(
        `Waiting for you: ${value}`,
        { timeout: 30_000 },
      );

    await inboxLink.click();

    await expect(window.getByRole("heading", { name: "Nothing needs you" })).toBeVisible();
    await expect(main.getByText("Waiting for you:")).toHaveCount(0);

    const finished = await start("fixture:finished");

    await count(1);
    const reply = window.getByRole("article").getByLabel("Message", { exact: true });

    await expect(window.getByText("The toggle is in Settings.", { exact: true })).toBeVisible();

    await reply.fill("Open the pull");

    const asked = await start("fixture:question");

    await count(2);
    await start("fixture:command");
    await count(3);

    await expect(reply).toHaveText("Open the pull");

    await reply.press("s");

    await expect(reply).toHaveText("Open the pulls");

    await reply.fill("Open the pull request");

    await desktop.screenshot(test.info().outputPath("inbox-finished.png"));

    await window.getByRole("button", { name: "Skip", exact: true }).click();

    const question = window.getByRole("heading", { name: "Which fix should I ship?", level: 2 });

    await expect(question).toBeFocused();

    await expect(window.getByRole("radio", { name: /^Retry/ })).toBeVisible();

    await window.keyboard.press("2");

    await expect(window.getByRole("radio", { name: /^Retry/ })).toBeChecked();

    await desktop.screenshot(test.info().outputPath("inbox-question.png"));
    await window.getByRole("button", { name: "Send answers", exact: true }).click();

    const command = window.getByRole("heading", { name: "Wants to run a command", level: 2 });

    await expect(command).toBeFocused();
    await expect.poll(() => threadText(window, asked)).toContain("Retry");

    await desktop.screenshot(test.info().outputPath("inbox-approval.png"));
    await window.getByRole("button", { name: "Show all", exact: true }).click();

    await expect(
      window.getByRole("region", { name: /^Waiting for you to continue/ }).getByRole("listitem"),
    ).toHaveCount(1);

    await expect(window.getByRole("tabpanel").getByText("Chef", { exact: true })).toHaveCount(0);
    await expect(window.getByRole("tabpanel").locator("[data-slot=agent-avatar]")).toHaveCount(0);

    await desktop.screenshot(test.info().outputPath("inbox-all.png"));
    await window.getByRole("button", { name: "One by one", exact: true }).click();
    await window.getByRole("button", { name: "Allow once", exact: true }).click();

    await expect(command).toHaveCount(0);

    await window.getByRole("button", { name: "Show all", exact: true }).click();
    await window
      .getByRole("region", { name: /^Finished since you last looked/ })
      .getByRole("button")
      .first()
      .click();

    await expect(window.getByText("The toggle is in Settings.", { exact: true })).toBeVisible();
    await expect(reply).toHaveText("Open the pull request");

    await window.getByRole("button", { name: "Send message", exact: true }).click();

    await expect
      .poll(() => threadText(window, finished), { timeout: 30_000 })
      .toContain("Pull request opened.");

    await expect(window.getByText("Pull request opened.", { exact: true })).toHaveCount(0);

    await count(3);

    await window.getByRole("heading", { name: "Inbox", level: 1 }).click();
    await window.keyboard.press("m");
    await count(2);
    await window.keyboard.press("m");
    await count(1);

    await expect(window.getByText("Pull request opened.", { exact: true })).toBeVisible();
    await expect(reply).toHaveText("");

    await window.getByRole("heading", { name: "Inbox", level: 1 }).click();
    await window.keyboard.press("o");

    await expect(window).toHaveURL(new RegExp(`/missions/${finished}$`));
    await expect(main.getByText("Waiting for you:")).toHaveCount(0);

    await window.getByRole("tab", { name: "Inbox", exact: true }).click();

    await expect(window.getByRole("heading", { name: "Nothing needs you" })).toBeVisible();

    const snapshot = await request(window, { type: "snapshot" });
    const dev =
      snapshot.type === "snapshot" && snapshot.snapshot.bots.find((bot) => bot.name === "Dev");

    if (!dev) throw new Error("Expected the agent Dev");
    await request(window, {
      type: "send-agent-message",
      botId: dev.id,
      prompt: "fixture:chat",
      context: { mentions: [], attachmentIds: [] },
    });

    await expect(window.getByRole("heading", { name: "Dev replied", level: 2 })).toBeVisible({
      timeout: 30_000,
    });

    await expect(window.getByText("Dish plated.", { exact: true })).toBeVisible();
    await expect(window.getByRole("button", { name: "Open chat", exact: true })).toBeVisible();

    await request(window, {
      type: "send-agent-message",
      botId: dev.id,
      prompt: "fixture:blocked-chat",
      context: { mentions: [], attachmentIds: [] },
    });

    await expect(window.getByRole("heading", { name: "Which dish?", level: 2 })).toBeVisible({
      timeout: 30_000,
    });

    await window.keyboard.press("1");
    await window.getByRole("button", { name: "Send answers", exact: true }).click();

    const credential = window.getByRole("heading", { name: "Dev needs a credential", level: 2 });

    await expect(credential).toBeFocused();

    await window.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
    await window.setViewportSize({ width: 640, height: 720 });
    await desktop.screenshot(test.info().outputPath("inbox-credential-narrow-dark.png"));
    await window.getByLabel("Fixture API key", { exact: true }).fill("fixture-secret");
    await window.getByRole("button", { name: "Save", exact: true }).click();

    await expect(credential).toHaveCount(0);
    await expect(window.getByText("Ingredients ordered.", { exact: true })).toBeVisible({
      timeout: 30_000,
    });
  });
});
