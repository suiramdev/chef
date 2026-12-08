import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { choosePi, withPiDesktop } from "./pi-fixture";

// SAFETY: this showcase drives the real packaged app against a live classifier model (TypeSafe's Jev), so it needs a real key and network. It is skipped unless JEV_API_KEY is set, keeping the default suite deterministic and offline. Run it with the key exported, after `bun run --cwd apps/desktop package`, as `playwright test auto-effort.e2e.ts`.
const JEV_API_KEY = process.env.JEV_API_KEY;

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

test("Auto effort: the classifier model picks a level per message in a real thread", async () => {
  test.skip(!JEV_API_KEY, "Set JEV_API_KEY to run the live Auto-effort showcase.");
  test.setTimeout(240_000);

  await withPiDesktop(async (desktop, pi) => {
    // SAFETY: the conversation runs on the fixture chat model so no real chat key is needed; only Auto resolution reaches Jev.
    const { window } = await pi.launch({ TYPESAFE_API_KEY: JEV_API_KEY });

    await window.emulateMedia({ reducedMotion: "reduce" });

    const created = await request(window, {
      type: "create-project",
      name: "Auto effort",
      sources: [],
    });

    if (created.type !== "project-created") throw new Error("Expected a real Project");

    await window.getByRole("link", { name: "New mission", exact: true }).click();

    const form = window.getByRole("form", { name: "New mission", exact: true });

    await choosePi(window, form);

    const model = form.getByRole("button", { name: /^Model: / });

    await model.click();

    const picker = window.getByRole("dialog", { name: "Choose model", exact: true });
    const auto = window
      .getByRole("dialog", { name: "Model details", exact: true })
      .getByRole("switch", { name: "Auto", exact: true });

    await expect(auto).toBeVisible();

    const shotDir = process.env.AUTO_EFFORT_SHOT_DIR;
    const shot = (name: string) =>
      desktop.screenshot(shotDir ? `${shotDir}/${name}` : test.info().outputPath(name));

    await shot("01-effort-menu-auto.png");
    await auto.click();
    await window.keyboard.press("Escape");

    await expect(picker).toHaveCount(0);
    await expect(model).toHaveAccessibleDescription("Auto");

    const refactor =
      "Refactor the authentication layer to support OAuth device flow across the daemon, protocol and desktop, keeping backward compatibility and migrations.";

    await form.getByLabel("Prompt", { exact: true }).fill(refactor);
    await shot("02-composer-auto.png");
    await form.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\//);
    await expect(window.getByText(/Fixture (streamed|resumed) reply\./)).toBeVisible({
      timeout: 120_000,
    });

    await shot("03-thread-first-reply.png");

    const chat = window.getByRole("form", { name: "Send message", exact: true });

    await chat.getByLabel("Message", { exact: true }).fill("Fix the typo in the README title.");
    await chat.getByRole("button", { name: "Send message", exact: true }).click();

    await expect(window.getByText(/Fixture (streamed|resumed) reply\./)).toHaveCount(2, {
      timeout: 120_000,
    });

    await shot("04-thread-second-reply.png");

    await expect
      .poll(() => pi.server.conversationRequests().length, { timeout: 30_000 })
      .toBeGreaterThanOrEqual(2);

    const [first, second] = pi.server.conversationRequests();
    const levels = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

    // SAFETY: a null reasoning_effort means the applied level needed no reasoning (off), so it ranks below every named level.
    const rank = (effort: string | null | undefined) =>
      effort == null ? -1 : levels.indexOf(effort);

    console.log(
      "Auto resolved — refactor:",
      first?.reasoningEffort,
      "| typo fix:",
      second?.reasoningEffort,
    );

    expect(levels).toContain(first?.reasoningEffort);
    expect(rank(first?.reasoningEffort)).toBeGreaterThan(rank(second?.reasoningEffort));
  });
});
