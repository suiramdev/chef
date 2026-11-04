import { execFileSync } from "node:child_process";
import { chmod, copyFile, mkdir, symlink } from "node:fs/promises";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { withDesktop } from "./desktop-fixture";

const secret = "sk-e2e-custom-acp-0123456789";

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

test("a custom ACP agent is added from Add Provider, keeps its env values hidden, is edited and answers a Mission", async () => {
  test.skip(process.platform === "win32", "The fake ACP agent is a POSIX executable");
  test.setTimeout(120_000);
  await withDesktop(async (desktop) => {
    const bin = path.join(desktop.directory, "acp-bin");
    await mkdir(bin);
    const agent = path.join(desktop.directory, "agents", "gemini-acp");
    await mkdir(path.dirname(agent));
    await copyFile(
      path.join(process.cwd(), "..", "daemon", "tests", "fixtures", "fake-acp-agent.mjs"),
      agent,
    );

    await chmod(agent, 0o700);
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

    await expect(window.getByRole("heading", { name: "Claude Code", exact: true })).toBeVisible();

    await window.getByRole("button", { name: "Add Provider", exact: true }).click();
    const dialog = window.getByRole("dialog", { name: "Add Provider", exact: true });
    await dialog.getByRole("radio", { name: /^Custom ACP agent/ }).press("Space");
    await dialog.getByRole("button", { name: "Continue", exact: true }).click();

    await dialog.getByLabel("Name", { exact: true }).fill("Gemini");
    await dialog.getByLabel("Command", { exact: true }).fill(agent);
    await dialog.getByLabel("Arguments", { exact: true }).fill("acp");

    const variable = async (name: string, value: string) => {
      await dialog.getByRole("button", { name: "Add variable", exact: true }).click();
      await dialog.getByRole("textbox", { name: "Variable name" }).last().fill(name);
      await dialog.getByLabel(`Value of ${name}`, { exact: true }).fill(value);
    };

    await variable("1BAD", "x");
    await dialog.getByRole("button", { name: "Add agent", exact: true }).click();

    await expect(dialog.getByRole("alert")).toHaveText(/"1BAD" isn't a valid environment variable/);

    await dialog.getByRole("button", { name: "Remove 1BAD", exact: true }).click();
    await variable("FAKE_ACP_SECRET", secret);
    await variable("FAKE_ACP_REPLY_ENV", "FAKE_ACP_GREETING");
    await variable("FAKE_ACP_GREETING", "bonjour");
    await desktop.screenshot(test.info().outputPath("add-custom-agent.png"));
    await dialog.getByRole("button", { name: "Add agent", exact: true }).click();

    await expect(dialog).toBeHidden();
    await expect(
      window.getByRole("heading", { name: "Custom ACP agents", exact: true }),
    ).toBeVisible();

    await expect(
      window.getByRole("button", { name: "Account details for Gemini", exact: true }),
    ).toHaveAttribute("aria-expanded", "true");

    await expect(window.getByText(/Gemini lists no models/)).toBeVisible({
      timeout: 20_000,
    });

    await expect(window.getByText(`${agent} acp`, { exact: true })).toBeVisible();
    await expect(
      window.getByText("FAKE_ACP_GREETING, FAKE_ACP_REPLY_ENV, FAKE_ACP_SECRET (values hidden)"),
    ).toBeVisible();

    const snapshot = await request(window, { type: "snapshot" });

    expect(JSON.stringify(snapshot)).not.toContain(secret);
    expect(await window.content()).not.toContain(secret);

    await window.getByRole("button", { name: "Edit Gemini", exact: true }).click();
    const secretValue = window.getByLabel("Value of FAKE_ACP_SECRET", { exact: true });

    await expect(secretValue).toHaveValue("");
    await expect(secretValue).toHaveAttribute("placeholder", "Saved value");

    await window.getByLabel("Name", { exact: true }).fill("Gemini CLI");
    await desktop.screenshot(test.info().outputPath("edit-custom-agent.png"));
    await window.getByRole("button", { name: "Save agent", exact: true }).click();

    await expect(
      window.getByRole("button", { name: "Account details for Gemini CLI", exact: true }),
    ).toBeVisible();

    await expect(
      window.getByText("FAKE_ACP_GREETING, FAKE_ACP_REPLY_ENV, FAKE_ACP_SECRET (values hidden)"),
    ).toBeVisible();

    const created = await request(window, { type: "create-project", name: "Pantry", sources: [] });

    if (created.type !== "project-created") throw new Error("Expected a real Project");
    await window.evaluate(() => {
      location.hash = "/";
    });

    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const form = window.getByRole("form", { name: "New mission", exact: true });

    await form.getByRole("button", { name: /^Model: / }).click();
    const picker = window.getByRole("dialog", { name: "Choose model", exact: true });
    await picker.getByRole("button", { name: /^Gemini CLI/ }).click();
    await picker.getByRole("option", { name: "Default", exact: true }).click();

    await expect(form.getByRole("button", { name: /^Model: Gemini CLI/ })).toBeVisible();

    await form.getByLabel("Prompt", { exact: true }).fill("Say hello");
    await form.getByRole("button", { name: "Start thread", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\//);
    await expect(
      window.getByRole("article", { name: "custom-acp message", exact: true }),
    ).toContainText("FAKE_ACP_GREETING=bonjour", { timeout: 20_000 });

    await desktop.screenshot(test.info().outputPath("custom-agent-mission.png"));
  });
});
