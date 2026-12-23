import { expect, test, type Locator } from "@playwright/test";

import { createTeam, withPiDesktop } from "./pi-fixture";
import { lastUserText, messageText, type PiModelRequest } from "./pi-model-server";

const speaksAsDev = (request: PiModelRequest) =>
  request.kind === "conversation" &&
  request.messages.some((message) => messageText(message).includes("You are Dev, "));

test("an agent's avatar comes alive in the sidebar and on its page, follows what the agent is doing, and holds still under reduced motion or without WebGL", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    pi.server.script(
      (request) => speaksAsDev(request) && lastUserText(request).includes("fixture:avatar"),
      () => ({ chunks: ["Stirring ", { hold: "stirring" }, "done."] }),
    );

    const { window } = await pi.launch();

    await createTeam(window);

    await window.emulateMedia({ reducedMotion: "no-preference" });
    const drawsLive = await window.evaluate(
      () => document.createElement("canvas").getContext("webgl2") !== null,
    );

    const comesAlive = async (badge: Locator) => {
      await expect(badge.locator("canvas[data-live]")).toHaveCount(drawsLive ? 1 : 0);
      await expect(badge.locator("svg[data-avatar]")).toHaveCSS("opacity", drawsLive ? "0" : "1");
    };

    const sidebar = window.getByRole("navigation", { name: "Main", exact: true });

    await sidebar.getByRole("button", { name: "Agents", exact: true }).click();
    const devRow = sidebar.getByRole("link", { name: "Dev, Software developer", exact: true });

    await expect(devRow.locator("[data-avatar]")).toHaveAttribute("data-avatar", "pup");
    await expect(devRow.locator("[data-mood]")).toHaveAttribute("data-mood", "idle");

    await comesAlive(devRow);

    await devRow.click();
    const title = window.getByRole("heading", { level: 1, name: "Dev", exact: true });

    await window.getByRole("button", { name: "Agent sidebar", exact: true }).click();
    const portrait = window
      .getByRole("complementary", { name: "Agent sidebar", exact: true })
      .locator("[data-mood]");

    await expect(portrait).toHaveAttribute("data-mood", "idle");

    await comesAlive(portrait);

    await window
      .getByRole("form", { name: "Message Dev", exact: true })
      .getByLabel("Message", { exact: true })
      .click();

    await window.keyboard.type("stir the pot fixture:avatar");
    await window.keyboard.press("Enter");
    await pi.server.waiting("stirring");

    await expect(devRow.locator("[data-mood]")).toHaveAttribute("data-mood", "working");
    await expect(title.locator("[data-mood]")).toHaveAttribute("data-mood", "working");
    await expect(portrait).toHaveAttribute("data-mood", "working");

    await desktop.screenshot(test.info().outputPath("agent-avatar-working.png"));
    pi.server.release("stirring");

    await expect(portrait).toHaveAttribute("data-mood", "finished", { timeout: 30_000 });
    await expect(devRow.locator("[data-mood]")).toHaveAttribute("data-mood", "idle");

    await desktop.screenshot(test.info().outputPath("agent-avatar-finished.png"));
    await window.emulateMedia({ reducedMotion: "reduce" });

    await expect(window.locator("canvas[data-live]")).toHaveCount(0);
    await expect(portrait.locator("[data-avatar]")).toBeVisible();

    await window.emulateMedia({ reducedMotion: "no-preference" });

    await comesAlive(portrait);
  });
});
