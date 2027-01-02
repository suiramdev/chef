import type { ThreadSettings } from "@chef/domain";
import { expect, test, type Page } from "@playwright/test";

import { type PiFixture, piFixtureModel, withPiDesktop } from "./pi-fixture";
import type { PiModelDefinition } from "./pi-model-server";

const million: PiModelDefinition = { ...piFixtureModel, contextWindow: 1_000_000 };

const longText = "Taste the soup. ".repeat(6_000);

const measured = {
  "fixture:small": 30_000,
  "fixture:near": 170_000,
  "fixture:over": 190_000,
};

function scriptTurns({ server }: PiFixture) {
  for (const [marker, input] of Object.entries(measured))
    server.script(marker, () => ({
      text: `Answered ${marker}. ${longText}`,
      usage: { input, output: 100 },
    }));
}

const compactions = ({ server }: PiFixture) =>
  server.requests.filter(({ kind }) => kind === "compaction").length;

async function open(pi: PiFixture, prompt: string, settings: ThreadSettings = {}) {
  const { window } = await pi.launch();

  await window.emulateMedia({ reducedMotion: "reduce" });
  await window.evaluate(
    (next) => globalThis.window.chef.request({ type: "set-thread-settings", settings: next }),
    settings,
  );

  const project = await window.evaluate(() =>
    globalThis.window.chef.request({ type: "create-project", name: "Compaction", sources: [] }),
  );

  if (project.type !== "project-created") throw new Error("Expected a real Project");
  await window.getByRole("link", { name: "New mission", exact: true }).click();

  await expect(window.getByRole("button", { name: /^Model: Fixture Lab/ })).toBeVisible();

  await window.getByLabel("Prompt", { exact: true }).fill(prompt);
  await window.getByRole("button", { name: "Start mission", exact: true }).click();

  const composer = window.getByRole("form", { name: "Send message", exact: true });

  return {
    window,
    meter: composer.getByRole("meter"),
    indicator: window.getByText("Compacting the conversation…", { exact: true }),
    stop: composer.getByRole("button", { name: "Stop agent", exact: true }),
    replies: window.getByRole("article", { name: "Agent message", exact: true }),
  };
}

async function send(window: Page, prompt: string) {
  const message = window.getByLabel("Message", { exact: true });

  await message.fill(prompt);
  await message.press("Enter");
}

async function inSettings(window: Page, change: () => Promise<void>) {
  const thread = await window.evaluate(() => location.hash);
  const visit = (hash: string) =>
    window.evaluate((next) => {
      location.hash = next;
    }, hash);

  await visit("#/settings/behavior");
  await change();
  await visit(thread);
}

test("A conversation compacts within the window chosen in Settings, from its next message on", async () => {
  test.setTimeout(180_000);
  await withPiDesktop(
    async (desktop, pi) => {
      scriptTurns(pi);

      pi.server.generate("compaction", () => ({
        chunks: [{ hold: "compaction" }, "The soup was tasted."],
      }));

      const { window, meter, stop, indicator, replies } = await open(pi, "fixture:near");
      const windows = window.getByRole("group", { name: "Compaction window", exact: true });
      const option = (name: string) => windows.getByRole("button", { name, exact: true });

      await expect(meter).toHaveAccessibleName("Context used: 170k of 400k tokens, 43%");
      await expect(stop).toHaveCount(0);

      await inSettings(window, async () => {
        await expect(option("400k")).toHaveAttribute("aria-pressed", "true");
        await expect(
          window.getByRole("switch", { name: "Background compaction", exact: true }),
        ).not.toBeChecked();

        await windows.scrollIntoViewIfNeeded();
        await desktop.screenshot(test.info().outputPath("compaction-settings.png"));
      });

      await send(window, "fixture:over");

      await expect(meter).toHaveAccessibleName("Context used: 190k of 400k tokens, 48%");
      await expect(stop).toHaveCount(0);

      await inSettings(window, async () => {
        await option("Model maximum").click();

        await expect(option("Model maximum")).toHaveAttribute("aria-pressed", "true");
      });

      await send(window, "fixture:over");

      await expect(meter).toHaveAccessibleName("Context used: 190k of 1M tokens, 19%");
      await expect(stop).toHaveCount(0);
      expect(compactions(pi)).toBe(0);

      await inSettings(window, async () => {
        await option("200k").click();

        await expect(option("200k")).toHaveAttribute("aria-pressed", "true");
      });

      await expect(indicator).toHaveCount(0);

      await send(window, "fixture:small");
      await pi.server.waiting("compaction");

      await expect(indicator).toBeVisible();

      pi.server.release("compaction");

      await expect(replies.last()).toContainText("Answered fixture:small.");
      await expect(indicator).toHaveCount(0);
      await expect(meter).toHaveAccessibleName("Context used: 30k of 200k tokens, 15%");
      expect(compactions(pi)).toBeGreaterThan(0);
    },
    { models: [million] },
  );
});

test("With background compaction on, a nearly full conversation compacts once its turn ends, and a prompt sent meanwhile runs after it", async () => {
  test.setTimeout(180_000);
  await withPiDesktop(
    async (desktop, pi) => {
      scriptTurns(pi);

      let compacted = 0;

      pi.server.generate("compaction", () => ({
        chunks: [{ hold: `compaction-${++compacted}` }, "The soup was tasted."],
      }));

      const { window, meter, stop, indicator, replies } = await open(pi, "fixture:near", {
        compactionWindow: "200k",
        backgroundCompaction: true,
      });

      await pi.server.waiting("compaction-1");

      await expect(meter).toHaveAccessibleName("Context used: 170k of 200k tokens, 85%");
      await expect(stop).toHaveCount(0);

      await expect(indicator).toBeVisible();

      await desktop.screenshot(test.info().outputPath("compaction-indicator.png"));
      await window.reload();

      await expect(indicator).toBeVisible();

      pi.server.release("compaction-1");

      await expect(meter).toHaveCount(0);
      await expect(indicator).toHaveCount(0);

      await send(window, "fixture:near");
      await pi.server.waiting("compaction-2");

      await expect(stop).toHaveCount(0);

      await send(window, "fixture:small");

      await expect(stop).toBeVisible();
      await expect(indicator).toBeVisible();

      await window.getByRole("button", { name: "Close toast", exact: true }).click();

      await expect(indicator).toHaveCount(0);
      await expect(window.getByLabel("Message", { exact: true })).toBeFocused();

      expect(
        pi.server
          .conversationRequests()
          .filter(({ messages }) => JSON.stringify(messages.at(-1)).includes("fixture:small")),
      ).toHaveLength(0);

      pi.server.release("compaction-2");
      pi.server.release("compaction-3");

      await expect(replies.last()).toContainText("Answered fixture:small.");
      await expect(indicator).toHaveCount(0);
      await expect(meter).toHaveAccessibleName("Context used: 30k of 200k tokens, 15%");
      await expect(stop).toHaveCount(0);
    },
    { models: [million] },
  );
});
