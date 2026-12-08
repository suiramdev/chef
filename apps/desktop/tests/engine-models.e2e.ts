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
    provider: /^Local Lab/,
    version: /Pi v/,
    models: ["Local One", "Local Two"],
    chosen: "Local Two",
    chosenId: "local-two",
    prompt: "Which model answers?",
  },
] as const;

test("Every self-managed engine lists its own models in Model settings and the picker, and runs on the chosen one", async () => {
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
      location.hash = "/settings/models/connections";
    });

    for (const engine of engines) {
      await expect(
        window.getByRole("heading", { level: 1, name: "API keys & sign-ins" }),
      ).toBeVisible();

      await expect(window.getByText(engine.version)).toBeVisible({
        timeout: 20_000,
      });

      const providers = window.getByRole("region", {
        name: "Model providers",
        exact: true,
      });

      await expect(
        providers.getByRole("list", { name: "Model providers", exact: true }).getByRole("listitem"),
      ).not.toHaveCount(0, { timeout: 20_000 });

      await window.getByRole("link", { name: "Defaults", exact: true }).click();

      const defaults = window.getByRole("region", {
        name: "Default model",
        exact: true,
      });

      await expect(defaults.getByLabel("Title model", { exact: true })).toBeVisible({
        timeout: 20_000,
      });

      await window.getByRole("link", { name: "Available models", exact: true }).click();

      const catalog = window.getByRole("region", {
        name: "Models",
        exact: true,
      });

      for (const model of engine.models)
        await expect(
          catalog.getByRole("switch", { name: `Show ${model}`, exact: true }),
        ).toBeVisible({ timeout: 20_000 });

      await desktop.screenshot(
        test.info().outputPath(`settings-${engine.name.replace(/\W+/g, "-").toLowerCase()}.png`),
      );
    }

    const created = await request(window, {
      type: "create-project",
      name: "Pantry",
      sources: [],
    });

    if (created.type !== "project-created") throw new Error("Expected a real Project");

    for (const engine of engines) {
      await window.evaluate(() => {
        location.hash = "/";
      });

      await window.getByRole("link", { name: "New mission", exact: true }).first().click();
      const form = window.getByRole("form", { name: "New mission", exact: true });

      await form.getByRole("button", { name: /^Model: / }).click();
      const picker = window.getByRole("dialog", {
        name: "Choose model",
        exact: true,
      });

      await picker.getByRole("button", { name: engine.provider }).click();

      for (const model of engine.models)
        await expect(picker.getByRole("option", { name: new RegExp(`^${model}`) })).toBeVisible();

      await picker.getByRole("option", { name: new RegExp(`^${engine.chosen}`) }).click();

      await expect(form.getByRole("button", { name: /^Model: / })).toContainText(engine.chosen);
      await expect(window.getByText("Provider needs attention")).toHaveCount(0);

      await form.getByLabel("Prompt", { exact: true }).fill(engine.prompt);
      await form.getByRole("button", { name: "Start mission", exact: true }).click();

      await expect(window).toHaveURL(/#\/missions\//);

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
