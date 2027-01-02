import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { missionSidebar, openMissionTool } from "./mission-sidebar";
import { chooseModel, withModelDesktop } from "./model-fixture";

const screenshots = process.env.CHEF_E2E_SCREENSHOT_DIR;
const long = `error: ${"no jam left on the shelf, ".repeat(8)}end`;

const script = `
console.log("\\x1b[31mFAIL\\x1b[0m shelf.test.ts   ");
console.log(${JSON.stringify(long)});
console.log("\`\`\`ts");
console.log("expect(\`\`jam\`\`).toBe(1);");
console.log("\`\`\`");
console.log("Tests: 1 failed");
`;

const expected = [
  "````",
  "FAIL shelf.test.ts",
  long,
  "```ts",
  "expect(``jam``).toBe(1);",
  "```",
  "Tests: 1 failed",
  "````",
].join("\n");

const row = (window: Page, text: RegExp) =>
  window.locator(".xterm-rows > div").filter({ hasText: text }).last();

async function selectOutput(window: Page) {
  const first = await row(window, /^FAIL shelf/).boundingBox();
  const last = await row(window, /^Tests: 1 failed/).boundingBox();

  if (!first || !last) throw new Error("Expected the command's output on screen");

  await window.mouse.move(first.x + 1, first.y + first.height / 2);
  await window.mouse.down();
  await window.mouse.move(last.x + last.width - 2, last.y + last.height / 2, { steps: 8 });
  await window.mouse.up();
}

test("text selected in the terminal goes to the mission's message as one code block, unsent", async () => {
  test.setTimeout(180_000);
  await withModelDesktop(async (desktop, fixture) => {
    const repository = path.join(desktop.directory, "repository");
    const git = (...args: string[]) => execFileSync("git", ["-C", repository, ...args]);
    await mkdir(repository, { recursive: true });
    git("init", "--initial-branch=main");
    await writeFile(path.join(repository, "fail.cjs"), script);
    git("add", "fail.cjs");
    git(
      "-c",
      "user.name=Chef test",
      "-c",
      "user.email=test@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "-c",
      "core.hooksPath=/dev/null",
      "commit",
      "-m",
      "Fixture",
    );

    const { window } = await fixture.launch({ SHELL: "/bin/sh", ENV: "/dev/null" });

    await desktop.resize(1440, 900);
    await window.evaluate(
      (source) =>
        globalThis.window.chef.request({
          type: "create-project",
          name: "Larder",
          sources: [{ type: "local", path: source }],
        }),
      repository,
    );

    await window.getByRole("link", { name: "New mission", exact: true }).click();
    await chooseModel(window, window, fixture.modelName);
    await window.getByLabel("Prompt", { exact: true }).fill("Stock the larder");
    await window.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(
      window.getByRole("status").filter({ hasText: /^Response complete$/ }),
    ).toBeVisible();

    const message = window.getByRole("combobox", { name: "Message", exact: true });
    const add = window.getByRole("button", { name: "Add to message", exact: true });
    const terminal = window.getByRole("textbox", { name: "Terminal input", exact: true });
    const written = async () => (await message.innerText()).trimEnd();

    await message.fill("Fix this:");
    await openMissionTool(window, "Terminal");

    await expect(terminal).toBeEnabled();

    await terminal.pressSequentially("node fail.cjs");
    await terminal.press("Enter");

    await expect(row(window, /^Tests: 1 failed/)).toBeVisible();
    await expect(add).toHaveCount(0);

    await row(window, /^Tests: 1 failed/).click({ button: "right", force: true });

    await expect(window.getByRole("menu")).toHaveCount(0);

    await selectOutput(window);

    await expect(add).toBeVisible();

    if (screenshots) await desktop.screenshot(path.join(screenshots, "selected.png"));

    await terminal.press("Shift+Escape");

    await expect(add).toBeFocused();

    await window.keyboard.press("Enter");

    await expect(message).toBeFocused();
    await expect.poll(written).toBe(`Fix this:\n\n${expected}`);
    await expect(add).toHaveCount(0);

    if (screenshots) await desktop.screenshot(path.join(screenshots, "added.png"));

    await expect(window.locator('article[data-slot="message"]')).toHaveCount(2);

    await missionSidebar(window).getByRole("button", { name: "Terminal", exact: true }).click();

    await expect(terminal).toHaveCount(0);

    await openMissionTool(window, "Terminal");
    await message.press("ControlOrMeta+A");
    await message.press("Delete");

    await expect.poll(written).toBe("");

    await expect(async () => {
      await row(window, /^Tests: 1 failed/).click({
        clickCount: 3,
        position: { x: 10, y: 5 },
        force: true,
      });

      await expect(add).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 15_000 });

    await row(window, /^Tests: 1 failed/).click({
      button: "right",
      position: { x: 10, y: 5 },
      force: true,
    });

    const item = window.getByRole("menuitem", { name: "Add to message", exact: true });

    await expect(item).toBeVisible();

    if (screenshots) await desktop.screenshot(path.join(screenshots, "menu.png"));

    await item.click();

    await expect(message).toBeFocused();
    await expect.poll(written).toBe("```\nTests: 1 failed\n```");

    await window.keyboard.type("Why?");

    await expect.poll(written).toBe("```\nTests: 1 failed\n```\nWhy?");
  });
});
