import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { openMoreLink } from "./desktop-fixture";
import { choosePi, withPiDesktop } from "./pi-fixture";

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

// SAFETY: a real TypeScript extension: a free-text dialog at startup, a notification, and a slash command.
const kitchen = `
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { openMoreLink } from "./desktop-fixture";

export default function (pi: ExtensionAPI) {
  pi.on("session_start", async (_event, ctx) => {
    const name = await ctx.ui.input("Kitchen name?", "Brigade");
    ctx.ui.notify("Kitchen: " + (name ?? "unnamed"), "info");
  });

  pi.registerCommand("tally", {
    description: "Tally the orders.",
    handler: async (_args, ctx) => {
      ctx.ui.notify("Tallied 12 orders", "warning");
    },
  });
}
`;

test("Settings > Extensions lists and toggles Pi extensions, and a conversation runs their dialogs, notifications and commands", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    const folder = path.join(desktop.dataDirectory, "pi", "agent", "extensions");

    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, "kitchen.ts"), kitchen);
    await writeFile(path.join(folder, "quiet.js"), "module.exports = function () {};\n");

    const { window } = await pi.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });

    await openMoreLink(window, "Settings");
    await window.getByRole("link", { name: "Extensions", exact: true }).click();

    await expect(window.getByRole("heading", { name: "Extensions", level: 1 })).toBeVisible();

    const installed = window.getByRole("list", { name: "Installed extensions", exact: true });
    const quiet = installed.getByRole("switch", { name: "Enable quiet", exact: true });

    await expect(installed.getByRole("listitem")).toHaveCount(3);
    await expect(
      installed.getByRole("switch", { name: "Enable kitchen", exact: true }),
    ).toBeChecked();

    await expect(quiet).toBeChecked();

    await quiet.click();

    await expect(quiet).not.toBeChecked();

    await window.getByRole("button", { name: "Refresh", exact: true }).click();

    await expect(quiet).not.toBeChecked();

    await desktop.screenshot(test.info().outputPath("extensions-settings.png"));

    await window.getByRole("button", { name: "Extension folders", exact: true }).click();

    await expect(
      window.getByRole("menuitem", { name: "Show Pi settings folder", exact: true }),
    ).toBeVisible();

    await expect(window.getByRole("menu")).toHaveCSS("opacity", "1");

    await desktop.screenshot(test.info().outputPath("extensions-folders-menu.png"));
    await window.keyboard.press("Escape");

    const created = await request(window, {
      type: "create-project",
      name: "Extensions",
      sources: [],
    });

    if (created.type !== "project-created") throw new Error("Expected a real Project");

    await window.evaluate(() => {
      location.hash = "/";
    });

    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const form = window.getByRole("form", { name: "New mission", exact: true });

    await choosePi(window, form);
    await form.getByLabel("Prompt", { exact: true }).fill("/tally");
    await form.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\//);

    const approval = window.getByRole("region", { name: "Agent approval", exact: true });
    const question = approval.getByRole("group", { name: "Kitchen name?", exact: true });

    await expect(question).toBeVisible({ timeout: 20_000 });

    await question.getByLabel("Other answer", { exact: true }).fill("Brigade");
    await approval.getByRole("button", { name: "Send answers", exact: true }).click();

    const transcript = window.getByRole("log", { name: "Messages", exact: true });

    const note = transcript.getByRole("button", { name: "Kitchen reported a note", exact: true });
    const warning = transcript.getByRole("button", {
      name: "An extension reported a warning",
      exact: true,
    });

    await expect(note).toBeVisible();
    await expect(transcript.getByText("Brigade", { exact: true })).toBeHidden();

    await note.press("Enter");

    await expect(note).toHaveAttribute("aria-expanded", "true");
    await expect(transcript.getByText("Brigade", { exact: true })).toBeVisible();

    await warning.click();

    await expect(transcript.getByText("Tallied 12 orders", { exact: true })).toBeVisible();
    await expect(approval).toHaveCount(0);

    await desktop.screenshot(test.info().outputPath("extensions-conversation.png"));
  });
});

