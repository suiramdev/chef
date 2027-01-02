import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { withDesktop } from "./desktop-fixture";
import { startModelServer } from "./model-server";
import { openAgentWork } from "./thinking";

const request = (window: Page, command: Command): Promise<Reply> =>
  window.evaluate((value) => globalThis.window.chef.request(value), command);

test("A used-up account hands over to the next one, and Models shows who is in use", async () => {
  test.setTimeout(180_000);
  const server = await startModelServer({
    quota: () => [
      { meterId: "5h", label: "5-hour", usedPercent: 35 },
      { meterId: "week", label: "Weekly", usedPercent: 86 },
    ],
    respond: ({ authorization }) =>
      authorization === "Bearer sk-lab-personal-key"
        ? {
            httpFailure: {
              status: 429,
              body: "You have hit your usage limit.",
              resetsAt: new Date(Date.now() + 90 * 60_000).toISOString(),
            },
          }
        : { text: "Answered from Work." },
  });

  await withDesktop(async (desktop) => {
    await server.installAgent(desktop.dataDirectory, [
      { id: "lab-large", name: "Lab Large", reasoning: true },
      { id: "lab-small", name: "Lab Small" },
    ]);

    const window = await desktop.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    await desktop.resize(1280, 1000);
    await window.evaluate(() => {
      location.hash = "/settings/models";
    });

    const dialog = window.getByRole("dialog");

    const connect = async (name: string, key: string) => {
      await dialog.getByLabel("Name", { exact: true }).fill(name);
      await dialog.getByRole("button", { name: "Continue", exact: true }).click();
      await dialog.getByRole("radio", { name: "OpenRouter", exact: true }).click();
      await dialog.getByRole("button", { name: "Continue", exact: true }).click();
      await dialog.getByLabel("Paste your OpenRouter API key", { exact: true }).fill(key);
      await dialog.getByRole("button", { name: "Continue", exact: true }).click();

      await expect(dialog).toHaveCount(0, { timeout: 20_000 });
    };

    await window
      .getByRole("button", { name: "Add account", exact: true })
      .click({ timeout: 20_000 });

    await dialog.getByRole("combobox", { name: "Agent", exact: true }).fill("OpenCode");
    await window.getByRole("option", { name: "OpenCode", exact: true }).click();
    await connect("Personal", "sk-lab-personal-key");

    await window.getByRole("button", { name: "Add another OpenCode account", exact: true }).click();

    await expect(dialog).toContainText("You already have 1 OpenCode account");

    await desktop.screenshot(test.info().outputPath("add-account.png"));
    await connect("Work", "sk-lab-company-key");

    const accounts = window.getByRole("list", { name: "OpenCode accounts", exact: true });
    const order = window.getByRole("region", { name: "Model order", exact: true });
    const models = order.getByRole("listitem");

    await expect(accounts.getByRole("listitem")).toContainText(["Personal", "Work"]);

    await order.getByRole("button", { name: "Model: Choose a first model" }).click();
    await window.getByRole("option", { name: "Lab Large", exact: true }).click();

    await expect(models).toHaveCount(1);

    await order.getByRole("button", { name: "Model: Add fallback model" }).click();

    await expect(window.getByRole("option", { name: "Lab Large", exact: true })).toHaveCount(0);

    await window.getByRole("option", { name: "Lab Small", exact: true }).click();

    await expect(models).toHaveCount(2);

    const snapshot = await request(window, { type: "snapshot" });

    if (snapshot.type !== "snapshot") throw new Error("Expected a snapshot");
    const agentAccountId = snapshot.snapshot.agentAccounts[0]!.id;
    const created = await request(window, {
      type: "create-project",
      name: "Pantry",
      sources: [],
    });

    if (created.type !== "project-created") throw new Error("Expected a real Project");

    const started = await request(window, {
      type: "start-mission",
      projectId: created.projectId,
      agentAccountId,
      model: null,
      effort: null,
      approvalMode: "auto",
      mode: "checkout",
      prompt: "Count the jars",
      context: { mentions: [], attachmentIds: [] },
    });

    if (started.type !== "mission-started") throw new Error("Expected a started Mission");

    await window.evaluate((id) => {
      location.hash = `/missions/${id}`;
    }, started.snapshot.missions[0]!.id);

    await expect(window.getByText("Answered from Work.").first()).toBeVisible({ timeout: 20_000 });

    await openAgentWork(window);

    await expect(
      window.getByText(/^Personal \(OpenCode\) is used up until .* Chef continues with Work/),
    ).toBeVisible();

    await desktop.screenshot(test.info().outputPath("conversation.png"));

    await window.evaluate(() => {
      location.hash = "/settings/models";
    });

    await expect(accounts.getByRole("listitem", { name: "Personal" })).toContainText(
      /Used up until \d/,
    );

    await expect(accounts.getByRole("listitem", { name: "Work" })).toContainText("In use");
    await expect(
      accounts.getByRole("listitem", { name: "Work" }).getByRole("meter", { name: "Weekly quota" }),
    ).toHaveAttribute("aria-valuenow", "86");

    await expect(models.first()).toContainText("on Work while Personal is used up");

    await desktop.screenshot(test.info().outputPath("models.png"));

    await window.getByRole("button", { name: "Move Work", exact: true }).focus();
    await window.keyboard.press("ArrowUp");

    await expect(accounts.getByRole("listitem")).toContainText(["Work", "Personal"]);

    await accounts.getByRole("button", { name: "More actions for Work", exact: true }).click();
    await desktop.screenshot(test.info().outputPath("account-menu.png"));
    await window.getByRole("menuitem", { name: "Pause", exact: true }).click();

    await expect(accounts.getByRole("listitem", { name: "Work" })).toContainText("Paused");
    await expect(order).toContainText("Everything is used up");

    await window
      .getByRole("switch", { name: "Then switch to the next model", exact: true })
      .click();

    await expect(models.nth(1)).toContainText("Not used while switching models is off");

    await desktop.resize(720, 900);
    await desktop.screenshot(test.info().outputPath("models-narrow.png"));
  }).finally(() => server.close());
});
