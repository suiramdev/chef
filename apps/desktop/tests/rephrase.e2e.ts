import { execFileSync } from "node:child_process";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { openFooterLink } from "./desktop-fixture";
import { createTeam, fixtureGenerations, withModelDesktop } from "./model-fixture";
import { firstUserText, images, lastUserText } from "./model-server";

const pixel = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

test("Rephrase rewrites the prompt with its image and mentions, can be stopped and undone, and follows Settings", async () => {
  await withModelDesktop(async (desktop, fixture) => {
    const repository = path.join(desktop.directory, "frontend");
    execFileSync("git", ["init", "--initial-branch=main", repository]);

    fixture.server.generate("rephrase", (sent) => ({
      ...fixtureGenerations.rephrase(sent),
      chunks: [{ hold: "rephrase" }],
    }));

    const { window } = await fixture.launch();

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

    await expect(form.getByRole("button", { name: /^Model: OpenCode/ })).toBeVisible();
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

    await fixture.server.waiting("rephrase");
    await stop.press("Escape");

    await expect(prompt).not.toHaveAttribute("aria-busy");
    await expect(prompt).toHaveText(original!);
    await expect
      .poll(() => fixture.server.requests.filter((sent) => sent.kind === "rephrase")[0]?.aborted)
      .toBe(true);

    fixture.server.release("rephrase");
    await form.getByRole("button", { name: "Rephrase prompt", exact: true }).click();

    await expect(prompt).toHaveText(
      /^Rephrased with 1 image\(s\):\s+clean up the readme in @frontend\b.* please ?screen\.png\b/,
    );

    await expect(mention).toBeVisible();
    await expect(prompt).toBeFocused();

    const sent = fixture.server.requests.findLast((request) => request.kind === "rephrase");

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

    await openFooterLink(window, "Settings");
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

test("With Rephrase when you send on, Send rewrites the message first, and stopping keeps your words", async () => {
  await withModelDesktop(async (desktop, fixture) => {
    fixture.server.generate("rephrase", (sent) => ({
      ...fixtureGenerations.rephrase(sent),
      chunks: [{ hold: "rephrase" }],
    }));

    const { window } = await fixture.launch();

    await window.evaluate(() => {
      location.hash = "/settings/rephrase";
    });

    const automatic = window.getByRole("switch", { name: "Rephrase when you send", exact: true });

    await expect(automatic).not.toBeChecked();

    await automatic.click();

    await expect(automatic).toBeChecked();

    await desktop.screenshot(test.info().outputPath("rephrase-automatic.png"));

    await createTeam(window);
    const reply = await window.evaluate(() => globalThis.window.chef.request({ type: "snapshot" }));

    if (reply.type !== "snapshot") throw new Error("Expected a snapshot");
    const dev = reply.snapshot.bots.find((bot) => bot.name === "Dev");

    if (!dev) throw new Error("Expected the created agents");

    await window.evaluate((id) => {
      location.hash = `/agents/${id}`;
    }, dev.id);

    const form = window.getByRole("form", { name: "Message Dev", exact: true });
    const message = form.getByLabel("Message", { exact: true });
    const sent = (text: string) =>
      fixture.server.requests.filter(
        (request) => request.kind !== "rephrase" && lastUserText(request).includes(text),
      );

    await message.fill("tidy the notes");
    await message.press("Enter");

    const stop = form.getByRole("button", { name: "Stop rephrasing", exact: true });

    await fixture.server.waiting("rephrase");
    await stop.press("Escape");

    await expect(message).toHaveText("tidy the notes");
    await expect(message).toBeFocused();

    fixture.server.release("rephrase");
    await message.fill("tidy the shelves");
    await message.press("Enter");

    await expect(
      window
        .getByRole("article")
        .getByText("Rephrased with 0 image(s): clean up the shelves", { exact: true }),
    ).toBeVisible();

    await expect(message).toHaveText("");

    expect(sent("tidy the notes")).toHaveLength(0);
    expect(sent("tidy the shelves")).toHaveLength(0);

    await message.fill("tidy the jars");
    fixture.server.generate("rephrase", () => ({ chunks: [{ hold: "again" }], text: "" }));
    await message.press("Enter");
    await fixture.server.waiting("again");
    await stop.press("Escape");

    await expect(message).toBeFocused();

    await message.press("Enter");

    await expect(
      window.getByRole("article").getByText("tidy the jars", { exact: true }),
    ).toBeVisible();

    await expect.poll(() => sent("tidy the jars").length).toBeGreaterThan(0);

    const goTo = (path: string) =>
      window.evaluate((path) => {
        location.hash = path;
      }, path);

    fixture.server.generate("rephrase", (request) => ({
      ...fixtureGenerations.rephrase(request),
      chunks: [{ hold: "away" }],
    }));

    await message.fill("tidy the pans");
    await message.press("Enter");
    await fixture.server.waiting("away");
    await goTo("/settings/general");

    await expect(form).toBeHidden();

    await goTo(`/agents/${dev.id}`);

    await expect(message).toHaveText("");

    await goTo("/settings/general");
    fixture.server.release("away");

    await expect.poll(() => sent("clean up the pans").length).toBeGreaterThan(0);

    fixture.server.generate("rephrase", () => ({ chunks: [{ hold: "failing" }], text: "No." }));
    await goTo(`/agents/${dev.id}`);

    await expect(
      window
        .getByRole("article")
        .getByText("Rephrased with 0 image(s): clean up the pans", { exact: true }),
    ).toBeVisible();

    await message.fill("tidy the knives");
    await message.press("Enter");
    await fixture.server.waiting("failing");
    await goTo("/settings/general");

    await expect(form).toBeHidden();

    fixture.server.release("failing");

    await expect.poll(() => sent("tidy the knives").length).toBeGreaterThan(0);
  });
});

test("A mission still starts when you leave while its prompt is rephrased", async () => {
  await withModelDesktop(async (_desktop, fixture) => {
    fixture.server.generate("rephrase", (sent) => ({
      ...fixtureGenerations.rephrase(sent),
      chunks: [{ hold: "rephrase" }],
    }));

    const { window } = await fixture.launch();

    await window.evaluate(() => {
      location.hash = "/settings/rephrase";
    });

    const automatic = window.getByRole("switch", { name: "Rephrase when you send", exact: true });

    await automatic.click();

    await expect(automatic).toBeChecked();

    await window.getByRole("link", { name: "Chef home", exact: true }).click();

    const form = window.getByRole("form", { name: "New mission", exact: true });
    const prompt = form.getByLabel("Prompt", { exact: true });

    await expect(form.getByRole("button", { name: /^Model: OpenCode/ })).toBeVisible();

    await prompt.fill("tidy the cellar");
    await prompt.press("Enter");
    await fixture.server.waiting("rephrase");
    await window.evaluate(() => {
      location.hash = "/settings/general";
    });

    await expect(form).toBeHidden();

    fixture.server.release("rephrase");

    await expect(window.getByText("Mission started", { exact: true })).toBeVisible();
    await expect(window).toHaveURL(/settings\/general/);

    await window.getByRole("button", { name: "Open", exact: true }).click();

    await expect(
      window.getByRole("article").getByText("Rephrased with 0 image(s): clean up the cellar"),
    ).toBeVisible();
  });
});

test("The Rephrase model is chosen with the composer's model picker", async () => {
  await withModelDesktop(async (desktop, fixture) => {
    const { window } = await fixture.launch();

    await window.evaluate(() => {
      location.hash = "/settings/rephrase";
    });

    const model = window.getByRole("button", { name: /^Model Model: / });

    await expect(model).toHaveAccessibleName("Model Model: OpenCode, Default (Fixture Opus)");

    await model.click();
    await window
      .getByRole("dialog", { name: "Choose model", exact: true })
      .getByRole("option", { name: "Fixture Opus", exact: true })
      .click();

    await expect(model).toHaveAccessibleName("Model Model: OpenCode, Fixture Opus");

    await desktop.screenshot(test.info().outputPath("rephrase-model.png"));
  });
});
