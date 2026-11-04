import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { withDesktop } from "./desktop-fixture";
import { lastUserText, startPiModelServer } from "./pi-model-server";

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

const engines = [
  {
    name: "Pi",
    provider: /^Pi/,
    status: "Connected · Billed by each provider",
    models: ["Local One", "Local Two"],
    chosen: "Local Two",
    chosenId: "local-two",
    prompt: "Which model answers?",
  },
] as const;

test("Every self-managed engine lists its own models in Provider settings and the picker, and runs on the chosen one", async () => {
  test.setTimeout(240_000);
  const server = await startPiModelServer();

  await withDesktop(async (desktop) => {
    await server.writeModelsJson(desktop.dataDirectory, {
      provider: "local",
      name: "Local Lab",
      apiKey: "sk-local-models-json",
      models: [
        { id: "local-one", name: "Local One" },
        { id: "local-two", name: "Local Two" },
      ],
    });

    const window = await desktop.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    await window.evaluate(() => {
      location.hash = "/settings/accounts";
    });

    for (const engine of engines) {
      const details = window.getByRole("button", {
        name: `Account details for ${engine.name}`,
        exact: true,
      });

      await details.click();

      await expect(details).toHaveAttribute("aria-expanded", "true");
      await expect(details).toContainText(engine.status, { timeout: 20_000 });
      await expect(details.locator("svg").first()).toBeVisible();

      const card = window.getByRole("region", { name: `Account details for ${engine.name}` });

      await expect(card.getByRole("heading", { name: "Default model", exact: true })).toBeVisible();
      await expect(card.getByRole("heading", { name: "Models", exact: true })).toBeVisible();

      for (const model of engine.models)
        await expect(card.getByRole("switch", { name: `Show ${model}`, exact: true })).toBeVisible({
          timeout: 20_000,
        });

      await expect(card.getByLabel("Title model", { exact: true })).toBeVisible();

      await details.scrollIntoViewIfNeeded();
      await desktop.screenshot(
        test.info().outputPath(`settings-${engine.name.replace(/\W+/g, "-").toLowerCase()}.png`),
      );
    }

    const created = await request(window, { type: "create-project", name: "Pantry", sources: [] });

    if (created.type !== "project-created") throw new Error("Expected a real Project");

    for (const engine of engines) {
      await window.evaluate(() => {
        location.hash = "/";
      });

      await window.getByRole("link", { name: "New thread", exact: true }).first().click();
      const form = window.getByRole("form", { name: "New thread", exact: true });

      await form.getByRole("button", { name: /^Model: / }).click();
      const picker = window.getByRole("dialog", { name: "Choose model", exact: true });
      await picker.getByRole("button", { name: engine.provider }).click();

      for (const model of engine.models)
        await expect(picker.getByRole("option", { name: new RegExp(`^${model}`) })).toBeVisible();

      await picker.getByRole("option", { name: new RegExp(`^${engine.chosen}`) }).click();

      await expect(form.getByRole("button", { name: /^Model: / })).toContainText(engine.chosen);
      await expect(window.getByText("Provider needs attention")).toHaveCount(0);

      await form.getByLabel("Prompt", { exact: true }).fill(engine.prompt);
      await form.getByRole("button", { name: "Start conversation", exact: true }).click();

      await expect(window).toHaveURL(/#\/threads\//);

      await expect
        .poll(() =>
          server
            .conversationRequests()
            .filter((sent) => lastUserText(sent).includes(engine.prompt))
            .map((sent) => sent.model),
        )
        .toEqual([engine.chosenId]);
    }
  }).finally(() => server.close());
});
