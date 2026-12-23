import { expect, test, type Locator } from "@playwright/test";

import { choosePi, createTeam, withPiDesktop } from "./pi-fixture";
import { submit } from "./pi-model-server";

const working = [
  { title: "Read the pantry", status: "done" },
  { title: "Fix the hinge", status: "in-progress" },
  { title: "Label the shelves", status: "pending" },
];

const finished = working.map((task) => ({ ...task, status: "done" }));

const left = (locator: Locator) =>
  locator.evaluate((node) => {
    const range = document.createRange();

    range.selectNodeContents(node);

    return range.getClientRects()[0]?.left ?? Number.NaN;
  });

async function expectLinedUp(tasks: Locator, bubble: Locator) {
  const text = bubble.locator('[data-slot="message-content"] p').first();

  await expect(text).toBeVisible();

  for (const icon of [tasks.locator("svg").first(), tasks.getByRole("listitem").first()])
    expect(Math.abs((await left(icon)) - (await left(text)))).toBeLessThanOrEqual(2);
}

test("an agent's update_tasks list shows as one checklist in the thread, replaced as the agent checks tasks off", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (_desktop, pi) => {
    const prompt = "fixture:task-list";

    pi.server.generate("title", () =>
      submit({ title: "Pantry steps", type: "fix", branch: "pantry-steps" }),
    );

    pi.server.script(prompt, (_sent, step) =>
      step === 0
        ? { toolCall: { name: "update_tasks", arguments: { tasks: working } } }
        : step === 1
          ? {
              chunks: [
                { hold: "checked" },
                { tool: { name: "update_tasks", arguments: { tasks: finished } } },
              ],
            }
          : { text: "The pantry is fixed." },
    );

    const { window } = await pi.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const form = window.getByRole("form", { name: "New mission", exact: true });

    await choosePi(window, form);
    await form.getByLabel("Prompt", { exact: true }).fill(prompt);
    await form.getByRole("button", { name: "Start mission", exact: true }).click();

    const transcript = window.getByRole("log", { name: "Messages", exact: true });
    const tasks = transcript.getByRole("region", { name: /^Tasks · / });

    await pi.server.waiting("checked");

    await expect(tasks).toHaveAccessibleName("Tasks · 1 of 3");
    await expect(tasks.getByRole("listitem")).toHaveText([
      "Done: Read the pantry",
      "In progress: Fix the hinge",
      "Pending: Label the shelves",
    ]);

    await expect(transcript.getByText("update_tasks")).toHaveCount(0);

    await window.screenshot({ path: test.info().outputPath("task-list.png") });

    pi.server.release("checked");

    await expect(
      window.getByRole("article", { name: "Pi message", exact: true }).last(),
    ).toContainText("The pantry is fixed.", { timeout: 20_000 });

    await expect(tasks).toHaveCount(1);
    await expect(tasks).toHaveAccessibleName("Tasks · 3 of 3");
    await expect(tasks.getByRole("listitem")).toHaveText(
      finished.map((task) => `Done: ${task.title}`),
    );
  });
});

test("the checklist lines up with the text of the bubbles, with and without an agent's avatar", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (_desktop, pi) => {
    for (const name of ["plain", "owned"])
      pi.server.script(`fixture:tasks-${name}`, (_sent, step) =>
        step === 0
          ? { toolCall: { name: "update_tasks", arguments: { tasks: finished } } }
          : { text: `The ${name} pantry is fixed.` },
      );

    const { window } = await pi.launch();

    await createTeam(window);

    await window.emulateMedia({ reducedMotion: "reduce" });
    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const form = window.getByRole("form", { name: "New mission", exact: true });

    await choosePi(window, form);
    await form.getByLabel("Prompt", { exact: true }).fill("fixture:tasks-plain");
    await form.getByRole("button", { name: "Start mission", exact: true }).click();

    const transcript = window.getByRole("log", { name: "Messages", exact: true });
    const tasks = transcript.getByRole("region", { name: /^Tasks · / });
    const plain = transcript.getByRole("article").filter({ hasText: "The plain pantry is fixed." });
    const owned = transcript.getByRole("article").filter({ hasText: "The owned pantry is fixed." });

    await expect(plain).toBeVisible({ timeout: 30_000 });

    await expectLinedUp(tasks, plain);
    await window.screenshot({ path: test.info().outputPath("tasks-plain.png") });

    const missionId = new URL(window.url()).hash.split("/").at(-1)?.split("?")[0];
    const listed = await window.evaluate(() =>
      globalThis.window.chef.request({ type: "list-bots" }),
    );

    if (!missionId || listed.type !== "bots") throw new Error("Expected the mission and agents");
    const dev = listed.bots.find((bot) => bot.name === "Dev");

    if (!dev) throw new Error("Expected the Dev agent");

    await window.evaluate((command) => globalThis.window.chef.request(command), {
      type: "hand-off-mission" as const,
      missionId,
      ownerBotId: dev.id,
    });

    await expect(transcript.getByText(/handed this mission to Dev/)).toBeVisible();

    await expectLinedUp(tasks, plain);

    const composer = window.getByRole("form", { name: "Send message", exact: true });

    await composer.getByLabel("Message", { exact: true }).fill("fixture:tasks-owned");
    await composer.getByLabel("Message", { exact: true }).press("Enter");

    await expect(owned).toBeVisible({ timeout: 30_000 });

    await window.screenshot({ path: test.info().outputPath("tasks-owned.png") });
    await expectLinedUp(tasks.last(), owned);
  });
});
