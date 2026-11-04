import { execFileSync } from "node:child_process";
import { chmod, copyFile, mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { withDesktop } from "./desktop-fixture";

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

interface LogEntry {
  type?: string;
  modelId?: string;
  path?: string;
  body?: { model?: unknown };
  method?: string;
  params?: { value?: string };
}

async function logged(file: string): Promise<LogEntry[]> {
  const text = await readFile(file, "utf8").catch(() => "");

  const lines = text.split("\n").filter(Boolean);

  // SAFETY: the fake engines write one JSON object per line; absent fields read as undefined.
  return lines.map((line) => JSON.parse(line) as LogEntry);
}

const engines = [
  {
    name: "Pi",
    radio: /^Pi/,
    provider: /^Pi/,
    status: "Connected · Sign-in managed by Pi",
    models: ["Controlled Model", "plain"],
    chosen: "plain",
    prompt: JSON.stringify({ steps: [] }),
  },
  {
    name: "OMP",
    radio: /^OMP/,
    provider: /^OMP/,
    status: "Connected · Sign-in managed by OMP",
    models: ["Alpha", "Beta"],
    chosen: "Beta",
    prompt: "Stock the pantry",
  },
  {
    name: "OpenCode",
    radio: /^OpenCode(?! \()/,
    provider: /^OpenCode(?! \()/,
    status: "Connected · Sign-in managed by OpenCode",
    models: ["Big Pickle"],
    chosen: "Big Pickle",
    prompt: "Stock the pantry",
  },
  {
    name: "OpenCode (ACP)",
    radio: /^OpenCode \(ACP\)/,
    provider: /^OpenCode \(ACP\)/,
    status: "Connected · Sign-in managed by OpenCode (ACP)",
    models: ["Alpha", "Beta"],
    chosen: "Beta",
    prompt: "Stock the pantry",
  },
] as const;

test("Every self-managed engine lists its own models in Provider settings and the picker, and runs on the chosen one", async () => {
  test.skip(process.platform === "win32", "The fake engines are POSIX executables");
  test.setTimeout(240_000);
  await withDesktop(async (desktop) => {
    const fixtures = path.join(process.cwd(), "..", "daemon", "tests", "fixtures");
    const bin = path.join(desktop.directory, "engine-bin");
    const logs = path.join(desktop.directory, "engine-logs");
    await mkdir(bin);
    await mkdir(logs);

    for (const [name, fixture] of [
      ["pi", "controlled-pi.mjs"],
      ["omp", "fake-acp-agent.mjs"],
      ["fake-opencode.mjs", "fake-opencode.mjs"],
      ["fake-acp-agent.mjs", "fake-acp-agent.mjs"],
    ] as const) {
      await copyFile(path.join(fixtures, fixture), path.join(bin, name));
      await chmod(path.join(bin, name), 0o700);
    }

    // SAFETY: one opencode binary serves both engines, as the real CLI does: `opencode serve` for the native engine, `opencode acp` for the ACP fallback.
    await writeFile(
      path.join(bin, "opencode"),
      `#!/bin/sh\nif [ "$1" = acp ]; then exec "${process.execPath}" "${path.join(bin, "fake-acp-agent.mjs")}" "$@"; fi\nexec "${process.execPath}" "${path.join(bin, "fake-opencode.mjs")}" "$@"\n`,
      { mode: 0o700 },
    );

    await symlink(process.execPath, path.join(bin, "node"));
    const gitExecutable = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    await symlink(gitExecutable, path.join(bin, "git"));
    const window = await desktop.launch({
      PATH: bin,
      CHEF_NODE_EXECUTABLE: process.execPath,
      CHEF_TEST_ACP_FLAGS: "--models-config",
      CHEF_TEST_ACP_LOG: path.join(logs, "acp.jsonl"),
      CHEF_PI_LOG: path.join(logs, "pi.jsonl"),
      FAKE_OPENCODE_LOG: path.join(logs, "opencode.jsonl"),
    });

    await window.emulateMedia({ reducedMotion: "reduce" });
    await window.evaluate(() => {
      location.hash = "/settings/accounts";
    });

    await expect(window.getByRole("heading", { name: "Claude Code", exact: true })).toBeVisible();

    for (const engine of engines) {
      await window.getByRole("button", { name: "Add Provider", exact: true }).click();
      const dialog = window.getByRole("dialog", { name: "Add Provider", exact: true });
      await dialog.getByRole("radio", { name: engine.radio }).press("Space");
      await dialog.getByRole("button", { name: "Add", exact: true }).press("Enter");

      await expect(dialog).toBeHidden();

      const details = window.getByRole("button", {
        name: `Account details for ${engine.name}`,
        exact: true,
      });

      await expect(details).toHaveAttribute("aria-expanded", "true");
      await expect(details).toContainText(engine.status, { timeout: 20_000 });
      await expect(details.locator("svg").first()).toBeVisible();

      const card = window.getByRole("region", { name: `Account details for ${engine.name}` });

      await expect(card.getByRole("heading", { name: "Default model", exact: true })).toBeVisible();
      await expect(card.getByRole("heading", { name: "Models", exact: true })).toBeVisible();

      for (const model of engine.models)
        await expect(card.getByRole("switch", { name: `Show ${model}`, exact: true })).toBeVisible({
          timeout: 20_000,
        });

      await expect(card.getByRole("heading", { name: "Runtime", exact: true })).toHaveCount(0);
      await expect(card.getByLabel("Title model", { exact: true })).toHaveCount(
        engine.name === "OpenCode" ? 1 : 0,
      );

      await details.scrollIntoViewIfNeeded();
      await desktop.screenshot(
        test.info().outputPath(`settings-${engine.name.replace(/\W+/g, "-").toLowerCase()}.png`),
      );
    }

    const created = await request(window, { type: "create-project", name: "Pantry", sources: [] });

    if (created.type !== "project-created") throw new Error("Expected a real Project");

    for (const engine of engines) {
      await window.evaluate(() => {
        location.hash = "/";
      });

      await window.getByRole("link", { name: "New mission", exact: true }).first().click();
      const form = window.getByRole("form", { name: "New mission", exact: true });

      await form.getByRole("button", { name: /^Model: / }).click();
      const picker = window.getByRole("dialog", { name: "Choose model", exact: true });
      await picker.getByRole("button", { name: engine.provider }).click();

      for (const model of engine.models)
        await expect(picker.getByRole("option", { name: new RegExp(`^${model}`) })).toBeVisible();

      await picker.getByRole("option", { name: new RegExp(`^${engine.chosen}`) }).click();

      await expect(form.getByRole("button", { name: /^Model: / })).toContainText(engine.chosen);
      await expect(window.getByText("Provider needs attention")).toHaveCount(0);

      await form.getByLabel("Prompt", { exact: true }).fill(engine.prompt);
      await form.getByRole("button", { name: "Start thread", exact: true }).click();

      await expect(window).toHaveURL(/#\/missions\//);
    }

    await expect
      .poll(async () =>
        (await logged(path.join(logs, "pi.jsonl"))).some(
          (entry) => entry.type === "set_model" && entry.modelId === "plain",
        ),
      )
      .toBe(true);

    await expect
      .poll(async () =>
        (await logged(path.join(logs, "opencode.jsonl"))).some(
          (entry) =>
            entry.path?.endsWith("/prompt_async") === true &&
            JSON.stringify(entry.body?.model) ===
              JSON.stringify({ providerID: "opencode", modelID: "big-pickle" }),
        ),
      )
      .toBe(true);

    await expect
      .poll(async () =>
        (await logged(path.join(logs, "acp.jsonl")))
          .filter((entry) => entry.method === "session/set_config_option")
          .map((entry) => entry.params?.value)
          .sort(),
      )
      .toEqual(["fake/beta", "fake/beta"]);
  });
});
