import { expect, test } from "@playwright/test";

import { missionTitle } from "./mission-sidebar";
import { chooseModel, createTeam, withModelDesktop } from "./model-fixture";
import { lastUserText, messageText, type ModelRequest } from "./model-server";
import { openAgentWork } from "./thinking";

const systemOf = (request: ModelRequest) =>
  request.messages
    .filter((message) => message.role === "system" || message.role === "developer")
    .map(messageText)
    .join("\n");

const persona = /You are (Lead|Dev|Reviewer|Recruiter), /;

test("the composers never pick an agent, so a mission from the home composer has no agent; right-clicking the mission and choosing Hand off gives it to an agent who answers from then on, and shows the change in the mission and the agent's chat; a mission without an owner never reads No agent", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(async (desktop, fixture) => {
    fixture.server.script(
      (request) =>
        request.kind === "conversation" &&
        !persona.test(systemOf(request)) &&
        lastUserText(request).includes("fixture:hand-off"),
      () => ({ text: "Chef stocked the larder." }),
    );

    fixture.server.script(
      (request) =>
        request.kind === "conversation" &&
        systemOf(request).includes("You are Reviewer, ") &&
        lastUserText(request).includes("And the cellar?"),
      () => ({ reasoning: "Counting the bottles on each rack.", text: "The cellar is dry." }),
    );

    fixture.server.script(
      (request) =>
        request.kind === "conversation" &&
        !persona.test(systemOf(request)) &&
        lastUserText(request).includes("Back to you"),
      () => ({ text: "Chef is back." }),
    );

    const { window } = await fixture.launch();

    await createTeam(window);

    await window.emulateMedia({ reducedMotion: "reduce" });

    const created = await window.evaluate(() =>
      globalThis.window.chef.request({ type: "create-project", name: "Larder", sources: [] }),
    );

    if (created.type !== "project-created") throw new Error("Expected a real Project");
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    await chooseModel(window);

    const agentControls = window.locator(
      '[role="button"][aria-label^="Agent: "], button[aria-label^="Agent: "], a[aria-label^="Agent: "], [role="img"][aria-label^="Agent: "]',
    );

    await expect(window.getByRole("form", { name: "New mission", exact: true })).toBeVisible();
    await expect(agentControls).toHaveCount(0);

    await window.getByRole("combobox", { name: "Prompt", exact: true }).click();
    await window.keyboard.type("stock the larder fixture:hand-off");
    await window.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window.getByRole("article", { name: "Agent message", exact: true })).toContainText(
      "Chef stocked the larder.",
      { timeout: 30_000 },
    );

    const missionId = new URL(window.url()).hash.split("/").at(-1)?.split("?")[0];

    if (!missionId) throw new Error("Expected the mission route");

    const message = window.getByRole("combobox", { name: "Message", exact: true });
    const row = window
      .getByRole("navigation", { name: "Main", exact: true })
      .locator(`a[href$="/missions/${missionId}"]`);

    await expect(agentControls).toHaveCount(0);
    await expect(message).toHaveAttribute("aria-placeholder", /^Write a message…/);
    await expect(window.getByText("No agent")).toHaveCount(0);

    const choices = window.getByRole("menuitemradio");

    await row.click({ button: "right" });
    await window.getByRole("menuitem", { name: "Hand off", exact: true }).click();

    await expect(choices.filter({ hasText: /^Reviewer/ })).toHaveAttribute("aria-checked", "false");
    await expect(choices.filter({ hasText: /^Dev/ })).toBeVisible();
    await expect(window.locator('[role="menuitemradio"][aria-checked="true"]')).toHaveCount(0);
    await expect(window.getByText("No agent")).toHaveCount(0);

    await window.waitForFunction(() =>
      document
        .getAnimations()
        .every(
          (animation) =>
            !(animation.timeline instanceof DocumentTimeline) || animation.playState !== "running",
        ),
    );

    await desktop.screenshot(test.info().outputPath("hand-off-menu.png"));
    await choices.filter({ hasText: /^Reviewer/ }).click();

    await expect(window.getByRole("menu")).toHaveCount(0);

    await expect(row).toHaveAccessibleName(/, owned by Reviewer$/);

    await missionTitle(window).click();

    await expect(window.getByRole("link", { name: "Owner: Reviewer", exact: true })).toBeVisible();

    await window.keyboard.press("Escape");

    await expect(window.getByRole("note")).toHaveCount(0);

    await openAgentWork(window);

    await expect(
      window.getByRole("note").filter({ hasText: "You handed this mission to Reviewer" }),
    ).toBeVisible();

    await expect(agentControls).toHaveCount(0);
    await expect(message).toHaveAttribute("aria-placeholder", /^Message Reviewer…/);
    await expect(
      window.getByRole("article", { name: "Reviewer message", exact: true }),
    ).toHaveCount(0);

    await message.click();
    await window.keyboard.type("And the cellar?");
    await window.keyboard.press("Enter");

    const reply = window.getByRole("article", { name: "Reviewer message", exact: true });

    await expect(reply).toContainText("The cellar is dry.", { timeout: 30_000 });
    await expect(
      window.getByRole("region", { name: "Agent activity", exact: true }).last(),
    ).toBeVisible();

    await window.waitForFunction(() =>
      document
        .getAnimations()
        .every(
          (animation) =>
            !(animation.timeline instanceof DocumentTimeline) || animation.playState !== "running",
        ),
    );

    await desktop.screenshot(test.info().outputPath("hand-off-thread.png"));

    await missionTitle(window).click();
    await window.getByRole("link", { name: "Owner: Reviewer", exact: true }).click();

    await expect(
      window.getByRole("heading", { level: 1, name: "Reviewer", exact: true }),
    ).toBeVisible();

    await openAgentWork(window);

    await expect(
      window.getByRole("note").filter({ hasText: /^You handed .+ to Reviewer$/ }),
    ).toBeVisible();

    await desktop.screenshot(test.info().outputPath("hand-off-agent-chat.png"));
    await row.click();
    await window.evaluate(
      (id) =>
        globalThis.window.chef.request({
          type: "hand-off-mission",
          missionId: id,
          ownerBotId: null,
        }),
      missionId,
    );

    await expect(row).not.toHaveAccessibleName(/owned by/);
    await expect(window.getByText("No agent")).toHaveCount(0);

    await openAgentWork(window);

    await expect(
      window.getByRole("note").filter({ hasText: "You took back this mission from Reviewer" }),
    ).toBeVisible();

    await message.click();
    await window.keyboard.type("Back to you");
    await window.keyboard.press("Enter");

    await expect(
      window.getByRole("article", { name: "Agent message", exact: true }).last(),
    ).toContainText("Chef is back.", { timeout: 30_000 });

    expect(
      fixture.server
        .conversationRequests()
        .filter((request) => lastUserText(request).includes("And the cellar?"))
        .every((request) => systemOf(request).includes("You are Reviewer, ")),
      "the agent the mission was handed to answers it",
    ).toBe(true);
  });
});
