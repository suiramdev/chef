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
      location.hash = "/settings/models/connections";
    });

    const card = window.getByRole("region", {
      name: "Model providers",
      exact: true,
    });

    await expect(
      window.getByRole("heading", { level: 1, name: "API keys & sign-ins" }),
    ).toBeVisible();

    await expect(card).toContainText("Pi has no model provider yet", {
      timeout: 20_000,
    });

    const providers = card.getByRole("list", {
      name: "Model providers",
      exact: true,
    });

    const lab = providers.getByRole("listitem", {
      name: "Local Lab",
      exact: true,
    });

    await expect(providers.getByRole("listitem").nth(1)).toBeVisible({
      timeout: 20_000,
    });

    const anthropic = providers.getByRole("listitem", {
      name: "Anthropic",
      exact: true,
    });

    await card.getByLabel("Search providers", { exact: true }).fill("Anthropic");

    await expect(
      anthropic.getByRole("button", {
        name: "Add API key for Anthropic",
        exact: true,
      }),
    ).toBeVisible();

    await expect(
      anthropic.getByRole("button", {
        name: "Sign in to Anthropic",
        exact: true,
      }),
    ).toBeVisible();

    await desktop.screenshot(test.info().outputPath("anthropic-provider.png"));

    await card.getByLabel("Search providers", { exact: true }).fill("Local Lab");

    await expect(lab).toBeVisible();
    await expect(providers.getByRole("listitem")).toHaveCount(1);
    await expect(lab).toContainText("Not set up");
    await expect(
      lab.getByRole("button", { name: "Sign out of Local Lab", exact: true }),
    ).toHaveCount(0);

    const addKey = lab.getByRole("button", {
      name: "Add API key for Local Lab",
      exact: true,
    });

    const key = lab.getByLabel("Enter API key", { exact: true });

    await addKey.click();

    await expect(key).toBeVisible({ timeout: 20_000 });

    await lab.getByRole("button", { name: "Cancel sign-in", exact: true }).click();

    await expect(key).toHaveCount(0, { timeout: 20_000 });
    await expect(lab).toContainText("Not set up");

    await addKey.click();

    await expect(key).toBeVisible({ timeout: 20_000 });
    await expect(key).toHaveAttribute("type", "password");
    await expect(key).toHaveAttribute("autocomplete", "off");

    await key.fill(secret);
    await desktop.screenshot(test.info().outputPath("api-key-prompt.png"));
    await lab.getByRole("button", { name: "Continue", exact: true }).click();

    await expect(lab).toContainText("Configured · API key saved in Chef", {
      timeout: 20_000,
    });

    await expect(key).toHaveCount(0);
    await expect(lab.getByRole("alert")).toHaveCount(0);
    await expect(
      lab.getByRole("button", { name: "Sign out of Local Lab", exact: true }),
    ).toBeVisible();

    await expect(card).toContainText("Pi can use Local Lab", {
      timeout: 20_000,
    });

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

    await picker.getByRole("button", { name: /^Local Lab/ }).click();
    await picker.getByRole("option", { name: /^Lab Model/ }).click();

    await expect(form.getByRole("button", { name: /^Model: / })).toContainText("Lab Model");

    await form.getByLabel("Prompt", { exact: true }).fill("Answer from the local lab");
    await form.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\//);
    await expect(window.getByRole("article", { name: "Chef message", exact: true })).toContainText(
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
      location.hash = "/settings/models/connections";
    });

    await expect(card).toBeVisible();

    await card.getByLabel("Search providers", { exact: true }).fill("Local Lab");

    await expect(lab).toContainText("Configured · API key saved in Chef");

    await lab.getByRole("button", { name: "Sign out of Local Lab", exact: true }).click();

    await expect(lab).toContainText("Not set up", { timeout: 20_000 });
    await expect(
      lab.getByRole("button", { name: "Sign out of Local Lab", exact: true }),
    ).toHaveCount(0);

    await desktop.screenshot(test.info().outputPath("provider-signed-out.png"));
  }).finally(() => server.close());
});
