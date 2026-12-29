/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import type { InstalledPlugin } from "@chef/domain";

import {
  installableHere,
  pluginOffers,
} from "../src/renderer/pages/marketplace/lib/server-plugins";

const pot = (change: Partial<InstalledPlugin> = {}): InstalledPlugin => ({
  id: "pot",
  name: "Pot",
  source: "npm:chef-pot",
  root: "/srv/chef/pot",
  version: "1.0.0",
  enabled: true,
  digest: "0123456789abcdef",
  problem: null,
  ...change,
});

test("only an npm, Git or https source can be offered here, never a file", () => {
  for (const source of [
    "npm:chef-pot",
    "npm:@chef/pot@1.2.3",
    "npm:chef-pot@^1.2",
    "git:github.com/suiramdev/pot@v1",
    "git:git@github.com:suiramdev/pot",
    "git@github.com:suiramdev/pot.git",
    "ssh://git@github.com/suiramdev/pot",
    "https://github.com/suiramdev/pot",
  ])
    expect([source, installableHere(source)]).toEqual([source, true]);

  for (const source of [
    "/srv/chef/pot",
    "~/pot",
    "./pot",
    "file:///srv/pot",
    "npm:file:/srv/pot",
    "npm:/srv/pot",
    "npm:../pot",
    "npm:pot@file:/srv/pot",
    "npm:pot@https://chef.example.com/pot.tgz",
    "npm:--registry=https://chef.example.com",
    "git:/srv/pot",
    "git:file:///srv/pot",
    "git:--upload-pack=touch",
    "http://github.com/suiramdev/pot",
    "https://token@github.com/suiramdev/pot",
    "https://user:token@github.com/suiramdev/pot",
    "C:\\pot",
  ])
    expect([source, installableHere(source)]).toEqual([source, false]);
});

test("a server's plug-in is offered once, unless it is installed here, off, or has no interface", () => {
  const servers = [
    { name: "Kitchen", plugins: [pot(), pot({ id: "lid", digest: null })] },
    { name: "Pantry", plugins: [pot(), pot({ id: "jar", enabled: false })] },
    { name: "Cellar", plugins: [pot({ source: "/srv/chef/pot" })] },
  ];

  expect(pluginOffers(servers, [])).toEqual([{ plugin: pot(), servers: ["Kitchen", "Pantry"] }]);
  expect(pluginOffers(servers, [{ id: "pot" }])).toEqual([]);
});
