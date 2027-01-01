import { expect, test } from "bun:test";

import { isPluginPackageSource, npmPageSource } from "@chef/domain";

import { packageName } from "../src/plugin-package-name";

test("only a folder's path may contain a space", () => {
  for (const source of [
    "/Users/ada/My plug-ins/board",
    "~/My plug-ins/board",
    "C:\\Users\\Ada\\My plug-ins\\board",
    "npm:chef-board@1.0.0",
    "https://example.com/chef-board.git",
  ])
    expect(isPluginPackageSource(source)).toBe(true);

  for (const source of ["", "npm:chef board", "https://example.com/chef board", "my board"])
    expect(isPluginPackageSource(source)).toBe(false);
});

test("the link of a package's page on npmjs.com is an npm source", () => {
  for (const [link, source, name] of [
    ["https://www.npmjs.com/package/chef-board", "npm:chef-board", "chef-board"],
    ["https://npmjs.com/package/chef-board/?activeTab=versions", "npm:chef-board", "chef-board"],
    ["https://www.npmjs.com/package/@ada/board#readme", "npm:@ada/board", "board"],
    ["https://www.npmjs.com/package/%40ada/board", "npm:@ada/board", "board"],
    ["https://www.npmjs.com/package/@ada/board/v/1.2.3", "npm:@ada/board@1.2.3", "board"],
  ] as const)
    expect([npmPageSource(link), packageName(link)]).toEqual([source, name]);

  for (const link of [
    "https://www.npmjs.com/~ada",
    "https://github.com/ada/chef-board",
    "https://npmjs.com.example.com/package/chef-board",
    "npm:chef-board",
  ])
    expect(npmPageSource(link)).toBeUndefined();
});
