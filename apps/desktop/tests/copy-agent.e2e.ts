import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { type Bot, botAvatar } from "@chef/domain";
import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { withPiDesktop } from "./pi-fixture";
import { remoteProject, type Server, standaloneServer } from "./server-fixture";

const screenshots = process.env.CHEF_E2E_SCREENSHOT_DIR;

type Ask = (command: Command) => Promise<Reply>;

async function snapshotOf(ask: Ask) {
  const reply = await ask({ type: "snapshot" });

  if (reply.type !== "snapshot") throw new Error(`Expected a snapshot: ${reply.type}`);

  return reply.snapshot;
}

async function agentNamed(ask: Ask, name: string): Promise<Bot> {
  const found = (await snapshotOf(ask)).bots.find((bot) => bot.name === name);

  if (!found) throw new Error(`Expected an agent named ${name}`);

  return found;
}

async function memoryOf(ask: Ask, botId: string) {
  const reply = await ask({ type: "agent-memory", botId });

  if (reply.type !== "agent-memory") throw new Error(`Expected memory files: ${reply.type}`);

  return reply.files.map(({ name, content }) => ({ name, content }));
}

async function addServer(window: Page, server: Server, name: string) {
  const { code, url } = await server.pair();

  await window.evaluate((input) => globalThis.window.chef.addServer(input), {
    address: url,
    code,
    name,
  });
}

const agent = {
  type: "create-bot",
  name: "Dev",
  title: "Software developer",
  description: "Fixes bugs.",
  instructions: "Keep changes small.\n\n- Never push on Fridays.",
  harnessId: "pi",
  approvalMode: "ask",
  availability: { type: "everywhere" },
} as const;

const memory = [
  { name: "2025-01-31-release-owner.md", content: "Ana owns releases.\n" },
  { name: "2025-02-01-staging.md", content: "Staging is on port 4000.\n" },
];

