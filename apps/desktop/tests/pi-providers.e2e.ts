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
      location.hash = "/settings/accounts";
    });

    const details = window.getByRole("button", { name: "Account details for Pi", exact: true });
    const card = window.getByRole("region", { name: "Account details for Pi" });

    await details.click();

    await expect(details).toHaveAttribute("aria-expanded", "true");
    await expect(details).toContainText("Sign-in required", { timeout: 20_000 });
    await expect(card.getByRole("heading", { name: "Model providers", exact: true })).toBeVisible();

    const providers = card.getByRole("list", { name: "Model providers", exact: true });
    const lab = providers.getByRole("listitem", { name: "Local Lab", exact: true });

    await expect(providers.getByRole("listitem").nth(1)).toBeVisible({ timeout: 20_000 });

    const anthropic = providers.getByRole("listitem", { name: "Anthropic", exact: true });

    await card.getByLabel("Search providers", { exact: true }).fill("Anthropic");

    await expect(anthropic).toContainText("Chef doesn't use Claude subscriptions.");

    await expect(
      anthropic.getByRole("button", { name: "Add API key for Anthropic", exact: true }),
    ).toBeVisible();

    await expect(
      anthropic.getByRole("button", { name: "Sign in to Anthropic", exact: true }),
    ).toHaveCount(0);

    const snapshot = await request(window, { type: "snapshot" });

    if (snapshot.type !== "snapshot") throw new Error("Expected a snapshot");
    const pi = snapshot.snapshot.agentAccounts.find((account) => account.harnessId === "pi");

    if (!pi) throw new Error("Expected the Pi account");
    const refused = await request(window, {
      type: "start-agent-account-login",
      agentAccountId: pi.id,
      provider: { providerId: "anthropic", method: "oauth" },
    });

    expect(refused).toMatchObject({ type: "error", code: "provider-not-allowed" });

    await desktop.screenshot(test.info().outputPath("anthropic-provider.png"));

    await card.getByLabel("Search providers", { exact: true }).fill("Local Lab");

    await expect(lab).toBeVisible();
    await expect(providers.getByRole("listitem")).toHaveCount(1);
    await expect(lab).toContainText("Not set up");
    await expect(
      lab.getByRole("button", { name: "Sign out of Local Lab", exact: true }),
    ).toHaveCount(0);

    const addKey = lab.getByRole("button", { name: "Add API key for Local Lab", exact: true });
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

    await expect(lab).toContainText("Configured · API key saved in Chef", { timeout: 20_000 });
    await expect(key).toHaveCount(0);
    await expect(lab.getByRole("alert")).toHaveCount(0);
    await expect(
      lab.getByRole("button", { name: "Sign out of Local Lab", exact: true }),
    ).toBeVisible();

    await expect(details).toContainText("Connected · Billed by each provider", {
      timeout: 20_000,
    });

    await expect(window.locator("body")).not.toContainText(secret, { useInnerText: true });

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

    const created = await request(window, { type: "create-project", name: "Pantry", sources: [] });

    if (created.type !== "project-created") throw new Error("Expected a real Project");
    await window.evaluate(() => {
      location.hash = "/";
    });

    await window.getByRole("link", { name: "New thread", exact: true }).first().click();
    const form = window.getByRole("form", { name: "New thread", exact: true });

    await form.getByRole("button", { name: /^Model: / }).click();
    const picker = window.getByRole("dialog", { name: "Choose model", exact: true });
    await picker.getByRole("button", { name: /^Pi/ }).click();
    await picker.getByRole("option", { name: /^Lab Model/ }).click();

    await expect(form.getByRole("button", { name: /^Model: / })).toContainText("Lab Model");

    await form.getByLabel("Prompt", { exact: true }).fill("Answer from the local lab");
    await form.getByRole("button", { name: "Start conversation", exact: true }).click();

    await expect(window).toHaveURL(/#\/threads\//);
    await expect(window.getByRole("article", { name: "Pi message", exact: true })).toContainText(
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
      location.hash = "/settings/accounts";
    });

    await expect(details).toBeVisible();

    if ((await details.getAttribute("aria-expanded")) !== "true") await details.click();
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
