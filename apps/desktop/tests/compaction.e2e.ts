import { expect, test } from "@playwright/test";

import { fixtureModel, withModelDesktop } from "./model-fixture";

test("A conversation shows that its agent compacts it, also after a reload, then how full it is, and Settings keeps the chosen window", async () => {
  test.setTimeout(180_000);
  await withModelDesktop(
    async (desktop, fixture) => {
      fixture.server.script("fixture:near", () => ({
        text: "Nearly full.",
        usage: { input: 170_000, output: 100 },
      }));

      fixture.server.script("fixture:small", () => ({
        chunks: [
          { compaction: "in_progress" },
          { hold: "compaction" },
          { compaction: "completed" },
          { hold: "answer" },
          "Small again.",
        ],
        usage: { input: 30_000, output: 100 },
      }));

      const { window } = await fixture.launch();

      await window.emulateMedia({ reducedMotion: "reduce" });
      await window.getByRole("link", { name: "New mission", exact: true }).click();
      await window.getByLabel("Prompt", { exact: true }).fill("fixture:near");
      await window.getByRole("button", { name: "Start mission", exact: true }).click();

      const composer = window.getByRole("form", { name: "Send message", exact: true });
      const meter = composer.getByRole("meter");
      const stop = composer.getByRole("button", { name: "Stop agent", exact: true });
      const indicator = window.getByText("Compacting the conversation…", { exact: true });
      const message = window.getByLabel("Message", { exact: true });
      const replies = window.getByRole("article", { name: "Agent message", exact: true });

      await expect(meter).toHaveAccessibleName("Context used: 170k of 1M tokens, 17%", {
        timeout: 20_000,
      });

      await expect(stop).toHaveCount(0);

      await message.fill("fixture:small");
      await message.press("Enter");
      await fixture.server.waiting("compaction");

      await expect(indicator).toBeVisible();

      await desktop.screenshot(test.info().outputPath("compaction-indicator.png"));
      await window.reload();

      await expect(indicator).toBeVisible();

      fixture.server.release("compaction");
      await fixture.server.waiting("answer");

      await expect(indicator).toHaveCount(0);

      fixture.server.release("answer");

      await expect(replies.last()).toContainText("Small again.");
      await expect(meter).toHaveAccessibleName("Context used: 30k of 1M tokens, 3%");

      await window.evaluate(() => {
        location.hash = "#/settings/behavior";
      });

      const windows = window.getByRole("group", { name: "Compaction window", exact: true });
      const option = (name: string) => windows.getByRole("button", { name, exact: true });
      const background = window.getByRole("switch", { name: "Background compaction", exact: true });

      await expect(option("400k")).toHaveAttribute("aria-pressed", "true");
      await expect(background).not.toBeChecked();

      await option("200k").click();

      await expect(option("200k")).toHaveAttribute("aria-pressed", "true");

      await background.click();

      await expect(background).toBeChecked();

      await window.reload();

      await expect(option("200k")).toHaveAttribute("aria-pressed", "true");
      await expect(background).toBeChecked();

      await windows.scrollIntoViewIfNeeded();
      await desktop.screenshot(test.info().outputPath("compaction-settings.png"));
    },
    { models: [{ ...fixtureModel, contextWindow: 1_000_000 }] },
  );
});
