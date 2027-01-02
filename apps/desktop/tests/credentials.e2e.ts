import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { chooseModel, createTeam, withModelDesktop } from "./model-fixture";
import { lastToolResult, type ModelReply } from "./model-server";

const secret = "sk_test_p4ntry-basil-9412";
const everyone = "No agent, Recruiter, Lead, Dev, Reviewer";

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

async function filesWith(directory: string, text: string): Promise<string[]> {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  const found: string[] = [];

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);

    if ((await readFile(file)).includes(text)) found.push(file);
  }

  return found;
}

test("an agent asks for an API key in a secure form, uses it in a command without seeing it, and the user deletes it in Settings", async () => {
  test.setTimeout(150_000);
  await withModelDesktop(async (desktop, fixture) => {
    const prompt = "fixture:credential";
    const sentToModel: string[] = [];

    fixture.server.script(prompt, (sent, step): ModelReply => {
      sentToModel.push(JSON.stringify(sent));

      if (step === 0)
        return {
          toolCall: {
            name: "request_credential",
            arguments: {
              reason: "To list this month’s invoices in your billing account.",
              credentials: [{ name: "BILLING_API_KEY", label: "Billing API key" }],
            },
          },
        };

      if (step === 1)
        return {
          toolCall: {
            name: "run_with_credentials",
            arguments: { command: 'echo "length ${#BILLING_API_KEY}, key $BILLING_API_KEY"' },
          },
        };

      return { text: `Result: ${lastToolResult(sent)?.trim()}` };
    });

    const { window } = await fixture.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    await desktop.resize(1280, 900);
    await request(window, { type: "create-project", name: "Billing", sources: [] });
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const form = window.getByRole("form", { name: "New mission", exact: true });

    await chooseModel(window, form);
    await form.getByLabel("Prompt", { exact: true }).fill(prompt);
    await form.getByRole("button", { name: "Start mission", exact: true }).click();

    const card = window.getByRole("region", { name: "The agent needs a credential", exact: true });
    const audience = card.getByRole("combobox", { name: "Available to this agent only" });
    const input = card.getByLabel("Billing API key", { exact: true });

    await expect(card).toBeVisible({ timeout: 20_000 });
    await expect(card).toContainText("To list this month’s invoices in your billing account.");
    await expect(input).toHaveAttribute("type", "password");

    await card.getByRole("button", { name: "Save", exact: true }).click();

    await expect(card.getByRole("alert")).toHaveText(
      "Enter the Billing API key, or deny this request.",
    );

    await expect(input).toBeFocused();

    await input.fill("abc");
    await input.press("Enter");

    await expect(card.getByRole("alert")).toContainText("too short");

    await input.fill(secret);

    await expect(card.getByRole("alert")).toHaveCount(0);

    await expect(audience).toBeVisible();

    await window.screenshot({ path: test.info().outputPath("credential-form.png") });
    await card.screenshot({ path: test.info().outputPath("credential-card.png") });
    await window.emulateMedia({ colorScheme: "dark" });
    await card.screenshot({ path: test.info().outputPath("credential-dark.png") });
    await window.emulateMedia({ colorScheme: "light" });
    await input.press("Enter");

    await expect(
      window.getByRole("article", { name: "Agent message", exact: true }).last(),
    ).toContainText(`Result: length ${secret.length}, key [hidden: BILLING_API_KEY]`, {
      timeout: 20_000,
    });

    await expect(card).toHaveCount(0);

    expect(sentToModel.join("\n")).not.toContain(secret);
    expect(await filesWith(desktop.dataDirectory, secret)).toEqual([]);

    await window.evaluate(() => {
      location.hash = "/settings/credentials";
    });

    const saved = window.getByRole("list", { name: "Credentials", exact: true });

    await expect(saved.getByRole("listitem")).toContainText("Billing API key");
    await expect(saved.getByRole("listitem")).toContainText("Only missions with no agent");

    await window.screenshot({ path: test.info().outputPath("credentials-settings.png") });

    await saved.getByRole("button", { name: "Delete Billing API key", exact: true }).click();
    await window
      .getByRole("alertdialog")
      .getByRole("button", { name: "Delete", exact: true })
      .click();

    await expect(window.getByText("No credentials yet", { exact: true })).toBeVisible();
  });
});

