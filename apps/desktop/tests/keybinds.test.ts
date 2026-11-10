/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import {
  clickShortcutLabel,
  matchesClickShortcut,
  normalizeShortcut,
  parseKeybinds,
} from "../src/renderer/shared/model/keybinds";

const click = (held: Partial<Record<"ctrlKey" | "altKey" | "shiftKey" | "metaKey", boolean>>) => ({
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...held,
});

test("new installs archive without confirmation on Ctrl+click", () => {
  expect(parseKeybinds(null)).toEqual({ quickArchive: ["ctrl"] });
});

test("a recorded combination is restored in a stable order; invalid ones fall back to Ctrl", () => {
  expect(parseKeybinds(JSON.stringify({ quickArchive: ["shift", "alt"] }))).toEqual({
    quickArchive: ["alt", "shift"],
  });

  expect(parseKeybinds(JSON.stringify({ quickArchive: [] }))).toEqual({ quickArchive: ["ctrl"] });
  expect(parseKeybinds(JSON.stringify({ quickArchive: ["hyper"] }))).toEqual({
    quickArchive: ["ctrl"],
  });

  expect(parseKeybinds("not json")).toEqual({ quickArchive: ["ctrl"] });
});

test("only the exact recorded combination counts as the alternate click", () => {
  expect(matchesClickShortcut(click({ ctrlKey: true }), ["ctrl"])).toBe(true);
  expect(matchesClickShortcut(click({}), ["ctrl"])).toBe(false);
  expect(matchesClickShortcut(click({ ctrlKey: true, shiftKey: true }), ["ctrl"])).toBe(false);
  expect(matchesClickShortcut(click({ ctrlKey: true, shiftKey: true }), ["ctrl", "shift"])).toBe(
    true,
  );
});

test("shortcuts read as their keys followed by Click", () => {
  expect(normalizeShortcut([])).toBeUndefined();
  expect(clickShortcutLabel(["alt", "shift"], false)).toBe("Alt + Shift + Click");
  expect(clickShortcutLabel(["meta"], true)).toBe("⌘ Command + Click");
});