test("Settings > Extensions installs a Pi package from a folder, explains a failed install, and removes it after confirmation", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    const kit = test.info().outputPath("pi-shelf-kit");

    await mkdir(kit, { recursive: true });
    await writeFile(
      path.join(kit, "package.json"),
      JSON.stringify({
        name: "pi-shelf-kit",
        version: "1.4.0",
        pi: { extensions: ["./shelf.js"] },
      }),
    );

    await writeFile(path.join(kit, "shelf.js"), "module.exports = function () {};\n");

    const { window } = await pi.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });

    await openMoreLink(window, "Settings");
    await window.getByRole("link", { name: "Extensions", exact: true }).click();

    await window.getByRole("button", { name: "Install package", exact: true }).first().click();

    const dialog = window.getByRole("form", { name: "Install package", exact: true });
    const source = dialog.getByLabel("Source", { exact: true });

    await source.fill(path.join(kit, "missing"));
    await dialog.getByRole("button", { name: "Install", exact: true }).click();

    await expect(dialog.getByRole("alert")).toContainText("Nothing exists at");

    await source.fill(kit);
    await dialog.getByRole("button", { name: "Install", exact: true }).click();

    await expect(dialog).toBeHidden();

    const installed = window.getByRole("list", { name: "Installed extensions", exact: true });
    const toggle = installed.getByRole("switch", { name: "Enable shelf", exact: true });

    await expect(toggle).toBeChecked();
    await expect(installed).toContainText("1.4.0");

    await desktop.screenshot(test.info().outputPath("extensions-package-installed.png"));

    await installed.getByRole("button", { name: "Actions for shelf", exact: true }).click();

    await expect(window.getByRole("menuitem", { name: "Copy source", exact: true })).toBeVisible();

    await expect(window.getByRole("menu")).toHaveCSS("opacity", "1");

    await desktop.screenshot(test.info().outputPath("extensions-row-menu.png"));
    await window.getByRole("menuitem", { name: "Remove package…", exact: true }).click();

    const confirm = window.getByRole("alertdialog");

    await expect(confirm).toContainText("Remove pi-shelf-kit?");
    await expect(confirm).toContainText("nothing in it is deleted");

    await confirm.getByRole("button", { name: "Remove", exact: true }).click();

    await expect(confirm).toBeHidden();
    await expect(toggle).toHaveCount(0);
  });
});

const bridge = `
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
  pi.registerProvider("pantry-bridge", {
    name: "Pantry Bridge",
    baseUrl: "pantry-bridge",
    apiKey: "not-used",
    api: "pantry-bridge",
    models: [
      {
        id: "sous",
        name: "Sous Chef",
        reasoning: false,
        input: ["text"],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow: 100000,
        maxTokens: 4096,
      },
    ],
    streamSimple: (model) => {
      const stream = createAssistantMessageEventStream();
      const message = {
        role: "assistant" as const,
        content: [{ type: "text" as const, text: "Bridged reply." }],
        api: model.api,
        provider: model.provider,
        model: model.id,
        usage: {
          input: 1,
          output: 1,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 2,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
        stopReason: "stop" as const,
        timestamp: Date.now(),
      };

      queueMicrotask(() => {
        stream.push({ type: "start", partial: { ...message, content: [] } });
        stream.push({ type: "text_start", contentIndex: 0, partial: message });
        stream.push({ type: "text_delta", contentIndex: 0, delta: "Bridged reply.", partial: message });
        stream.push({ type: "text_end", contentIndex: 0, content: "Bridged reply.", partial: message });
        stream.push({ type: "done", reason: "stop", message });
      });

      return stream;
    },
  });
}
`;

test("A model provider registered by a Pi extension shows in the model picker and answers a thread", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    const folder = path.join(desktop.dataDirectory, "pi", "agent", "extensions");

    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, "pantry-bridge.ts"), bridge);

    const { window } = await pi.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });

    const created = await request(window, {
      type: "create-project",
      name: "Bridge",
      sources: [],
    });

    if (created.type !== "project-created") throw new Error("Expected a real Project");

    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const form = window.getByRole("form", { name: "New mission", exact: true });

    await choosePi(window, form, "Sous Chef", "Pantry Bridge");

    await desktop.screenshot(test.info().outputPath("extension-provider-picker.png"));

    await form.getByLabel("Prompt", { exact: true }).fill("Plate the soup.");
    await form.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\//);

    await expect(window.getByRole("article", { name: "Chef message", exact: true })).toContainText(
      "Bridged reply.",
      { timeout: 20_000 },
    );
  });
});

test("Settings > Extensions lists Chef's built-in Claude bridge turned off, turns it on and off across a refresh, and offers no Remove", async () => {
  test.setTimeout(120_000);
  await withPiDesktop(async (desktop, pi) => {
    const { window } = await pi.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });

    await openMoreLink(window, "Settings");
    await window.getByRole("link", { name: "Extensions", exact: true }).click();

    const installed = window.getByRole("list", { name: "Installed extensions", exact: true });
    const bridge = installed.getByRole("listitem").filter({ hasText: "claude-bridge" });
    const toggle = bridge.getByRole("switch", { name: "Enable claude-bridge", exact: true });

    await expect(bridge).toHaveCount(1);
    await expect(bridge.getByText("Built-in", { exact: true })).toBeVisible();
    await expect(bridge).toContainText("Ships with Chef");
    await expect(toggle).not.toBeChecked();

    await desktop.screenshot(test.info().outputPath("extensions-builtin.png"));

    await bridge.getByRole("button", { name: "Actions for claude-bridge", exact: true }).click();

    await expect(window.getByRole("menu")).toBeVisible();
    await expect(window.getByRole("menuitem", { name: "Remove package…" })).toHaveCount(0);
    await expect(window.getByRole("menuitem", { name: "Copy source" })).toHaveCount(0);

    await window.keyboard.press("Escape");

    await toggle.click();

    await expect(toggle).toBeChecked();

    await window.getByRole("button", { name: "Refresh", exact: true }).click();

    await expect(toggle).toBeChecked();

    await toggle.click();

    await expect(toggle).not.toBeChecked();
  });
});
