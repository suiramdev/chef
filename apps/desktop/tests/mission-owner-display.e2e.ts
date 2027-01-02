import { expect, test, type Page } from "@playwright/test";

import { missionTitle } from "./mission-sidebar";
import { chooseModel, createTeam, withModelDesktop } from "./model-fixture";
import { lastUserText } from "./model-server";

const settled = (window: Page) =>
  window.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (animation) =>
          !(animation.timeline instanceof DocumentTimeline) || animation.playState !== "running",
      ),
  );

const request = async (window: Page, command: Parameters<Window["chef"]["request"]>[0]) =>
  window.evaluate((sent) => globalThis.window.chef.request(sent), command);

test("a mission's sidebar row and header show its owner agent, open the owner's page, and follow the owner live when it is renamed or archived", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(async (desktop, fixture) => {
    fixture.server.script(
      (sent) => sent.kind === "conversation" && lastUserText(sent).includes("fixture:owner-row"),
      () => ({ text: "Shelves sorted." }),
    );

    const { window } = await fixture.launch();

    await createTeam(window);

    await window.emulateMedia({ reducedMotion: "reduce" });

    const created = await request(window, { type: "create-project", name: "Pantry", sources: [] });

    if (created.type !== "project-created") throw new Error("Expected a real Project");

    const listed = await request(window, { type: "list-bots" });

    if (listed.type !== "bots") throw new Error("Expected the agents");
    const dev = listed.bots.find((bot) => bot.name === "Dev");

    if (!dev) throw new Error("Expected the Dev agent");

    await window.getByRole("link", { name: "New mission", exact: true }).click();
    await chooseModel(window);

    await window.getByRole("combobox", { name: "Prompt", exact: true }).click();
    await window.keyboard.type("sort the shelves fixture:owner-row");
    await window.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window.getByRole("article", { name: "Agent message", exact: true })).toContainText(
      "Shelves sorted.",
      { timeout: 30_000 },
    );

    const missionId = new URL(window.url()).hash.split("/").at(-1)?.split("?")[0];

    if (!missionId) throw new Error("Expected the mission route");

    await request(window, { type: "hand-off-mission", missionId, ownerBotId: dev.id });

    const longName =
      "Sort every shelf in the pantry by expiry date and label the jars that have no lid";

    await request(window, { type: "rename-mission", missionId, name: longName });

    const sidebar = window.getByRole("navigation", { name: "Main", exact: true });
    const row = sidebar.locator(`a[href$="/missions/${missionId}"]`);
    const card = window.locator('[data-slot="hover-card-content"]');
    const header = window
      .locator("header")
      .filter({ has: window.getByRole("heading", { level: 1, name: longName }) });

    const owner = window.getByRole("link", { name: "Owner: Dev", exact: true });

    await expect(row).toHaveAccessibleName(`${longName}, owned by Dev`);
    await expect(row).toHaveAccessibleDescription(/Owned by Dev/);
    await expect(row.locator('[data-slot="agent-avatar"]')).toHaveCount(0);
    await expect(header.getByText(/^M-\d+$/)).toBeVisible();
    await expect(owner).toHaveCount(0);

    await missionTitle(window).click();

    await expect(owner).toBeVisible();
    await expect(owner).toContainText("Dev");

    const rowBox = await row.boundingBox();

    if (!rowBox) throw new Error("Expected the row laid out");

    expect(rowBox.height, "a long mission name keeps the row on one line").toBeLessThanOrEqual(32);

    await settled(window);
    await desktop.screenshot(test.info().outputPath("mission-owner-row-and-header.png"));

    await window.keyboard.press("Escape");

    await expect(owner).toHaveCount(0);

    await row.hover();

    await expect(card.locator('[data-slot="agent-avatar"]')).toBeVisible();
    await expect(card.getByText("Dev", { exact: true })).toBeVisible();

    await desktop.screenshot(test.info().outputPath("mission-owner-row-hover-card.png"));
    await window.mouse.move(0, 0);

    await missionTitle(window).click();
    await owner.click();

    await expect(window.getByRole("heading", { level: 1, name: "Dev", exact: true })).toBeVisible();
    expect(window.url()).toContain(`/agents/${dev.id}`);

    await row.click();

    const longAgent = "Dev the pantry keeper who never leaves a jar without a label";

    await request(window, { type: "update-bot", botId: dev.id, name: longAgent });

    await expect(row).toHaveAccessibleName(`${longName}, owned by ${longAgent}`);

    const renamed = window.getByRole("link", { name: `Owner: ${longAgent}`, exact: true });

    await missionTitle(window).click();

    await expect(renamed).toBeVisible();

    const [ownerBox, details] = await Promise.all([
      renamed.boundingBox(),
      window.getByRole("region", { name: "Mission details", exact: true }).boundingBox(),
    ]);

    if (!ownerBox || !details) throw new Error("Expected the details laid out");

    expect(ownerBox.x, "a long agent name stays inside the details").toBeGreaterThanOrEqual(
      details.x,
    );

    expect(ownerBox.x + ownerBox.width).toBeLessThanOrEqual(details.x + details.width);

    await window.keyboard.press("Escape");

    await window.getByRole("button", { name: "Toggle sidebar" }).click();

    await expect(window.getByText("chef.")).toBeHidden();
    await expect(header).toBeVisible();

    await window.getByRole("button", { name: "Toggle sidebar" }).click();

    await expect(window.getByText("chef.")).toBeVisible();

    await request(window, { type: "archive-bot", botId: dev.id, archived: true });

    await expect(row).toHaveAccessibleName(longName);

    await row.hover();

    await expect(card).toBeVisible();
    await expect(card.locator('[data-slot="agent-avatar"]')).toHaveCount(0);

    await window.mouse.move(0, 0);

    await missionTitle(window).click();

    await expect(
      window.getByRole("region", { name: "Mission details", exact: true }),
    ).toBeVisible();

    await expect(window.getByRole("link", { name: /^Owner: / })).toHaveCount(0);

    await settled(window);
    await desktop.screenshot(test.info().outputPath("mission-no-owner.png"));
  });
});
