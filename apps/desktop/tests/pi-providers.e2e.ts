import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { withDesktop } from "./desktop-fixture";
import { lastUserText, startPiModelServer } from "./pi-model-server";

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

const secret = "sk-local-e2e";

test("Pi model providers are set up, used and signed out entirely from Chef Settings", async () => {
  test.setTimeout(180_000);
  const server = await startPiModelServer({ requireApiKey: secret });

  await withDesktop(async (desktop) => {
    await server.writeModelsJson(desktop.dataDirectory, {
      provider: "local",
      name: "Local Lab",
      models: [{ id: "lab-model", name: "Lab Model" }],
    });

    server.enqueue({ text: "Local Lab answered through Pi." });
    const window = await desktop.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    await window.evaluate(() => {
      location.hash = "/settings/models";
    });

    await expect(window.getByRole("heading", { level: 1, name: "Models" })).toBeVisible();
    await expect(window.getByText("Connect your first account", { exact: true })).toBeVisible({
      timeout: 20_000,
    });

    await desktop.screenshot(test.info().outputPath("no-accounts.png"));

    const add = window.getByRole("button", { name: "Add account", exact: true });
    const dialog = window.getByRole("dialog");
    const key = dialog.getByLabel("Enter API key", { exact: true });
    const choose = async (provider: string) => {
      await dialog.getByRole("combobox", { name: "Provider", exact: true }).fill(provider);
      await window.getByRole("option", { name: provider, exact: true }).click();
    };

    await add.click();
    await choose("Anthropic");

    await expect(dialog.getByRole("radio")).toHaveCount(2);
    await expect(dialog.getByRole("radio", { name: "Use an API key" })).toBeVisible();

    await desktop.screenshot(test.info().outputPath("anthropic-provider.png"));

    await choose("Local Lab");

    await expect(dialog.getByRole("radio")).toHaveCount(0);

    await dialog.getByRole("button", { name: "Continue", exact: true }).click();

    await expect(key).toBeVisible({ timeout: 20_000 });

    await dialog.getByRole("button", { name: "Cancel sign-in", exact: true }).click();

    await expect(key).toHaveCount(0, { timeout: 20_000 });

    await dialog.getByLabel("Name", { exact: true }).fill("Bench");
    await dialog.getByRole("button", { name: "Continue", exact: true }).click();

    await expect(key).toBeVisible({ timeout: 20_000 });
    await expect(key).toHaveAttribute("type", "password");
    await expect(key).toHaveAttribute("autocomplete", "off");

    await key.fill(secret);
    await desktop.screenshot(test.info().outputPath("api-key-prompt.png"));
    await dialog.getByRole("button", { name: "Continue", exact: true }).click();

    await expect(dialog).toHaveCount(0, { timeout: 20_000 });

    const lab = window.getByRole("region", { name: "Local Lab", exact: true });
    const bench = lab.getByRole("listitem", { name: "Bench", exact: true });

    await expect(bench).toContainText("API key");

    await expect(window.locator("body")).not.toContainText(secret, {
      useInnerText: true,
    });

    expect(
      await window.evaluate(
        (value) =>
          Array.from(document.querySelectorAll("input, textarea")).some(
            (field) =>
              (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) &&
              field.value.includes(value),
          ),
        secret,
      ),
    ).toBe(false);

    await desktop.screenshot(test.info().outputPath("provider-configured.png"));

    const created = await request(window, {
      type: "create-project",
      name: "Pantry",
      sources: [],
    });

    if (created.type !== "project-created") throw new Error("Expected a real Project");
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

    await picker.getByRole("option", { name: /^Lab Model/ }).click();

    await expect(form.getByRole("button", { name: /^Model: / })).toContainText("Lab Model");

    await form.getByLabel("Prompt", { exact: true }).fill("Answer from the local lab");
    await form.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\//);
    await expect(window.getByRole("article", { name: "Agent message", exact: true })).toContainText(
      "Local Lab answered through Pi.",
      { timeout: 20_000 },
    );

    const turns = server
      .conversationRequests()
      .filter((sent) => lastUserText(sent).includes("Answer from the local lab"));

    expect(turns.map((sent) => [sent.model, sent.authorization, sent.status])).toEqual([
      ["lab-model", `Bearer ${secret}`, 200],
    ]);

    await desktop.screenshot(test.info().outputPath("pi-thread.png"));

    await window.evaluate(() => {
      location.hash = "/settings/models";
    });

    await bench.getByRole("button", { name: "More actions for Bench", exact: true }).click();
    await window.getByRole("menuitem", { name: "Remove account", exact: true }).click();
    await window
      .getByRole("alertdialog")
      .getByRole("button", { name: "Remove account", exact: true })
      .click();

    await expect(window.getByText("Connect your first account", { exact: true })).toBeVisible({
      timeout: 20_000,
    });
  }).finally(() => server.close());
});