test("the user adds a credential in Settings, replaces it, and its value never shows or reaches the disk", async () => {
  test.setTimeout(150_000);
  await withModelDesktop(async (desktop, fixture) => {
    const { window } = await fixture.launch();

    await createTeam(window);
    await window.emulateMedia({ reducedMotion: "reduce" });
    await desktop.resize(1280, 900);
    await window.evaluate(() => {
      location.hash = "/settings/credentials";
    });

    const add = window.getByRole("button", { name: "Add credential", exact: true });
    const dialog = window.getByRole("dialog", { name: "Add a credential", exact: true });
    const label = dialog.getByLabel("Label", { exact: true });
    const name = dialog.getByLabel("Variable name", { exact: true });
    const value = dialog.getByLabel("Value", { exact: true });
    const agents = dialog.getByRole("combobox", { name: /^Available to/ });
    const rows = window
      .getByRole("list", { name: "Credentials", exact: true })
      .getByRole("listitem");

    await expect(window.getByText("No credentials yet", { exact: true })).toBeVisible();

    await window.screenshot({ path: test.info().outputPath("credentials-empty.png") });
    await add.click();

    await expect(label).toBeFocused();

    await label.fill("Stripe API key");

    await expect(name).toHaveValue("STRIPE_API_KEY");
    await expect(value).toHaveAttribute("type", "password");

    await value.press("Enter");

    await expect(dialog.getByRole("alert")).toHaveText("Enter the value.");
    await expect(value).toBeFocused();

    await name.fill("NODE_OPTIONS");
    await value.fill(secret);
    await value.press("Enter");

    await expect(dialog.getByRole("alert")).toContainText("system variable");

    await name.fill("STRIPE_API_KEY");
    await window.screenshot({ path: test.info().outputPath("credential-add.png") });
    await value.press("Enter");

    await expect(dialog).toHaveCount(0);
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText("Stripe API key");
    await expect(rows).toContainText("STRIPE_API_KEY");
    await expect(rows).toContainText("Shared with all agents");

    await add.click();

    await expect(value).toHaveValue("");

    await label.fill("Stripe API key");

    await expect(dialog).toContainText("Replaces the saved Stripe API key.");

    await value.fill(`${secret}-2`);
    await agents.click();
    await window.getByRole("option", { name: "No agent", exact: true }).click();

    await expect(agents).toHaveText("No agent");

    await window.getByRole("option", { name: "No agent", exact: true }).click();
    await window.keyboard.press("Escape");
    await value.press("Enter");

    await expect(dialog.getByRole("alert")).toHaveText("Choose at least one agent.");
    await expect(agents).toBeFocused();

    await agents.click();

    for (const agent of ["Lead", "Dev", "Reviewer"])
      await window.getByRole("option", { name: agent, exact: true }).click();

    await window.screenshot({ path: test.info().outputPath("credential-agents.png") });
    await window.keyboard.press("Escape");

    await expect(agents).toHaveText("Lead, Dev, Reviewer");

    await expect(dialog).not.toContainText("Replaces the saved");

    await dialog.getByRole("button", { name: "Add", exact: true }).click();

    await expect(dialog).toHaveCount(0);
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: "Shared with 3 agents" })).toHaveCount(1);

    await add.click();
    await label.fill("Stripe test key");
    await name.fill("STRIPE_API_KEY");
    await value.fill(`${secret}-4`);
    await agents.click();
    await window.getByRole("option", { name: "Dev", exact: true }).click();
    await window.keyboard.press("Escape");
    await dialog.getByRole("button", { name: "Replace", exact: true }).click();

    await expect(dialog).toHaveCount(0);
    await expect(rows).toHaveCount(3);
    await expect(rows.filter({ hasText: "Shared with 2 agents" })).toHaveCount(1);
    await expect(rows.filter({ hasText: "Only Dev" })).toContainText("Stripe test key");

    await add.click();
    await label.fill("Stripe live key");
    await name.fill("STRIPE_API_KEY");
    await value.fill(`${secret}-3`);
    await dialog.getByRole("button", { name: "Replace", exact: true }).click();

    await expect(dialog).toHaveCount(0);
    await expect(rows).toHaveCount(3);

    const shared = rows.filter({ hasText: "Stripe live key" }).getByText("Shared with all agents");

    await shared.hover();

    await expect(window.locator("[data-slot=tooltip-content]")).toHaveText(everyone);

    await window.screenshot({ path: test.info().outputPath("credentials-added.png") });

    const pair = rows.filter({ hasText: "Shared with 2 agents" });

    await pair.getByRole("button", { name: "Edit Stripe API key", exact: true }).click();

    const editor = window.getByRole("dialog", { name: "Edit credential", exact: true });
    const editedAgents = editor.getByRole("combobox", { name: /^Available to/ });

    await expect(editor.getByLabel("Variable name", { exact: true })).toHaveValue("STRIPE_API_KEY");
    await expect(editor.getByLabel("Value", { exact: true })).toHaveValue("");
    await expect(editedAgents).toHaveText("Lead, Reviewer");

    await editor.getByLabel("Label", { exact: true }).fill("Shipping key");
    await editor.getByLabel("Variable name", { exact: true }).fill("SHIPPING_KEY");
    await editedAgents.click();
    await window.getByRole("option", { name: "No agent", exact: true }).click();
    await window.screenshot({ path: test.info().outputPath("credential-edit.png") });
    await window.keyboard.press("Escape");
    await editor.getByRole("button", { name: "Save", exact: true }).click();

    await expect(editor).toHaveCount(0);
    await expect(rows).toHaveCount(3);

    const shipping = rows.filter({ hasText: "SHIPPING_KEY" });

    await expect(shipping).toContainText("Shipping key");
    await expect(shipping).toContainText("Shared with 2 agents and missions with no agent");

    await window.screenshot({ path: test.info().outputPath("credentials-edited.png") });

    await shipping.getByRole("button", { name: "Delete Shipping key", exact: true }).click();

    await window
      .getByRole("alertdialog")
      .getByRole("button", { name: "Delete", exact: true })
      .click();

    await expect(rows).toHaveCount(2);

    expect(await filesWith(desktop.dataDirectory, secret)).toEqual([]);
  });
});
