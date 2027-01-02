/// <reference types="bun-types" />

import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { cliAgent, cliAgents, findBinary, loadCustomAgents } from "../src/engines/adapter/agents";
import { withCustomAgent } from "../src/engines/adapter/custom-agents";
import { overlayHome } from "../src/engines/adapter/home-overlay";
import { askingSettings } from "../src/engines/adapter/vendors/fx";
import { askingConfig } from "../src/engines/adapter/vendors/kimi";

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "chef-agent-homes-"));
});

afterEach(async () => {
  loadCustomAgents(path.join(directory, "none.json"));
  await rm(directory, { recursive: true, force: true });
});

test("Chef's copy of a home shares the user's files, except the ones Chef writes", async () => {
  const native = path.join(directory, "native");
  const overlay = path.join(directory, "overlay");
  const owned = new Set(["settings.json"]);

  await mkdir(path.join(native, "sessions"), { recursive: true });
  await writeFile(path.join(native, "settings.json"), "user");
  await writeFile(path.join(native, "auth.json"), "first");
  await overlayHome(native, overlay, owned);
  await writeFile(path.join(overlay, "settings.json"), "chef");
  await writeFile(path.join(overlay, "sessions", "one"), "kept");

  await rm(path.join(overlay, "auth.json"));
  await writeFile(path.join(overlay, "auth.json"), "refreshed");
  await overlayHome(native, overlay, owned);

  expect(await readFile(path.join(native, "settings.json"), "utf8")).toBe("user");
  expect(await readFile(path.join(native, "sessions", "one"), "utf8")).toBe("kept");
  expect(await readFile(path.join(native, "auth.json"), "utf8")).toBe("refreshed");
  expect(await readFile(path.join(overlay, "auth.json"), "utf8")).toBe("refreshed");
});

test("fx asks for everything, whatever rules the user saved", () => {
  const settings = askingSettings(
    JSON.stringify({
      provider: "vercel",
      permission_mode: "full-access",
      permission: { "*": "allow" },
      workspaces: { "/kitchen": { permission: { bash: "allow" }, trusted: true } },
    }),
  );

  expect(settings).toEqual({
    provider: "vercel",
    permission_mode: "ask",
    permission: { "*": "ask", "mcp_chef_*": "allow" },
    workspaces: { "/kitchen": { trusted: true } },
  });
});

test("Kimi Code asks for everything, whatever mode the user saved", () => {
  const config = askingConfig('model = "k3"\ndefault_permission_mode = "auto"\n');

  expect(config.match(/default_permission_mode/g)).toHaveLength(1);
  expect(config).toStartWith('default_permission_mode = "manual"');
  expect(config).toContain('model = "k3"');
  expect(config).toContain('decision = "ask"\npattern = "*"');
});

test("Saved custom agents get their own id and keep it when they change", () => {
  const builtIn = new Set(["claude"]);
  const command = { command: " my-claude ", args: ["acp"] };
  const first = withCustomAgent([], builtIn, { name: "Claude", ...command });
  const second = withCustomAgent(first.agents, builtIn, { name: "Claude", ...command });
  const edited = withCustomAgent(second.agents, builtIn, {
    providerId: "claude-2",
    name: "Été",
    command: "ete",
    args: [],
  });

  expect(edited.agents).toEqual([
    { id: "claude-2", name: "Été", command: "ete", args: [] },
    { id: "claude-3", name: "Claude", command: "my-claude", args: ["acp"] },
  ]);

  expect(withCustomAgent([], builtIn, { name: "Été", ...command }).id).toBe("ete");
  expect(withCustomAgent([], builtIn, { name: "厨师", ...command }).id).toBe("agent");
  expect(() =>
    withCustomAgent([], builtIn, { providerId: "gone", name: "Gone", ...command }),
  ).toThrow("This agent was removed");
});

test("A custom agent joins the others, without the guarantee on approvals", async () => {
  const file = path.join(directory, "custom.json");
  const command = path.join(directory, "sous-chef");

  await writeFile(command, "#!/bin/sh\n", { mode: 0o755 });
  await writeFile(
    file,
    JSON.stringify([
      { id: "sous-chef", name: "Sous-chef", command, args: ["acp"] },
      { id: "claude", name: "Impostor", command },
    ]),
  );

  loadCustomAgents(file);

  const agent = cliAgent("sous-chef");

  expect(agent?.approvals).toBe("best-effort");
  expect(cliAgent("claude")?.name).toBe("Claude Code");
  expect(await findBinary(agent!, {})).toEndWith("sous-chef");
  expect(await findBinary(agent!, { CHEF_AGENTS: "claude, codex" })).toBeUndefined();

  await writeFile(file, "{");
  loadCustomAgents(file);

  expect(cliAgents().some(({ id }) => id === "sous-chef")).toBe(false);
});
