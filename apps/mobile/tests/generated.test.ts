/// <reference types="bun-types" />

import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { buildIcons, iconsFile } from "../tooling/build-icons.mjs";
import { buildTheme, themeFile } from "../tooling/build-theme.mjs";

const plain = (code: string) => code.replaceAll(/[\s"',]/g, "");

test("the phone's colors are the ones in packages/ui (else run `bun run theme`)", () => {
  expect(plain(readFileSync(themeFile, "utf8"))).toBe(plain(buildTheme()));
});

test("the phone ships exactly the icons it uses (else run `bun run icons`)", () => {
  expect(plain(readFileSync(iconsFile, "utf8"))).toBe(plain(buildIcons()));
});
