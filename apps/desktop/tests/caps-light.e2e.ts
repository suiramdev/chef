import { chmod, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { openFooterLink, setApprovalMode } from "./desktop-fixture";
import { chooseModel, withModelDesktop } from "./model-fixture";

test.skip(process.platform === "win32", "The stand-in for the light's helper is a script.");

async function standInHelper(directory: string, supported: boolean) {
  const helper = path.join(directory, "caps-light");
  const log = path.join(directory, "caps-light.log");

  await writeFile(log, "");
  await writeFile(
    helper,
    `#!/usr/bin/env node
const { appendFileSync } = require("node:fs");
const mode = process.argv[2];
if (mode === "check") process.exit(${supported ? 0 : 1});
const write = (line) => appendFileSync(${JSON.stringify(log)}, line + "\\n");
write(mode);
process.stdin.resume().on("end", () => { write("system"); process.exit(0); });
`,
  );

  await chmod(helper, 0o755);

  return {
    environment: { CHEF_CAPS_LIGHT_EXECUTABLE: helper },
    light: async () => (await readFile(log, "utf8")).split("\n").filter(Boolean),
  };
}

test("the Caps Lock light blinks while an agent waits, until the user looks at it", async () => {
  test.setTimeout(120_000);

  await withModelDesktop(async (desktop, fixture) => {
    const { environment, light } = await standInHelper(desktop.directory, true);
    const { window } = await fixture.launch(environment);
    const prompt = "fixture:needs-approval";

    fixture.server.script(prompt, (_sent, step) =>
      step === 0
        ? { chunks: [{ tool: { name: "bash", arguments: { command: "printf hi" } } }] }
        : { text: "All done." },
    );

    await openFooterLink(window, "Settings");
    await window.getByRole("link", { name: "Notifications", exact: true }).click();
    const toggle = window.getByRole("switch", { name: "Blink the Caps Lock light" });

    await expect(toggle).toHaveAttribute("aria-checked", "false");

    await window.getByRole("button", { name: "Test the Caps Lock light" }).click();

    await expect.poll(light).toEqual(["test"]);

    await window.evaluate(() =>
      globalThis.window.chef.request({ type: "create-project", name: "Kitchen", sources: [] }),
    );

    await window.evaluate(() => {
      location.hash = "#/";
    });

    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const form = window.getByRole("form", { name: "New mission", exact: true });

    await chooseModel(window, form);
    await setApprovalMode(window, "ask");
    await form.getByLabel("Prompt", { exact: true }).fill(prompt);
    await form.getByRole("button", { name: "Start mission", exact: true }).click();

    const approval = window.getByRole("region", { name: "Agent approval", exact: true });

    await expect(approval).toBeVisible({ timeout: 30_000 });

    const mission = window.url();

    await openFooterLink(window, "Settings");
    await window.getByRole("link", { name: "Notifications", exact: true }).click();

    expect(await light()).toEqual(["test"]);

    await toggle.click();

    await expect.poll(async () => (await light()).at(-1)).toBe("blink");

    await window.evaluate((url) => {
      location.hash = new URL(url).hash;
    }, mission);

    await expect(approval).toBeVisible();
    await expect.poll(async () => (await light()).at(-1)).toBe("system");

    await window.evaluate(() => {
      location.hash = "#/settings/notifications";
    });

    await expect.poll(async () => (await light()).at(-1)).toBe("blink");

    await desktop.close();

    await expect.poll(async () => (await light()).at(-1)).toBe("system");

    await desktop.stopDaemon();
  });
});

test("the Caps Lock light has no setting on a computer that can't blink it", async () => {
  await withModelDesktop(async (desktop, fixture) => {
    const { environment } = await standInHelper(desktop.directory, false);
    const { window } = await fixture.launch(environment);

    await openFooterLink(window, "Settings");
    await window.getByRole("link", { name: "Notifications", exact: true }).click();

    await expect(window.getByRole("switch", { name: "Desktop notifications" })).toBeVisible();
    await expect(window.getByRole("switch", { name: "Blink the Caps Lock light" })).toHaveCount(0);

    await desktop.close();
    await desktop.stopDaemon();
  });
});