test("an agent is copied to a server and back, with its instructions and memory", async () => {
  test.setTimeout(240_000);

  await withPiDesktop(async (desktop, pi) => {
    const kitchenDirectory = path.join(desktop.directory, "kitchen");
    const kitchen = await standaloneServer(kitchenDirectory, pi.server);
    const attic = await standaloneServer(path.join(desktop.directory, "attic"), pi.server);
    const capture = async (name: string) => {
      if (screenshots) await desktop.screenshot(path.join(screenshots, `${name}.png`));
    };

    const use = async () => {
      await Promise.all([kitchen.start(), attic.start()]);
      const larder = await remoteProject(kitchen, kitchenDirectory, "Larder");

      await kitchen.request({ ...agent, instructions: "The one already here." });
      await attic.request({ ...agent, name: "Porter" });
      const { window } = await pi.launch();
      const local: Ask = (command) =>
        window.evaluate((input) => globalThis.window.chef.request(input), command);

      await window.emulateMedia({ reducedMotion: "reduce" });
      await desktop.resize(1280, 800);

      const created = await local({
        ...agent,
        model: "elsewhere/large",
        skills: { type: "selected", names: ["deploy"] },
        mcpServers: ["linear"],
      });

      if (created.type !== "bot") throw new Error(`Expected an agent: ${JSON.stringify(created)}`);
      const folder = path.join(desktop.dataDirectory, "agent-chats", created.bot.id, "memory");

      await mkdir(folder, { recursive: true });

      for (const { name, content } of memory) await writeFile(path.join(folder, name), content);

      const sidebar = window.getByRole("link", { name: "Dev, Software developer", exact: true });
      const item = window.getByRole("menuitem", { name: /^Copy to a server…/ });

      await window.getByRole("button", { name: "Agents", exact: true }).click();
      await sidebar.click({ button: "right" });

      await expect(item).toHaveAttribute("aria-disabled", "true");
      await expect(item).toContainText("No other server is connected.");

      await capture("copy-unavailable");
      await window.keyboard.press("Escape");

      await addServer(window, kitchen, "Kitchen");
      await addServer(window, attic, "Attic");

      const kitchenDev = window.getByRole("link", {
        name: "Dev on Kitchen, Software developer",
        exact: true,
      });

      await expect(kitchenDev).toBeVisible();
      await expect(window.getByRole("link", { name: /^Porter on Attic/ })).toBeVisible();

      await attic.stop();
      await sidebar.click({ button: "right" });
      await item.click();

      const dialog = window.getByRole("dialog", { name: "Copy Dev to a server", exact: true });
      const target = dialog.getByRole("combobox", { name: "Copy to", exact: true });

      await expect(target).toHaveText("Kitchen");

      await target.click();

      await expect(window.getByRole("option", { name: "Attic Offline" })).toHaveAttribute(
        "aria-disabled",
        "true",
        { timeout: 20_000 },
      );

      await window.keyboard.press("Escape");

      const missing = dialog.getByRole("list", { name: "Missing on Kitchen", exact: true });

      await expect(missing).toContainText("Model: elsewhere/large");
      await expect(missing).toContainText("Skills: deploy");
      await expect(missing).toContainText("Connectors: linear");
      await expect(dialog).toContainText("2 memory files");

      const name = dialog.getByRole("textbox", { name: "Name", exact: true });

      await expect(dialog).toContainText("Kitchen already has an agent named Dev.");

      await capture("copy-dialog");
      await dialog.getByRole("button", { name: "Copy agent", exact: true }).click();

      await expect(name).toBeFocused();
      expect((await snapshotOf(kitchen.request)).bots.map((bot) => bot.name)).toEqual(["Dev"]);

      await name.fill("Sous");
      await dialog.getByRole("button", { name: "Projects on Kitchen", exact: true }).click();
      await dialog.getByRole("checkbox", { name: "Larder", exact: true }).click();
      await dialog.getByRole("button", { name: "Copy agent", exact: true }).click();

      const copied = window.getByRole("dialog", { name: "Sous is on Kitchen", exact: true });

      await expect(copied).toBeVisible();

      await capture("copy-done");

      const sous = await agentNamed(kitchen.request, "Sous");

      expect(sous).toMatchObject({
        title: agent.title,
        description: agent.description,
        instructions: agent.instructions,
        avatar: botAvatar(await agentNamed(local, "Dev")),
        approvalMode: "ask",
        model: null,
        agentAccountId: null,
        skills: { type: "none" },
        mcpServers: [],
        availability: { type: "outside-projects" },
      });

      expect(await memoryOf(kitchen.request, sous.id)).toEqual(memory);
      expect((await agentNamed(kitchen.request, "Dev")).instructions).toBe("The one already here.");

      const there = await snapshotOf(kitchen.request);

      expect(there.missions).toEqual([]);
      expect(there.threads).toEqual([]);
      expect(there.projects.map((project) => project.id)).toEqual([larder]);

      await copied.getByRole("button", { name: "Archive original", exact: true }).click();

      await expect(sidebar).toHaveCount(0);

      await window.getByRole("button", { name: "Undo", exact: true }).click();
      await copied.getByRole("button", { name: "Open Sous", exact: true }).click();

      await expect(window).toHaveURL(new RegExp(`/agents/[0-9a-f]{8}~${sous.id}$`));
      await expect(sidebar).toBeVisible();

      const composer = window.getByRole("form", { name: "Message Sous", exact: true });

      await composer.getByRole("combobox", { name: "Message", exact: true }).fill("Hello there.");
      await composer.getByRole("button", { name: "Send message", exact: true }).click();

      await expect(
        window.getByRole("status").filter({ hasText: /^Response complete$/, visible: true }),
      ).toBeVisible();

      expect((await snapshotOf(kitchen.request)).threads.map((thread) => thread.botId)).toEqual([
        sous.id,
      ]);

      await capture("agent-on-kitchen");
      await window
        .getByRole("link", { name: "Sous on Kitchen, Software developer", exact: true })
        .click({ button: "right" });

      await item.click();
      const back = window.getByRole("dialog", { name: "Copy Sous to a server", exact: true });

      await expect(back.getByRole("combobox", { name: "Copy to", exact: true })).toHaveText(
        "This computer",
      );

      await back.getByRole("button", { name: "Copy agent", exact: true }).click();

      await expect(
        window.getByRole("dialog", { name: "Sous is on This computer", exact: true }),
      ).toBeVisible();

      const home = await agentNamed(local, "Sous");

      expect(home.instructions).toBe(agent.instructions);
      expect(await memoryOf(local, home.id)).toEqual(memory);
    };

    await use().finally(() => Promise.all([kitchen.stop(), attic.stop()]));
  });
});
