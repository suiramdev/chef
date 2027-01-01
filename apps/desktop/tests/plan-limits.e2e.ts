import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { withDesktop } from "./desktop-fixture";
import { startModelServer } from "./model-server";

const request = (window: Page, command: Command): Promise<Reply> =>
  window.evaluate((value) => globalThis.window.chef.request(value), command);

test("A plan close to its limit warns in the composer, and a run it stops names the limit", async () => {
  test.setTimeout(180_000);
  const resetsAt = new Date(Date.now() + 3 * 86_400_000).toISOString();

  let spent = false;
  const plan = await startModelServer({
    quota: () => [
      { meterId: "5h", label: "5-hour", status: "ok", resetsAt },
      spent
        ? { meterId: "week", label: "Weekly", usedPercent: 100, status: "exceeded", resetsAt }
        : { meterId: "week", label: "Weekly", usedPercent: 91, status: "warning", resetsAt },
    ],
    respond: () =>
      spent
        ? { httpFailure: { status: 429, body: "This request would exceed your limit.", resetsAt } }
        : { text: "Twelve jars on the shelf." },
  });

  await withDesktop(async (desktop) => {
    await plan.installAgent(desktop.dataDirectory, [
      { id: "chef-large", name: "Chef Large" },
      { id: "chef-small", name: "Chef Small" },
    ]);

    let window = await desktop.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    await desktop.resize(1280, 900);

    const snapshot = await request(window, { type: "snapshot" });

    if (snapshot.type !== "snapshot") throw new Error("Expected a snapshot");
    const agentAccountId = snapshot.snapshot.agentAccounts[0]!.id;
    const created = await request(window, { type: "create-project", name: "Pantry", sources: [] });

    if (created.type !== "project-created") throw new Error("Expected a Project");

    const started = await request(window, {
      type: "start-mission",
      projectId: created.projectId,
      agentAccountId,
      model: "opencode/chef-large",
      effort: null,
      approvalMode: "auto",
      mode: "checkout",
      prompt: "Count the jars",
      context: { mentions: [], attachmentIds: [] },
    });

    if (started.type !== "mission-started") throw new Error("Expected a Mission");

    const open = (hash: string) =>
      window.evaluate((value) => {
        location.hash = value;
      }, hash);

    await open(`/missions/${started.missionId}`);

    const warning = window.getByText(/^OpenCode is close to its weekly limit\. Resets /);

    await expect(window.getByText("Twelve jars on the shelf.").first()).toBeVisible({
      timeout: 20_000,
    });

    await expect(warning).toBeVisible();

    await desktop.screenshot(test.info().outputPath("composer-warning.png"));

    await window.getByRole("button", { name: "Choose another model", exact: true }).click();

    await expect(window.getByRole("option", { name: /^Chef Small/ })).toBeVisible();

    await window.keyboard.press("Escape");
    spent = true;

    const message = window.getByRole("combobox", { name: "Message", exact: true });

    await message.click();
    await window.keyboard.type("And the bottles?");
    await window.keyboard.press("Enter");

    const transcript = window.getByRole("log", { name: "Messages", exact: true });

    await expect(
      window.getByText(/^OpenCode reached its weekly limit\. Resets .*\d/).first(),
    ).toBeVisible({ timeout: 20_000 });

    await transcript.getByText("Error details", { exact: true }).click();

    await expect(transcript.getByText(/^OpenCode is used up until .*\d/)).toBeVisible();

    await expect(
      transcript.getByRole("button", { name: "Choose another model", exact: true }),
    ).toBeVisible();

    await desktop.screenshot(test.info().outputPath("conversation-limit.png"));

    await open("/settings/models");

    const accounts = window.getByRole("region", { name: "OpenCode", exact: true });
    const weekly = accounts.getByRole("meter", { name: "Weekly quota", exact: true });
    const fiveHours = accounts.getByRole("group", { name: "5-hour quota", exact: true });

    await expect(weekly).toHaveAttribute("aria-valuenow", "100");
    await expect(fiveHours).toContainText("Within limit");
    await expect(fiveHours).not.toContainText("%");
    await expect(accounts.getByText(/^Resets /)).toHaveCount(2);

    await desktop.screenshot(test.info().outputPath("settings-models.png"));
  }).finally(() => plan.close());
});
