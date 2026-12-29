/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import type {
  InstalledPlugin,
  PiExtensionCatalog,
  PiExtensionEntry,
  PiPackage,
} from "@chef/domain";

import {
  accessNote,
  partRow,
  partsOf,
  pluginPill,
  pluginProblem,
  removalText,
  safeModeText,
  unlistedPlugins,
} from "../src/marketplace/plugin-state";

const pot = (change: Partial<InstalledPlugin> = {}): InstalledPlugin => ({
  id: "pot",
  name: "Pot",
  source: "npm:chef-pot",
  root: "/plugins/pot",
  version: "1.0.0",
  enabled: true,
  digest: "abc",
  problem: null,
  daemon: { running: true, problem: null, overrides: [] },
  ...change,
});

const pkg = (source: string, local = false): PiPackage => ({
  source,
  local,
  version: "1.0.0",
  pinned: false,
  updateAvailable: false,
});

const extension = (enabled: boolean): PiExtensionEntry => ({
  name: "stir",
  path: "/plugins/pot/stir.ts",
  source: "npm:chef-pot",
  enabled,
});

const catalog = (change: Partial<PiExtensionCatalog>): PiExtensionCatalog => ({
  directory: "/extensions",
  agentDirectory: "/pi",
  extensions: [],
  packages: [],
  updatesCheckedAt: null,
  ...change,
});

const listed = {
  slug: "pot",
  summary: "Stirs",
  description: "",
  license: "MIT",
  author: "Chef",
  source: "npm:chef-pot",
};

const failed = { running: false, problem: "Its daemon part didn't start. Boom", overrides: [] };
const stopped = { running: false, problem: null, overrides: [] };
const running = { allOff: false };

test("plug-ins without a package are listed next to the packages the Marketplace doesn’t have", () => {
  const analytics = pot({ id: "analytics", source: "bundled:analytics", bundled: true });
  const rows = unlistedPlugins(
    catalog({
      packages: [pkg("npm:chef-pot"), pkg("/work/chef-pot", true), pkg("npm:plain-pi")],
      plugins: [analytics, pot(), pot({ id: "local", source: "/work/chef-pot" })],
    }),
    [listed],
  );

  expect(rows.map(({ id, plugin }) => [id, plugin?.id])).toEqual([
    ["package:/work/chef-pot", "local"],
    ["package:npm:plain-pi", undefined],
    ["plugin:analytics", "analytics"],
  ]);
});

test("a server that doesn’t know Chef plug-ins lists its packages only", () => {
  expect(unlistedPlugins(catalog({ packages: [pkg("npm:plain-pi")] }), [listed])).toEqual([
    { id: "package:npm:plain-pi", plugin: null, pkg: pkg("npm:plain-pi") },
  ]);

  expect(unlistedPlugins(undefined, [listed])).toEqual([]);
});

test("a problem shows only when the plug-in should be running", () => {
  expect(pluginProblem(pot(), false)).toBeNull();
  expect(pluginProblem(pot({ daemon: failed }), false)).toBe(failed.problem);
  expect(pluginProblem(pot({ daemon: stopped }), false)).toBe("It isn’t running.");
  expect(pluginProblem(pot({ daemon: stopped, enabled: false }), false)).toBeNull();
  expect(pluginProblem(pot({ daemon: stopped }), true)).toBeNull();
  expect(pluginProblem(pot({ daemon: stopped, newParts: ["daemon"] }), false)).toBeNull();
  expect(pluginProblem(pot({ daemon: undefined }), false)).toBeNull();
  expect(pluginProblem(pot({ enabled: false, problem: "Its folder is gone." }), false)).toBe(
    "Its folder is gone.",
  );
});

test("a new version that didn’t start is a problem while the previous one runs", () => {
  const kept = pot({ daemon: { ...failed, running: true } });

  expect(pluginProblem(kept, false)).toBe(failed.problem);
});

test("the list says what needs attention first", () => {
  const label = (plugin: InstalledPlugin | null, allOff = false, updateAvailable = false) =>
    pluginPill(plugin, { allOff, updateAvailable }).label;

  expect(label(null)).toBe("Added");
  expect(label(pot())).toBe("Added");
  expect(label(pot({ bundled: true }))).toBe("Built-in");
  expect(label(pot({ bundled: true, enabled: false }))).toBe("Off");
  expect(label(pot(), true)).toBe("Off");
  expect(label(pot({ daemon: undefined }), true)).toBe("Added");
  expect(label(pot({ newParts: ["daemon"] }))).toBe("New part");
  expect(label(pot({ enabled: false }), false, true)).toBe("Update");
  expect(label(pot({ daemon: failed }), false, true)).toBe("Problem");
});

test("parts come from the server, and from the Marketplace when the server can’t read them", () => {
  expect(partsOf(pot(), [extension(true)])).toEqual(["daemon", "pi", "app"]);
  expect(partsOf(pot({ digest: null }), [], ["app"])).toEqual(["daemon"]);
  expect(partsOf(pot({ digest: null, newParts: ["app"] }), [])).toEqual(["daemon", "app"]);

  const unread = pot({ digest: null, daemon: undefined, problem: "Chef can't read it." });

  expect(partsOf(unread, [])).toEqual([]);
  expect(partsOf(unread, [], ["app", "daemon"])).toEqual(["daemon", "app"]);
});

test("each part says whether it works on the phone", () => {
  const value = (
    part: "app" | "daemon" | "pi",
    plugin: InstalledPlugin,
    { allOff } = running,
    extensions = [extension(true)],
  ) => partRow(part, { plugin, extensions, allOff, server: "Kitchen" }).value;

  expect(value("app", pot())).toBe("Desktop only");
  expect(value("daemon", pot())).toBe("Works here");
  expect(value("daemon", pot({ daemon: failed }))).toBe("Not running");
  expect(value("daemon", pot({ enabled: false, daemon: stopped }))).toBe("Off");
  expect(value("daemon", pot({ newParts: ["daemon"], daemon: stopped }))).toBe("Off");
  expect(value("daemon", pot({ daemon: stopped }), { allOff: true })).toBe("Off");
  expect(value("pi", pot())).toBe("Works here");
  expect(value("pi", pot(), running, [extension(false)])).toBe("Off");
});

test("a daemon part says how many of its changes this version of Chef leaves out", () => {
  const daemon = {
    ...stopped,
    running: true,
    overrides: [
      { address: "mission.start", status: "on" },
      { address: "daemon:gone#gone", status: "missing" },
    ],
  } as const;

  expect(
    partRow("daemon", { plugin: pot({ daemon }), extensions: [], allOff: false, server: "Kitchen" })
      .detail,
  ).toBe("Runs on Kitchen. 1 of its changes is off in this version of Chef.");
});

test("notes only promise a new conversation to Pi extensions", () => {
  expect(accessNote(["daemon"])).not.toContain("New conversations");
  expect(accessNote(["pi"])).not.toContain("local service");
  expect(removalText(pot({ hasData: true }), [])).toBe(
    "Its local service part stops at once. Its interface goes away from the desktop app. The server keeps the data it saved; to delete it too, remove it from the desktop app.",
  );

  expect(removalText(null, [extension(true)])).toBe("New conversations won’t load it.");
});

test("safe mode names the plug-in that was starting", () => {
  expect(safeModeText({ reason: "failed-start", plugin: "pot" }, "Kitchen")).toContain("“pot”");
  expect(safeModeText({ reason: "failed-start", plugin: null }, "Kitchen")).not.toContain("“");
  expect(safeModeText({ reason: "requested", plugin: null }, "Kitchen")).toContain("safe mode");
});
