import { expect, test } from "@playwright/test";

import { withPiDesktop } from "./pi-fixture";
import { failAfterPartial } from "./pi-model-server";

test("a lost model connection shows a toast above the composer that can't be closed, resumes the work with Continue, and leaves once the model answers", async () => {
  test.setTimeout(180_000);
  await withPiDesktop(async (desktop, pi) => {
    let connected = false;

    pi.server.script(
      ({ kind }) => kind === "conversation",
      () =>
        connected
          ? { chunks: [{ hold: "answer" }, "Picked the work up again."] }
          : failAfterPartial([], "Connection error.").turn,
    );

    const { window } = await pi.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    await window.evaluate(() =>
      globalThis.window.chef.request({ type: "create-project", name: "Connection", sources: [] }),
    );

    await window.getByRole("link", { name: "New mission", exact: true }).click();

    await expect(window.getByRole("button", { name: /^Model: Fixture Lab/ })).toBeVisible();

    await window.getByLabel("Prompt", { exact: true }).fill("Tidy the pantry.");
    await window.getByRole("button", { name: "Start mission", exact: true }).click();

    const toast = window.locator('[data-slot="composer-toast"]');
    const resume = toast.getByRole("button", { name: "Continue", exact: true });
    const message = window.getByLabel("Message", { exact: true });

    await expect(toast).toContainText("The connection to the model provider was lost", {
      timeout: 60_000,
    });

    await expect(toast).toContainText("Connection error.");
    await expect(toast.getByRole("button")).toHaveCount(1);

    await message.fill("Keep this draft.");
    await window.reload();

    await expect(resume).toBeEnabled();

    await desktop.screenshot(test.info().outputPath("connection-lost.png"));

    connected = true;
    await resume.click();
    await pi.server.waiting("answer");

    await expect(toast).toContainText("Reconnecting to the model provider…");
    await expect(toast.getByRole("button")).toHaveCount(0);
    await expect(message).toBeFocused();

    await desktop.screenshot(test.info().outputPath("reconnecting.png"));

    pi.server.release("answer");

    await expect(window.getByText("Picked the work up again.")).toBeVisible();
    await expect(toast).toHaveCount(0);
    await expect(
      window.getByRole("article", { name: "You message", exact: true }).last(),
    ).toContainText("Continue");
  });
});
