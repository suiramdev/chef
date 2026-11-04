import { execFileSync } from "node:child_process";
import { chmod, copyFile, mkdir, symlink } from "node:fs/promises";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { withDesktop } from "./desktop-fixture";

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

test("Pi is added once from Add Provider, runs on its own providers and answers a Mission in auto", async () => {
  test.skip(process.platform === "win32", "The controlled Pi is a POSIX executable");
  test.setTimeout(120_000);
  await withDesktop(async (desktop) => {
    const bin = path.join(desktop.directory, "pi-bin");
    await mkdir(bin);
    const pi = path.join(bin, "pi");
    await copyFile(
      path.join(process.cwd(), "..", "daemon", "tests", "fixtures", "controlled-pi.mjs"),
      pi,
    );

    await chmod(pi, 0o700);
    await symlink(process.execPath, path.join(bin, "node"));
    const gitExecutable = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    await symlink(gitExecutable, path.join(bin, "git"));
    const window = await desktop.launch({
      PATH: bin,
      CHEF_NODE_EXECUTABLE: process.execPath,
    });

    await window.emulateMedia({ reducedMotion: "reduce" });
    await window.evaluate(() => {
      location.hash = "/settings/accounts";
    });

    const details = window.getByRole("button", { name: "Account details for Pi", exact: true });

    await expect(window.getByRole("heading", { name: "Claude Code", exact: true })).toBeVisible();
    await expect(details).toHaveCount(0);

    await window.getByRole("button", { name: "Add Provider", exact: true }).click();
    const dialog = window.getByRole("dialog", { name: "Add Provider", exact: true });
    await dialog.getByRole("radio", { name: /^Pi/ }).press("Space");
    await dialog.getByRole("button", { name: "Add", exact: true }).press("Enter");

    await expect(dialog).toBeHidden();
    await expect(window.getByRole("heading", { name: "Pi", exact: true })).toBeVisible();
    await expect(window.getByText(/running pi in a terminal, then \/login/)).toBeVisible();
    await expect(details).toHaveAttribute("aria-expanded", "true");
    await expect(
      window.getByText(/Pi uses its own provider sign-ins \(controlled, other\)/),
    ).toBeVisible({ timeout: 20_000 });

    await expect(window.getByRole("button", { name: "Sign in with Claude" })).toHaveCount(0);

    await window.getByRole("button", { name: "Add Provider", exact: true }).click();

    await expect(dialog.getByRole("radio", { name: /^Pi/ })).toBeDisabled();
    await expect(dialog.getByText("Already added.", { exact: true })).toBeVisible();

    await desktop.screenshot(test.info().outputPath("add-provider.png"));
    await window.keyboard.press("Escape");

    const created = await request(window, { type: "create-project", name: "Pantry", sources: [] });

    if (created.type !== "project-created") throw new Error("Expected a real Project");
    await window.evaluate(() => {
      location.hash = "/";
    });

    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const form = window.getByRole("form", { name: "New mission", exact: true });

    await form.getByRole("button", { name: /^Model: / }).click();
    const picker = window.getByRole("dialog", { name: "Choose model", exact: true });
    await picker.getByRole("button", { name: /^Pi/ }).click();
    await picker.getByRole("option", { name: /^Controlled Model/ }).click();

    await expect(form.getByRole("button", { name: /^Model: Pi/ })).toBeVisible();
    await expect(form.getByRole("button", { name: "Plan mode", exact: true })).toHaveCount(0);
    await expect(form.getByRole("button", { name: /^Approval mode: / })).toHaveCount(0);

    await form.getByLabel("Prompt", { exact: true }).fill(
      JSON.stringify({
        steps: [
          {
            type: "message_update",
            usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
            assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "Hi from Pi." },
          },
        ],
      }),
    );

    await form.getByRole("button", { name: "Start thread", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\//);
    await expect(window.getByRole("article", { name: "pi message", exact: true })).toContainText(
      "Hi from Pi.",
      { timeout: 20_000 },
    );

    await desktop.screenshot(test.info().outputPath("pi-mission.png"));
  });
});
