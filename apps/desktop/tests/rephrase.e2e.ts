import { execFileSync } from "node:child_process";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { openMoreLink } from "./desktop-fixture";
import { fixtureGenerations, withPiDesktop } from "./pi-fixture";
import { firstUserText, images } from "./pi-model-server";

const pixel = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

test("Rephrase rewrites the prompt with its image and mentions, can be stopped and undone, and follows Settings", async () => {
  await withPiDesktop(async (desktop, pi) => {
    const repository = path.join(desktop.directory, "frontend");
    execFileSync("git", ["init", "--initial-branch=main", repository]);

    pi.server.generate("rephrase", (sent) => ({
      ...fixtureGenerations.rephrase(sent),
      chunks: [{ hold: "rephrase" }],
    }));

    const { window } = await pi.launch();

    const project = await window.evaluate(
      (repositoryPath) =>
        globalThis.window.chef.request({
          type: "create-project",
          name: "Rephrase Project",
          sources: [{ type: "local", path: repositoryPath }],
        }),
      repository,
    );

    if (project.type !== "project-created") throw new Error("Expected a real Project");
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const form = window.getByRole("form", { name: "New mission", exact: true });
    const prompt = form.getByLabel("Prompt", { exact: true });
    const rephrase = form.getByRole("button", { name: "Rephrase prompt", exact: true });
    const mention = prompt
      .locator('[data-slot="composer-mention"]')
      .filter({ hasText: "frontend" });

    await expect(form.getByRole("button", { name: /^Model: Fixture Lab/ })).toBeVisible();
    await expect(rephrase).toBeDisabled();

    await prompt.pressSequentially("tidy the readme in @front");
    await prompt.press("Enter");
    await prompt.pressSequentially("please");
    await form.locator('input[type="file"]').setInputFiles({
      name: "screen.png",
      mimeType: "image/png",
      buffer: pixel,
    });

    const screen = prompt
      .locator('[data-slot="composer-mention"]')
      .filter({ hasText: "screen.png" });

    await expect(screen).toBeVisible();
    await expect(screen).not.toContainText("Attaching");

    const original = await prompt.textContent();

    await rephrase.click();
    const stop = form.getByRole("button", { name: "Stop rephrasing", exact: true });

    await expect(prompt).toHaveAttribute("aria-busy", "true");
    await expect(prompt).toHaveAttribute("contenteditable", "false");
    await expect(stop).toBeFocused();

    await desktop.screenshot(test.info().outputPath("rephrase-glow.png"));

    await pi.server.waiting("rephrase");
    await stop.press("Escape");

    await expect(prompt).not.toHaveAttribute("aria-busy");
    await expect(prompt).toHaveText(original!);
    await expect
      .poll(() => pi.server.requests.filter((sent) => sent.kind === "rephrase")[0]?.aborted)
      .toBe(true);

    pi.server.release("rephrase");
    await form.getByRole("button", { name: "Rephrase prompt", exact: true }).click();

    await expect(prompt).toHaveText(
      /^Rephrased with 1 image\(s\):\s+clean up the readme in @frontend\b.* please ?screen\.png\b/,
    );

    await expect(mention).toBeVisible();
    await expect(prompt).toBeFocused();

    const sent = pi.server.requests.findLast((request) => request.kind === "rephrase");

    expect(sent && firstUserText(sent)).toContain("tidy the readme in ⟦1⟧ please");
    expect(sent && images(sent)).toHaveLength(1);

    await form.getByRole("button", { name: "Undo", exact: true }).click();

    await expect(prompt).toHaveText(original!);
    await expect(mention).toBeVisible();

    await prompt.press("End");
    await prompt.pressSequentially(" /reph");
    const action = window
      .getByRole("listbox", { name: "Skills, connectors and actions" })
      .getByRole("group", { name: "Actions" })
      .getByRole("option", { name: /rephrase/ });

    await expect(action).toBeVisible();

    await prompt.press("Enter");

    await expect(prompt).toHaveText(
      /^Rephrased with 1 image\(s\):\s+clean up the readme in @frontend\b.* please ?screen\.png\b/,
    );

    await openMoreLink(window, "Settings");
    await window.getByRole("link", { name: "Rephrase", exact: true }).click();
    const enabled = window.getByRole("switch", { name: "Rephrase prompts", exact: true });

    await expect(enabled).toBeChecked();

    await desktop.screenshot(test.info().outputPath("rephrase-settings.png"));
    await enabled.click();

    await expect(enabled).not.toBeChecked();

    await window.getByRole("link", { name: "Chef home", exact: true }).click();

    await expect(form.getByLabel("Prompt", { exact: true })).toBeVisible();
    await expect(form.getByRole("button", { name: "Rephrase prompt" })).toHaveCount(0);
  });
});

test("The Rephrase model is chosen with the composer's model picker", async () => {
  await withPiDesktop(async (desktop, pi) => {
    const { window } = await pi.launch();

    await window.evaluate(() => {
      location.hash = "/settings/rephrase";
    });

    const model = window.getByRole("button", { name: /^Model Model: / });

    await expect(model).toHaveAccessibleName("Model Model: Fixture Lab, Default (Fixture Opus)");

    await model.click();
    await window
      .getByRole("dialog", { name: "Choose model", exact: true })
      .getByRole("option", { name: "Fixture Opus", exact: true })
      .click();

    await expect(model).toHaveAccessibleName("Model Model: Fixture Lab, Fixture Opus");

    await desktop.screenshot(test.info().outputPath("rephrase-model.png"));
  });
});
