/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import { defaultSoundSettings, parseSoundSettings } from "../src/renderer/shared/model/sound";

test("new installs use the Minimal pack at half volume with the Chime update sound", () => {
  expect(parseSoundSettings(null)).toEqual({ pack: "minimal", volume: 0.5, update: "chime" });
});

test("a stored choice is restored", () => {
  expect(
    parseSoundSettings(JSON.stringify({ pack: "silent", volume: 0.2, update: "custom" })),
  ).toEqual({ pack: "silent", volume: 0.2, update: "custom" });

  expect(parseSoundSettings(JSON.stringify({ pack: "retro", volume: 1, update: "off" }))).toEqual({
    pack: "retro",
    volume: 1,
    update: "off",
  });
});

test("settings saved before update sounds existed keep their pack and volume", () => {
  expect(parseSoundSettings(JSON.stringify({ pack: "retro", volume: 0.3 }))).toEqual({
    pack: "retro",
    volume: 0.3,
    update: "chime",
  });
});

test.each([
  ["broken JSON", "{pack:"],
  ["unknown pack", JSON.stringify({ pack: "drums", volume: 0.5 })],
  ["volume above range", JSON.stringify({ pack: "soft", volume: 3 })],
  ["volume below range", JSON.stringify({ pack: "soft", volume: -0.1 })],
  ["volume as text", JSON.stringify({ pack: "soft", volume: "loud" })],
  ["missing volume", JSON.stringify({ pack: "soft" })],
  ["unknown update sound", JSON.stringify({ pack: "soft", volume: 0.5, update: "siren" })],
  ["not an object", JSON.stringify("minimal")],
])("an invalid stored value (%s) falls back to the default", (_, stored) => {
  expect(parseSoundSettings(stored)).toEqual(defaultSoundSettings);
});
