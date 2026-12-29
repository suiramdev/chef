import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const oxlint = path.join(root, "node_modules/.bin/oxlint");

const lint = (source) => {
  const directory = mkdtempSync(path.join(tmpdir(), "chef-stories-"));

  try {
    writeFileSync(path.join(directory, "sample.stories.tsx"), source);
    writeFileSync(
      path.join(directory, "oxlint.json"),
      JSON.stringify({
        jsPlugins: [
          { name: "chef-stories", specifier: path.join(import.meta.dirname, "story-mocks.mjs") },
        ],
        rules: { "chef-stories/no-mocks": "error" },
        categories: { correctness: "off" },
      }),
    );

    const run = spawnSync(oxlint, ["-c", "oxlint.json", "-f", "unix", "sample.stories.tsx"], {
      cwd: directory,
      encoding: "utf8",
    });

    if (run.status !== 0 && !run.stdout.includes("problem"))
      throw new Error(`oxlint didn't run: ${run.stdout}${run.stderr}`);

    return run.stdout.split("\n").filter((line) => line.includes("no-mocks")).length;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
};

const refused = {
  "a mocking package": `import { http } from "msw";`,
  "a mocked module": `sb.mock(import("../src/api.ts"));`,
  "a vitest mock": `vi.mock("../src/api.ts");`,
  "a spy": `import { spyOn } from "storybook/test";`,
  "a mocked result": `import { fn } from "storybook/test"; export const load = fn().mockResolvedValue("x");`,
  "an implementation in fn": `import { fn } from "storybook/test"; export const load = fn(() => "x");`,
  "Chef's records": `import type { Mission } from "@chef/domain";`,
  "Chef's protocol": `import { Snapshot } from "@chef/protocol";`,
  "the desktop connection": `import { DesktopStateContext } from "../../src/renderer/shared/api";`,
  "a fixture file": `import { rows } from "./fixtures";`,
  "a name that says mock": `const mockUser = "Ada";`,
  "a name that says fake": `function makeFakeUser() {}`,
  "a record with an id": `const mission = { id: "m1", name: "Fix sign-in" };`,
  "a record with a foreign id": `const row = { missionId: "m1" };`,
  "a record with a date": `const row = { name: "Fix", createdAt: "2026-01-01" };`,
  "a record in args": `export const Story = { args: { mission: { id: "m1" } } };`,
  "a list of objects": `const rows = [{ name: "Ada" }];`,
  "a typed list of objects": `const rows = [{ name: "Ada" } satisfies Row];`,
  "a list of objects in args": `export const Story = { args: { rows: [{ name: "Ada" }] } };`,
  "a list of objects in JSX": `export const Story = { render: () => <List rows={[{ name: "Ada" }]} /> };`,
  "a computed record": `const rows = Array.from({ length: 3 }, (_, index) => ({ id: index }));`,
  "a filled store": `useStore.setState({ open: true });`,
  "a filled cache": `client.setQueryData("missions", "x");`,
  "a replaced global": `window.chef = "x";`,
  "a redefined global": `Object.defineProperty(navigator, "platform", { value: "Mac" });`,
};

for (const [name, source] of Object.entries(refused))
  test(`refuses ${name}`, () => expect(lint(source)).toBeGreaterThan(0));

const accepted = {
  "plain props": `const meta = { title: "Row", component: Row, args: { id: "row", title: "Fix sign-in", busy: true } }; export default meta;`,
  "a callback": `import { fn } from "storybook/test"; export const Story = { args: { onOpen: fn() } };`,
  "composed children": `export const Story = { render: () => <List><Row title="Ada" /><Row title="Grace" /></List> };`,
  "a React Native style": `const row = <View style={[styles.row, { padding: 8 }]} />;`,
  "a list of words": `const sizes = ["small", "large"]; const meta = { argTypes: { size: { options: sizes } } };`,
  "expected calls": `expect(onChange).toHaveBeenCalledWith([{ id: "a" }]); await expect(onChange).not.toHaveBeenCalledWith({ id: "a" });`,
  "a word that contains mock": `import { hammock } from "./hammock"; const smock = hammock;`,
};

for (const [name, source] of Object.entries(accepted))
  test(`accepts ${name}`, () => expect(lint(source)).toBe(0));
