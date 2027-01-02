import { expect, test } from "@playwright/test";

import { chooseModel, withModelDesktop } from "./model-fixture";
import { messageText } from "./model-server";

test("forking a mission from a response opens a new mission with the conversation up to it", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(async (desktop, fixture) => {
    const { window } = await fixture.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    const project = await window.evaluate(() =>
      globalThis.window.chef.request({ type: "create-project", name: "Fork", sources: [] }),
    );

    if (project.type !== "project-created") throw new Error("Expected a real Project");
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    await chooseModel(window);
    await window.getByLabel("Prompt", { exact: true }).fill("Where is the flour?");
    await window.getByRole("button", { name: "Start mission", exact: true }).click();
    const complete = window.getByRole("status").filter({ hasText: /^Response complete$/ });

    await expect(complete).toBeVisible();
    await expect(window).toHaveURL(/#\/missions\/[^/]+$/);

    const original = new URL(window.url()).hash;

    const composer = window.getByRole("combobox", { name: "Message", exact: true });
    await composer.fill("And the sugar?");
    await window.getByRole("button", { name: "Send message", exact: true }).click();
    const prompts = window.getByRole("article", { name: "You message", exact: true });
    const responses = window.getByRole("article", { name: "Agent message", exact: true });

    await expect(responses).toHaveCount(2);
    await expect(complete).toBeVisible();

    const more = async (message: typeof responses) => {
      await message.locator('[data-slot="message-bubble"]').hover();
      await message.getByRole("button", { name: "More actions", exact: true }).click();
    };

    const forkItem = window.getByRole("menuitem", { name: "Fork to new mission", exact: true });

    await more(prompts.first());

    const rewindItem = window.getByRole("menuitem", { name: /^Rewind to here/ });

    await expect(rewindItem).toBeVisible();
    await expect(forkItem).toHaveCount(0);

    await window.keyboard.press("Escape");

    await expect(rewindItem).toHaveCount(0);

    await more(responses.first());

    await expect(forkItem).toBeVisible();

    await desktop.screenshot(test.info().outputPath("fork-action.png"));
    await forkItem.click();

    await expect.poll(() => new URL(window.url()).hash).not.toBe(original);
    await expect(window).toHaveURL(/#\/missions\/[^/]+$/);
    await expect(prompts).toHaveCount(1);
    await expect(responses).toHaveCount(1);
    await expect(prompts.first()).toContainText("Where is the flour?");

    await desktop.screenshot(test.info().outputPath("forked-mission.png"));

    const before = fixture.server.conversationRequests().length;

    await composer.fill("And the salt?");
    await window.getByRole("button", { name: "Send message", exact: true }).click();

    await expect(responses).toHaveCount(2);
    await expect(complete).toBeVisible();

    const said = (fixture.server.conversationRequests().slice(before)[0]?.messages ?? []).flatMap(
      (message) => (message.role === "user" ? [messageText(message)] : []),
    );

    expect(said.some((text) => text.includes("Where is the flour?"))).toBe(true);
    expect(said.some((text) => text.includes("And the salt?"))).toBe(true);
    expect(said.some((text) => text.includes("And the sugar?"))).toBe(false);

    const snapshot = await window.evaluate(() =>
      globalThis.window.chef.request({ type: "snapshot" }),
    );

    if (snapshot.type !== "snapshot") throw new Error("Expected a snapshot");

    expect(snapshot.snapshot.missions).toHaveLength(2);

    await window.evaluate((hash) => {
      location.hash = hash;
    }, original);

    await expect(prompts).toHaveCount(2);
    await expect(responses).toHaveCount(2);
    await expect(prompts.last()).toContainText("And the sugar?");
  });
});
