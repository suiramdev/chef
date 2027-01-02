import type { Command, Reply } from "@chef/protocol";
import { expect, test, type Page } from "@playwright/test";

import { type ModelFixture, fixtureModel, withModelDesktop } from "./model-fixture";
import type { ModelDefinition } from "./model-server";

const windowed: ModelDefinition = { ...fixtureModel, contextWindow: 200_000 };

function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

async function openMission(fixture: ModelFixture, prompt: string) {
  const { window } = await fixture.launch();
  await window.emulateMedia({ reducedMotion: "reduce" });
  const project = await request(window, { type: "create-project", name: "Context", sources: [] });

  if (project.type !== "project-created") throw new Error("Expected a real empty Project");
  const account = project.snapshot.agentAccounts.find((item) => item.harnessId === "chef");

  if (!account) throw new Error("Expected the seeded Chef account");
  const started = await request(window, {
    type: "start-mission",
    projectId: project.projectId,
    agentAccountId: account.id,
    mode: "checkout",
    prompt,
    context: { mentions: [], attachmentIds: [] },
    model: null,
    effort: null,
    approvalMode: "auto",
  });

  if (started.type !== "mission-started") throw new Error("Expected a thread");

  await window.evaluate((id) => {
    location.hash = `/missions/${id}`;
  }, started.missionId);

  return window;
}

test("the message box shows how full the context is after each request, mid-turn and after a reload", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(
    async (_desktop, fixture) => {
      const prompt = "fixture:fill-context";

      fixture.server.script(prompt, (_sent, step) =>
        step === 0
          ? {
              toolCall: {
                name: "update_tasks",
                arguments: { tasks: [{ title: "Read the code", status: "in_progress" }] },
              },
              usage: { input: 6_000, output: 500, cacheRead: 70_000 },
            }
          : {
              chunks: ["Reading. ", { hold: "context" }, "Done."],
              usage: { input: 20_000, output: 500, cacheRead: 76_000 },
            },
      );

      const window = await openMission(fixture, prompt);
      const composer = window.getByRole("form", { name: "Send message", exact: true });
      const usage = composer.getByRole("meter");

      await fixture.server.waiting("context");

      await expect(usage).toHaveAccessibleName("Context used: 76k of 200k tokens, 38%");
      await expect(usage).toHaveText("38%");
      await expect(composer.getByRole("button", { name: "Stop agent", exact: true })).toBeVisible();

      await usage.focus();

      await expect(
        window.getByText("Context used: 76k of 200k tokens, 38%", { exact: true }),
      ).toBeVisible();

      await window.screenshot({ path: test.info().outputPath("context-usage.png") });

      fixture.server.release("context");

      await expect(usage).toHaveAccessibleName("Context used: 96k of 200k tokens, 48%");

      await window.reload();

      await expect(usage).toHaveAccessibleName("Context used: 96k of 200k tokens, 48%");
    },
    { models: [windowed] },
  );
});

test("a model that declares no context window shows no usage", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(async (_desktop, fixture) => {
    const window = await openMission(fixture, "Say hello");
    const composer = window.getByRole("form", { name: "Send message", exact: true });

    await expect(
      window.getByRole("article", { name: "Agent message", exact: true }).last(),
    ).toContainText("Fixture streamed reply.", { timeout: 20_000 });

    await expect(composer.getByRole("button", { name: "Send message", exact: true })).toBeVisible();
    await expect(composer.getByRole("meter")).toHaveCount(0);
  });
});
