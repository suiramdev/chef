import { expect, test } from "@playwright/test";

import { chooseModel, withModelDesktop } from "./model-fixture";
import { lastUserText } from "./model-server";

test("reacting to a message starts the agent, shows on the message and can be taken back", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(async (desktop, fixture) => {
    const { window } = await fixture.launch();

    const project = await window.evaluate(() =>
      globalThis.window.chef.request({ type: "create-project", name: "Reactions", sources: [] }),
    );

    if (project.type !== "project-created") throw new Error("Expected a real Project");
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    await chooseModel(window);
    await window.getByLabel("Prompt", { exact: true }).fill("Where is the flour?");
    await window.getByRole("button", { name: "Start mission", exact: true }).click();

    const complete = window.getByRole("status").filter({ hasText: /^Response complete$/ });
    const prompts = window.locator('[data-slot="message"][data-from="user"]');
    const responses = window.locator('[data-slot="message"][data-from="assistant"]');

    await expect(complete).toBeVisible();
    await expect(responses).toHaveCount(1);

    const answer = responses.first();
    const react = answer.getByRole("button", { name: "React", exact: true });

    await answer.locator('[data-slot="message-bubble"]').hover();
    await react.click();

    const quick = window.getByRole("group", { name: "Quick reactions" });

    await expect(quick.getByRole("button", { name: "Rocket" })).toBeVisible();

    await desktop.screenshot(test.info().outputPath("reaction-picker.png"));
    await quick.getByRole("button", { name: "Thumbs up" }).click();

    const thumb = answer.getByRole("button", { name: /^Thumbs up/ });

    await expect(thumb).toBeVisible();

    await desktop.screenshot(test.info().outputPath("reaction-burst.png"));

    await expect(responses).toHaveCount(2);
    await expect(complete).toBeVisible();
    await expect(prompts).toHaveCount(1);

    expect(
      fixture.server.conversationRequests().map((request) => lastUserText(request)),
    ).toContainEqual(
      expect.stringContaining("I reacted with 👍 to your message:\n\n> Fixture streamed reply."),
    );

    const asked = fixture.server.conversationRequests().length;

    await window.reload();

    await expect(thumb).toBeVisible();

    await desktop.screenshot(test.info().outputPath("reaction-taken.png"));
    await thumb.click();

    await expect(thumb).toHaveCount(0);

    await window.reload();

    await expect(responses).toHaveCount(2);
    await expect(thumb).toHaveCount(0);
    expect(fixture.server.conversationRequests()).toHaveLength(asked);
  });
});
