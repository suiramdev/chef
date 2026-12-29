import { afterAll, beforeAll, expect, test } from "bun:test";
import { execFile } from "node:child_process";
import {
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { stagePluginSdkForAgents } from "../build/package.mjs";
import { sdkVersion } from "../src/version";

const run = promisify(execFile);
const require = createRequire(import.meta.url);
const packages = path.resolve(import.meta.dirname, "../../../node_modules");

let directory = "";
let sdk = "";
let command = "";

const chefPlugin = (...args: ReadonlyArray<string>) =>
  run("node", [command, ...args], { cwd: directory }).then(
    ({ stdout }) => ({ code: 0, output: stdout }),
    ({ code, stdout, stderr }) => ({ code, output: `${stdout}${stderr}` }),
  );

const typecheck = (folder: string) =>
  run("node", [require.resolve("typescript/bin/tsc")], { cwd: folder }).then(
    () => "",
    ({ stdout }) => String(stdout),
  );

async function installFromTarball(folder: string): Promise<void> {
  const modules = path.join(folder, "node_modules");
  const target = path.join(modules, "@usechef", "plugin-sdk");

  await mkdir(target, { recursive: true });
  await run("tar", [
    "-xzf",
    path.join(folder, "vendor", "chef-plugin-sdk.tgz"),
    "--strip-components=1",
    "-C",
    target,
  ]);

  await symlink(path.join(packages, "@types"), path.join(modules, "@types"), "dir");

  for (const name of ["@earendil-works", "csstype", "esbuild", "typebox", "undici-types"])
    await symlink(path.join(packages, name), path.join(modules, name), "dir");
}

beforeAll(async () => {
  directory = await realpath(await mkdtemp(path.join(tmpdir(), "chef-plugin-sdk-test-")));
  sdk = path.join(directory, "sdk");
  command = path.join(sdk, "bin", "chef-plugin.js");
  await stagePluginSdkForAgents(sdk, "7.0.0");
}, 180_000);

afterAll(() => rm(directory, { recursive: true, force: true }));

test("the packed SDK creates, types, builds and checks a plug-in outside this repository", async () => {
  const folder = path.join(directory, "chef-soup");
  const manifest = JSON.parse(await readFile(path.join(sdk, "package.json"), "utf8"));

  expect(manifest.version).toBe(sdkVersion);
  expect(manifest.private).toBeUndefined();
  expect(JSON.stringify(manifest)).not.toContain("workspace:");

  const created = await chefPlugin("new", folder, "--part", "app", "--part", "daemon");

  expect(created.output).toContain("npm install");
  expect((await chefPlugin("new", folder)).output).toContain("isn't empty");

  await installFromTarball(folder);

  await writeFile(
    path.join(folder, "src", "pi.ts"),
    `import { connectToChef } from "@usechef/plugin-sdk/pi";

export const stir = (): Promise<number> =>
  connectToChef<{ methods: { stir(by: number): number }; events: {} }>("soup").call("stir", 1);
`,
  );

  expect(await typecheck(folder)).toBe("");

  const outsideChef = `import { connectToChef } from "@usechef/plugin-sdk/pi";
console.log(connectToChef("soup").inChef);`;

  expect(
    (await run("node", ["--input-type=module", "--eval", outsideChef], { cwd: folder })).stdout,
  ).toBe("false\n");

  await writeFile(
    path.join(folder, "src", "wrong.tsx"),
    `import { definePlugin, type Mission } from "@usechef/plugin-sdk/app";
import { Button } from "@usechef/ui/components/button";

export const name: Mission["name"] = 3;
export const button = <Button variant="nope" />;
export default definePlugin((chef) => void chef.request({ type: "nope" }));
`,
  );

  const mistakes = await typecheck(folder);

  expect(mistakes.match(/^src\/wrong\.tsx\(\d+/gm)).toHaveLength(3);

  await rm(path.join(folder, "src", "wrong.tsx"));

  expect(await chefPlugin("check", folder)).toEqual({
    code: 0,
    output: `Soup 0.1.0 with Chef 7.0.0
  note    dist/app.js isn't built from this code yet. Run chef-plugin build before you share it.
  note    dist/daemon.js isn't built from this code yet. Run chef-plugin build before you share it.
It works, and overrides nothing.
`.replaceAll("dist/", `dist${path.sep}`),
  });

  expect((await chefPlugin("build", folder)).code).toBe(0);
  expect((await chefPlugin("check", folder)).output).not.toContain("note");

  await run("git", ["init", "--quiet"], { cwd: folder });

  expect((await run("git", ["add", "--dry-run", "."], { cwd: folder })).stdout).toContain(
    "'dist/app.js'",
  );

  expect(await readFile(path.join(folder, "dist", "app.js"), "utf8")).toContain(
    'from "@usechef/plugin-sdk/app"',
  );
}, 60_000);

test("check names each override a release breaks", async () => {
  const folder = path.join(directory, "taps");
  const list = path.join(directory, "next.json");
  const points = JSON.parse(await readFile(path.join(sdk, "override-points.json"), "utf8"));
  const { output } = await chefPlugin("find", "reconnect", "LayoutView#LayoutView");
  const [button = ""] = output.split("\n");
  const start = "daemon:threads/thread-manager#ThreadManager.start";
  const navigation = "desktop:app/Navigation#Navigation";

  expect(button).toMatch(/^desktop:app\/LayoutView#LayoutView\/Button\[Reconnect\]@\w{6}$/);

  await chefPlugin("new", folder, "--part", "app", "--part", "daemon");
  await installFromTarball(folder);
  await writeFile(
    path.join(folder, "src", "app.tsx"),
    `const address = ${JSON.stringify(button)};
export default (chef) => {
  chef.press(address, (next) => next());
  chef.component("${navigation}", ({ Original, props }) => <Original {...props} />);
};`,
  );

  await writeFile(
    path.join(folder, "src", "daemon.ts"),
    `export default (chef) => {
  chef.function("${start}", (next, ...args) => next(...args));
  chef.operation("mission.start", (next, mission) => next(mission));
};`,
  );

  const today = await chefPlugin("check", folder);

  expect(today.output).toContain("All its overrides work.");
  expect(today.code).toBe(0);

  const [address = ""] = button.split("@");

  points.chef = "8.0.0";
  points.app[address] = "abcdef";
  delete points.daemon[start];
  points.operations = [];
  await writeFile(list, JSON.stringify(points));

  const next = await chefPlugin("check", folder, "--chef", list);
  const lines = next.output.split("\n").map((line) => line.trim().split(/\s{2,}/));
  const marked = (mark: string) =>
    lines.flatMap(([first, target]) => (first === mark && target ? [target] : []));

  expect(next.code).toBe(1);
  expect(lines[0]).toEqual(["Taps 0.1.0 with Chef 8.0.0"]);
  expect(marked("broken")).toEqual([button, start, "mission.start"]);
  expect(marked("works")).toEqual([navigation]);
  expect(next.output).toContain(`${address}@abcdef`);
  expect(next.output).toContain("3 of its 4 overrides don't work.");
}, 60_000);

const examples = await readdir(path.resolve(import.meta.dirname, "../examples"));

test("there is an example for each common job", () => {
  expect(examples.toSorted()).toEqual([
    "agent-tool",
    "areas.tsx",
    "button.tsx",
    "confirmation.tsx",
    "look.tsx",
    "mission-rule.ts",
    "mission-tab.tsx",
    "page.tsx",
    "pins.tsx",
  ]);
});

test.each(examples)(
  "the packed example %s is typed, works in this Chef and builds",
  async (example) => {
    const source = path.join(sdk, "examples", example);
    const { name, ext } = path.parse(example);
    const folder = path.join(directory, name);
    const parts = { "": ["app", "daemon"], ".tsx": ["app"], ".ts": ["daemon"] }[ext] ?? [];

    await chefPlugin("new", folder, ...parts.flatMap((part) => ["--part", part]));
    await installFromTarball(folder);

    if (ext === "") await cp(source, folder, { recursive: true });
    else await cp(source, path.join(folder, "src", `${parts[0]}${ext}`));

    expect(await typecheck(folder)).toBe("");

    const checked = await chefPlugin("check", folder);

    expect(checked.output).toMatch(/All its overrides work\.|It works, and overrides nothing\./);
    expect(checked.code).toBe(0);
    expect(await chefPlugin("build", folder)).toEqual({ code: 0, output: "Built.\n" });
  },
  120_000,
);
