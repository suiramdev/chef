import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { setApprovalMode, withDesktop } from "./desktop-fixture";
import { lastToolResult, lastUserText, startPiModelServer } from "./pi-model-server";

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

test("Marketplace > Connectors adds a stdio server whose tool a Pi Thread calls after approval", async () => {
  test.skip(process.platform === "win32", "The fixture MCP server is started with a POSIX node");
  test.setTimeout(150_000);

  const node = execFileSync("which", ["node"], { encoding: "utf8" }).trim();
  const serverScript = path.join(process.cwd(), "tests", "fixtures", "mcp-echo-server.mjs");
  const secret = `mcp-${randomBytes(12).toString("hex")}`;
  const prompt = "Plate it with @pantry-tools";
  const tool = "mcp__pantry_tools__echo";
  const server = await startPiModelServer();

  await withDesktop(async (desktop) => {
    await server.writeModelsJson(desktop.dataDirectory, {
      provider: "local",
      name: "Local Lab",
      apiKey: "sk-local-models-json",
      models: [{ id: "tiny", name: "Tiny Local" }],
    });

    server.enqueue(
      { toolCall: { name: tool, arguments: { text: "plating" } } },
      { text: "Plated with MCP." },
    );

    const window = await desktop.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    await desktop.resize(1440, 960);
    await window
      .getByRole("navigation", { name: "Shortcuts", exact: true })
      .getByRole("link", { name: "Marketplace", exact: true })
      .click();

    await window
      .getByRole("navigation", { name: "Marketplace", exact: true })
      .getByRole("link", { name: "Connectors", exact: true })
      .click();

    await expect(window.getByRole("heading", { name: "Connectors", level: 1 })).toBeVisible();

    await window.getByRole("button", { name: "Add custom", exact: true }).click();
    const form = window.getByRole("form", { name: "Add connector", exact: true });

    await form.getByLabel("Name", { exact: true }).fill("pantry-tools");
    await form.getByRole("radio", { name: "Local command (stdio)", exact: true }).check();
    await form.getByLabel("Command", { exact: true }).fill(node);
    await form.getByLabel("Arguments", { exact: true }).fill(serverScript);
    await form.getByRole("button", { name: "Add variable", exact: true }).click();
    await form.getByLabel("Variable name", { exact: true }).fill("MCP_SECRET");
    await form.getByLabel("Value", { exact: true }).fill(secret);
    await form.getByLabel("Tool exposure", { exact: true }).click();
    await window.getByRole("option", { name: "Direct", exact: true }).click();
    await form.getByRole("button", { name: "Add connector", exact: true }).click();

    await expect(form).toHaveCount(0);

    await window.getByRole("tab", { name: /^Installed/ }).click();

    const row = window
      .getByRole("list", { name: "Added by you", exact: true })
      .getByRole("listitem")
      .filter({ hasText: "pantry-tools" });

    await expect(row).toContainText(/Connected · 1 tool(?!s)/, { timeout: 30_000 });
    await expect(row).not.toContainText(secret);

    const listed = await request(window, { type: "list-mcp-servers" });

    if (listed.type !== "mcp-servers") throw new Error("Expected the MCP server list");

    expect(JSON.stringify(listed)).not.toContain(secret);
    expect(listed.mcpServers.find((item) => item.name === "pantry-tools")?.transport).toEqual({
      type: "stdio",
      command: node,
      args: [serverScript],
      cwd: null,
      env: ["MCP_SECRET"],
    });

    await desktop.screenshot(test.info().outputPath("connectors.png"));

    await window.evaluate(() => {
      location.hash = "/settings/mcp";
    });

    await expect(window).toHaveURL(/#\/marketplace\/connectors/);
    await expect(row).toBeVisible();

    await window.getByRole("searchbox", { name: "Search installed connectors" }).fill("zzz");

    await expect(window.getByText("Nothing matches “zzz”")).toBeVisible();

    await window.getByRole("button", { name: "Clear search", exact: true }).click();

    await expect(row).toBeVisible();

    const created = await request(window, { type: "create-project", name: "Pantry", sources: [] });

    if (created.type !== "project-created") throw new Error("Expected a real Project");
    await window.evaluate(() => {
      location.hash = "/";
    });

    await window.getByRole("link", { name: "New mission", exact: true }).click();
    const thread = window.getByRole("form", { name: "New mission", exact: true });

    await thread.getByRole("button", { name: /^Model: / }).click();
    const picker = window.getByRole("dialog", { name: "Choose model", exact: true });
    await picker.getByRole("option", { name: /^Tiny Local/ }).click();

    await expect(thread.getByRole("button", { name: /^Model: Local Lab/ })).toBeVisible();

    await setApprovalMode(window, "ask");

    const composer = thread.getByLabel("Prompt", { exact: true });
    const connector = window
      .getByRole("listbox", { name: "Context suggestions", exact: true })
      .getByRole("group", { name: "Connectors", exact: true })
      .getByRole("option", { name: /^pantry-tools/ });

    await composer.click();
    await window.keyboard.type("/");
    const slashGroups = window
      .getByRole("listbox", { name: "Skills, connectors and actions", exact: true })
      .getByRole("group");

    await expect(slashGroups).toHaveCount(2);
    await expect(slashGroups.first()).toHaveAccessibleName("Skills");
    await expect(slashGroups.last()).toHaveAccessibleName("Connectors");
    await expect(slashGroups.last().getByRole("option", { name: /^pantry-tools/ })).toHaveCount(1);

    await desktop.screenshot(test.info().outputPath("slash-menu.png"));
    await window.keyboard.press("Backspace");
    await request(window, { type: "set-mcp-server-enabled", name: "pantry-tools", enabled: false });
    await window.keyboard.type("Plate it with @pantry");

    await expect(connector).toHaveCount(0);

    await request(window, { type: "set-mcp-server-enabled", name: "pantry-tools", enabled: true });

    await expect(connector).toBeVisible();

    await desktop.screenshot(test.info().outputPath("connector-menu.png"));
    await window.keyboard.press("Enter");

    await expect(composer.locator('[data-kind="connector"]')).toContainText("@pantry-tools");

    await request(window, { type: "set-mcp-server-enabled", name: "pantry-tools", enabled: false });
    await thread.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(thread).toContainText('The connector "pantry-tools" is no longer available.');

    await request(window, { type: "set-mcp-server-enabled", name: "pantry-tools", enabled: true });
    await thread.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window).toHaveURL(/#\/missions\//);

    const approval = window.getByRole("region", { name: "Agent approval", exact: true });

    await expect(approval).toBeVisible({ timeout: 30_000 });
    await expect(approval).toContainText(tool);

    expect(
      server.conversationRequests().filter((sent) => lastUserText(sent).includes(prompt)),
    ).toHaveLength(1);

    await approval.getByRole("button", { name: "Allow once", exact: true }).click();

    await expect(approval).toHaveCount(0);
    await expect(
      window.getByRole("article", { name: "Agent message", exact: true }).last(),
    ).toContainText("Plated with MCP.", { timeout: 30_000 });

    await expect(
      window
        .getByRole("article", { name: "You message", exact: true })
        .locator('[data-kind="connector"]'),
    ).toContainText("pantry-tools");

    const turns = server
      .conversationRequests()
      .filter((sent) => lastUserText(sent).includes(prompt));

    expect(turns).toHaveLength(2);
    expect(turns[0]?.tools).toContain(tool);
    expect(turns[0] && lastUserText(turns[0])).toContain(
      '"@pantry-tools" means the connector "pantry-tools"',
    );

    expect(turns[1] && lastToolResult(turns[1])).toContain(`echo:plating secret:${secret}`);

    await desktop.screenshot(test.info().outputPath("mcp-thread.png"));
  }).finally(() => server.close());
});
