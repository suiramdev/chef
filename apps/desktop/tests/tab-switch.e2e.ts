import type { Command, Reply } from "@chef/protocol";
import { expect, test, type Page } from "@playwright/test";

import { withModelDesktop } from "./model-fixture";
import type { ModelChunk } from "./model-server";

function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

async function startMission(window: Page, prompt: string) {
  const project = await request(window, { type: "snapshot" });

  if (project.type !== "snapshot") throw new Error("Expected a snapshot");
  const projectId = project.snapshot.projects[0]?.id;
  const account = project.snapshot.agentAccounts.find((item) => item.harnessId === "chef");

  if (!projectId || !account) throw new Error("Expected a Project and the seeded Chef account");
  const started = await request(window, {
    type: "start-mission",
    projectId,
    agentAccountId: account.id,
    mode: "checkout",
    prompt,
    context: { mentions: [], attachmentIds: [] },
    model: null,
    effort: null,
    approvalMode: "auto",
  });

  if (started.type !== "mission-started") throw new Error("Expected a Mission");

  return started.missionId;
}

const show = (window: Page, href: string) =>
  window.evaluate((value) => {
    location.hash = value;
  }, href);

// SAFETY: markdown-heavy paragraphs streamed for minutes keep the visible transcript re-rendering, the load that used to starve the router's transition.
const longStream: ModelChunk[] = Array.from({ length: 4000 }, (_, index) => [
  index % 20 === 0
    ? `\n\n### Section ${index / 20}\n\n- **Item** \`${index}\` with [a link](https://example.invalid/${index})\n`
    : `streamed word ${index} `,
  { delayMs: 30 },
]).flat();

test("leaving a Mission while its agent streams shows the next tab right away", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(async (_desktop, fixture) => {
    fixture.server.script("fixture:stream", () => ({
      chunks: [...longStream, { hold: "stream-end" }],
    }));

    const { window } = await fixture.launch();
    await request(window, { type: "create-project", name: "Switch", sources: [] });

    const quiet = await startMission(window, "Quiet mission");
    const streaming = await startMission(window, "fixture:stream Write a lot");
    const tabs = window.getByRole("tablist", { name: "Open pages", exact: true });
    const quietPrompt = window.getByText("Quiet mission", { exact: true });
    const streamed = window.getByText(/streamed word \d+/).first();

    const before = await tabs.getByRole("tab").count();
    const quietTab = tabs.getByRole("tab").nth(before);
    const streamingTab = tabs.getByRole("tab").nth(before + 1);

    await show(window, `/missions/${quiet}`);

    await expect(quietPrompt).toBeVisible();

    await show(window, `/missions/${streaming}`);

    await expect(streamed).toBeVisible({ timeout: 20_000 });
    await expect(quietPrompt).toBeHidden();
    await expect(tabs.getByRole("tab")).toHaveCount(before + 2);

    for (let round = 0; round < 3; round++) {
      await quietTab.click();

      await expect(quietTab).toHaveAttribute("aria-selected", "true", {
        timeout: 5_000,
      });

      await expect(quietPrompt).toBeVisible({ timeout: 5_000 });
      await expect(streamed).toBeHidden({ timeout: 5_000 });
      await expect(window).toHaveURL(new RegExp(`#/missions/${quiet}`));

      await streamingTab.click();

      await expect(streamingTab).toHaveAttribute("aria-selected", "true", {
        timeout: 5_000,
      });

      await expect(streamed).toBeVisible({ timeout: 5_000 });
    }

    await expect(
      window.getByRole("button", { name: "Stop agent", exact: true }),
      "the agent was still streaming the whole time",
    ).toBeVisible();

    await expect(tabs.getByRole("tab")).toHaveCount(before + 2);
  });
});

test("reopening Chef on the last Mission and opening Settings each open exactly one tab", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(async (desktop, fixture) => {
    let { window } = await fixture.launch();
    await request(window, { type: "create-project", name: "Reopen tabs", sources: [] });

    const missionId = await startMission(window, "Remember me");

    await show(window, `/missions/${missionId}`);

    await expect(window.getByText("Remember me", { exact: true })).toBeVisible();
    await expect
      .poll(async () => {
        const reply = await request(window, { type: "snapshot" });

        return reply.type === "snapshot" ? reply.snapshot.lastMissionId : null;
      })
      .toBe(missionId);

    await desktop.close();
    ({ window } = await fixture.launch());

    const tabs = window.getByRole("tablist", { name: "Open pages", exact: true });

    await expect(window).toHaveURL(new RegExp(`#/missions/${missionId}`));
    await expect(window.getByText("Remember me", { exact: true })).toBeVisible();
    await expect(tabs.getByRole("tab")).toHaveCount(1);
    await expect(tabs.getByRole("tab").first()).toHaveAttribute("aria-selected", "true");

    await show(window, "/settings");

    await expect(window).toHaveURL(/#\/settings\/general$/);
    await expect(tabs.getByRole("tab")).toHaveCount(2);
    await expect(tabs.getByRole("tab", { name: "Settings", exact: true })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
});
