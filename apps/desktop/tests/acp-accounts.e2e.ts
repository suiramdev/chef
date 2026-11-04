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

test("OMP is added once from Add Provider, lists its own models and answers a Mission on the chosen one over ACP", async () => {
  test.skip(process.platform === "win32", "The fake ACP agent is a POSIX executable");
  test.setTimeout(120_000);
  await withDesktop(async (desktop) => {
    const bin = path.join(desktop.directory, "acp-bin");
    await mkdir(bin);
    const omp = path.join(bin, "omp");
    await copyFile(
      path.join(process.cwd(), "..", "daemon", "tests", "fixtures", "fake-acp-agent.mjs"),
      omp,
    );

    await chmod(omp, 0o700);
    await symlink(process.execPath, path.join(bin, "node"));
    const gitExecutable = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    await symlink(gitExecutable, path.join(bin, "git"));
    const window = await desktop.launch({
      PATH: bin,
      CHEF_NODE_EXECUTABLE: process.execPath,
      CHEF_TEST_ACP_FLAGS: "--models-config",
    });

    await window.emulateMedia({ reducedMotion: "reduce" });
    await window.evaluate(() => {
      location.hash = "/settings/accounts";
    });

    const details = window.getByRole("button", { name: "Account details for OMP", exact: true });

    await expect(window.getByRole("heading", { name: "Claude Code", exact: true })).toBeVisible();
    await expect(details).toHaveCount(0);

    await window.getByRole("button", { name: "Add Provider", exact: true }).click();
    const dialog = window.getByRole("dialog", { name: "Add Provider", exact: true });
    await dialog.getByRole("radio", { name: /^OMP/ }).press("Space");
    await dialog.getByRole("button", { name: "Add", exact: true }).press("Enter");

    await expect(dialog).toBeHidden();
    await expect(window.getByRole("heading", { name: "OMP", exact: true })).toBeVisible();
    await expect(details).toHaveAttribute("aria-expanded", "true");
    await expect(details).toContainText("Connected · Sign-in managed by OMP", {
      timeout: 20_000,
    });

    await expect(window.getByRole("button", { name: "Sign in with Claude" })).toHaveCount(0);

    await window.getByRole("button", { name: "Add Provider", exact: true }).click();

    await expect(dialog.getByRole("radio", { name: /^OMP/ })).toBeDisabled();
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
    await picker.getByRole("button", { name: /^OMP/ }).click();
    await picker.getByRole("option", { name: /^Beta/ }).click();

    await expect(form.getByRole("button", { name: /^Model: .*Beta/ })).toBeVisible();
    await expect(window.getByText("Provider needs attention")).toHaveCount(0);
    await expect(form.getByRole("button", { name: "Plan mode", exact: true })).toHaveCount(0);
    await expect(form.getByRole("button", { name: /^Approval mode: / })).toBeVisible();

    await form.getByLabel("Prompt", { exact: true }).fill("Stock the pantry");
    await form.getByRole("button", { name: "Start thread", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\//);
    await expect(window.getByRole("article", { name: "omp message", exact: true })).toContainText(
      "fake-acp reply",
      { timeout: 20_000 },
    );

    await desktop.screenshot(test.info().outputPath("omp-mission.png"));
  });
});
