import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import path from "node:path";

import setup from "../examples/agent-tool/src/daemon";
import type { AgentTool } from "../src/daemon";

type Chef = Parameters<typeof setup>[0];

const example = path.resolve(import.meta.dirname, "../examples/agent-tool");

test("the agent-tool example gives agents tools that share its saved data, and a skill", async () => {
  const values = new Map<string, string>();
  const tools = new Map<string, AgentTool>();
  const folders: string[] = [];
  const events: string[] = [];
  const unused = (): never => {
    throw new Error("The example doesn't use this call.");
  };

  const chef: Chef = {
    pluginId: "decisions",
    signal: new AbortController().signal,
    storage: {
      get: async (key) => {
        const saved = values.get(key);

        return saved === undefined ? undefined : JSON.parse(saved);
      },
      set: async (key, value) => void values.set(key, JSON.stringify(value)),
      delete: async (key) => void values.delete(key),
      keys: async () => [...values.keys()],
    },
    secrets: { get: unused, set: unused, delete: unused },
    missions: unused,
    projects: unused,
    agents: unused,
    operation: unused,
    function: unused,
    background: unused,
    onDispose: unused,
    method: () => undefined,
    tool: (tool) => void tools.set(tool.name, tool),
    skills: (folder) => void folders.push(String(folder)),
    emit: (name) => void events.push(name),
  };

  await setup(chef);

  const run = async (name: string, input: object) =>
    tools.get(name)?.run(input, { signal: new AbortController().signal });

  expect(await run("list_decisions", {})).toBe("No decisions yet.");

  await Promise.all([
    run("record_decision", { text: "Use pnpm", reason: "Workspaces" }),
    run("record_decision", { text: "Use tabs", reason: "Width" }),
  ]);

  expect(await run("list_decisions", {})).toBe("- Use pnpm (Workspaces)\n- Use tabs (Width)");
  expect(events).toEqual(["recorded", "recorded"]);
  await expect(run("record_decision", { text: " " })).rejects.toThrow("in one sentence");

  expect(
    folders.map((folder) =>
      existsSync(path.resolve(example, "dist", folder, "decision-log/SKILL.md")),
    ),
  ).toEqual([true]);
});
