import { expect, test } from "@playwright/test";

import { choosePi, withPiDesktop } from "./pi-fixture";
import { firstUserText, toolResults } from "./pi-model-server";

test("the Thread lists its running subagents above the composer, links each to its delegated task, and clears the list once they finish", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    const task = "Inspect the pantry fixture:child-gated";

    pi.server.script(
      (sent) => sent.kind === "child" && firstUserText(sent).includes("fixture:child-gated"),
      () => ({
        chunks: [
          "before-close",
          { hold: "closed" },
          " while-closed",
          { hold: "reopened" },
          " after-reopen gated-done",
        ],
      }),
    );

    pi.server.script("fixture:delegate", (sent, step) =>
      step === 0
        ? { toolCall: { name: "delegate", arguments: { task, tools: ["Read"] } } }
        : { text: `Delegations: ${toolResults(sent).join(" | ")}` },
    );

    const { window } = await pi.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    const created = await window.evaluate(() =>
      globalThis.window.chef.request({ type: "create-project", name: "Subagents", sources: [] }),
    );

    if (created.type !== "project-created") throw new Error("Expected a real Project");
    await window.getByRole("link", { name: "New thread", exact: true }).click();
    const harness = window.getByRole("button", { name: /^Model: / });

    await expect(harness).toHaveAccessibleName(/^Model: Fixture Lab/);

    await choosePi(window);

    await window.getByLabel("Prompt", { exact: true }).fill("Check the pantry fixture:delegate");

    await window.getByRole("button", { name: "Start conversation", exact: true }).click();

    const running = window.getByRole("region", { name: "Running subagents", exact: true });
    const delegated = window.getByRole("region", { name: "Delegated task", exact: true });

    await expect(running).toBeVisible({ timeout: 20_000 });
    await expect(running.getByRole("status")).toHaveText("1 subagent running");

    const row = running.getByRole("listitem");

    await expect(row).toHaveCount(1);
    await expect(row).toContainText(task);
    await expect(row).toContainText(/Running · No tool calls yet · \d+s/);
    await expect(delegated.getByText("before-close", { exact: true })).toBeVisible();

    await desktop.screenshot(test.info().outputPath("running-subagents.png"));

    const show = row.getByRole("button", { name: `Show delegated task: ${task}`, exact: true });

    await show.focus();
    await show.press("Enter");

    await expect(delegated).toBeFocused();
    await expect(delegated).toBeInViewport();

    await desktop.resize(720, 600);

    await expect(row).toBeInViewport();
    await expect(window.getByRole("button", { name: "Stop agent", exact: true })).toBeInViewport();

    await desktop.resize(1280, 900);

    pi.server.release("closed");
    pi.server.release("reopened");

    await expect(
      window.getByRole("status").filter({ hasText: /^Response complete$/ }),
    ).toBeVisible();

    await expect(running).toHaveCount(0);
    await expect(
      delegated.getByRole("button", { name: "Delegated task · Completed", exact: true }),
    ).toBeVisible();
  });
});
