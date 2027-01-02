import type { Command } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { missionTitle } from "./mission-sidebar";
import { createTeam, withModelDesktop } from "./model-fixture";
import { lastUserText } from "./model-server";

const request = (window: Page, command: Command) =>
  window.evaluate((value) => globalThis.window.chef.request(value), command);

const context = { mentions: [], attachmentIds: [] };

const filler = Array.from({ length: 40 }, (_, line) => `Shelf ${line + 1} holds dry goods.`);

async function idle(window: Page) {
  await expect
    .poll(
      async () => {
        const reply = await request(window, { type: "snapshot" });

        return reply.type === "snapshot"
          ? reply.snapshot.activity.length + reply.snapshot.chatActivity.length
          : undefined;
      },
      { timeout: 30_000 },
    )
    .toBe(0);
}

test("the command palette finds a message by its words and opens its conversation there", async () => {
  test.setTimeout(240_000);
  await withModelDesktop(async (desktop, fixture) => {
    fixture.server.script(
      (sent) => sent.kind === "conversation",
      (sent) =>
        lastUserText(sent).includes("fixture:list")
          ? {
              chunks: ["Keep the **carda", { delayMs: 120 }, "mom** dry.\n\n", filler.join("\n\n")],
            }
          : { text: filler.join("\n\n") },
    );

    const { window, account } = await fixture.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    await createTeam(window);

    const start = async (name: string, prompt: string) => {
      const started = await request(window, {
        type: "start-mission",
        projectId: null,
        agentAccountId: account.id,
        mode: "checkout",
        prompt,
        context,
        model: null,
        effort: null,
        approvalMode: "auto",
      });

      if (started.type !== "mission-started")
        throw new Error(`Expected a Mission: ${JSON.stringify(started)}`);

      await idle(window);
      await request(window, { type: "rename-mission", missionId: started.missionId, name });

      return started.missionId;
    };

    const spices = await start("Spices", "Where does the Résumé of spices go? fixture:list");

    for (const prompt of ["And then? fixture:again", "And after? fixture:again"]) {
      await request(window, {
        type: "send-message",
        missionId: spices,
        prompt,
        model: null,
        effort: null,
        approvalMode: "auto",
        context,
      });

      await idle(window);
    }

    const crates = await start("Crates", "Count the walnut crates");

    await request(window, { type: "set-mission-archived", missionId: crates, archived: true });

    const snapshot = await request(window, { type: "snapshot" });
    const lead =
      snapshot.type === "snapshot"
        ? snapshot.snapshot.bots.find((bot) => bot.name === "Lead")?.id
        : undefined;

    if (!lead) throw new Error("Expected the agent Lead");

    for (const prompt of ["Order the vanilla", ...filler.slice(0, 24)]) {
      await request(window, { type: "send-agent-message", botId: lead, prompt, context });
      await idle(window);
    }

    const palette = window.getByRole("dialog", { name: "Command palette", exact: true });
    const field = palette.getByRole("combobox", { name: "Search commands", exact: true });
    const messages = palette
      .getByRole("group", { name: "Messages", exact: true })
      .getByRole("option");

    const transcript = window
      .getByRole("region", { name: "Conversation transcript" })
      .filter({ visible: true });

    const shown = transcript.locator('article[aria-current="true"]');

    const search = async (query: string) => {
      await expect(palette).toHaveCount(0);

      await window.keyboard.press("ControlOrMeta+k");

      await expect(field).toBeFocused();

      await window.keyboard.type(query);
    };

    await search("cardamom");

    await expect(messages).toHaveText([/Keep the \*\*cardamom\*\* dry\..*Spices/]);
    await expect(messages.locator("mark")).toHaveText("cardamom");

    await desktop.screenshot(test.info().outputPath("message-search.png"));
    await window.keyboard.press("Enter");

    await expect(palette).toHaveCount(0);
    await expect(missionTitle(window)).toHaveText("Spices");
    await expect(shown).toContainText("cardamom");
    await expect(shown.getByText("cardamom")).toBeInViewport();

    await desktop.screenshot(test.info().outputPath("message-opened.png"));

    await expect(shown).toHaveCount(0);

    await search("resume");

    await expect(messages).toHaveText([/Résumé.*You.*Spices/]);

    await window.keyboard.press("Enter");

    await expect(shown).toContainText("Résumé");
    await expect(shown).toBeInViewport();

    await search("walnut");

    await expect(messages).toHaveText([/walnut.*Crates.*Archived$/]);

    await window.keyboard.press("Enter");

    await expect(missionTitle(window)).toHaveText("Crates");
    await expect(shown).toContainText("walnut");
    await expect(window.getByRole("button", { name: "Unarchive", exact: true })).toBeVisible();

    await search("vanilla");

    await expect(messages).toHaveText([/Order the vanilla.*You.*Lead$/]);

    await window.keyboard.press("Enter");

    await expect.poll(() => new URL(window.url()).hash).toBe(`#/agents/${lead}`);
    await expect(shown).toContainText("vanilla", { timeout: 20_000 });
    await expect(shown).toBeInViewport();

    await search('"*-:');

    await expect(palette.getByText("No messages match")).toBeVisible();
  });
});
