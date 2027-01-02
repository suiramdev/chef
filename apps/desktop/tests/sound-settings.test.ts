/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import {
  defaultSoundSettings,
  parseSoundSettings,
  type SoundSettings,
} from "../src/renderer/shared/model/sound";

test("new installs have no sound pack and keep the Chime update sound", () => {
  expect(parseSoundSettings(null)).toEqual({
    pack: "silent",
    volume: 0.5,
    update: "chime",
    typing: false,
  });
});

test("a stored choice is restored", () => {
  expect(
    parseSoundSettings(
      JSON.stringify({ pack: "silent", volume: 0.2, update: "custom", typing: true }),
    ),
  ).toEqual({ pack: "silent", volume: 0.2, update: "custom", typing: true });

  expect(parseSoundSettings(JSON.stringify({ pack: "retro", volume: 1, update: "off" }))).toEqual({
    pack: "retro",
    volume: 1,
    update: "off",
    typing: false,
  });
});

test("settings saved before update sounds existed keep their pack and volume", () => {
  expect(parseSoundSettings(JSON.stringify({ pack: "retro", volume: 0.3 }))).toEqual({
    pack: "retro",
    volume: 0.3,
    update: "chime",
    typing: false,
  });
});

test.each<[string, SoundSettings["pack"]]>([
  ["minimal", "glass"],
  ["soft", "felt"],
  ["crisp", "synth"],
  ["core", "glass"],
  ["mechanical", "paper"],
  ["organic", "brass"],
  ["playful", "drop"],
])("the retired %s pack becomes %s and keeps the other settings", (retired, pack) => {
  const stored = JSON.stringify({ pack: retired, volume: 0.2, update: "bell" });

  expect(parseSoundSettings(stored)).toEqual({
    pack,
    volume: 0.2,
    update: "bell",
    typing: false,
  });
});

test.each([
  ["broken JSON", "{pack:"],
  ["unknown pack", JSON.stringify({ pack: "drums", volume: 0.5 })],
  ["volume above range", JSON.stringify({ pack: "felt", volume: 3 })],
  ["volume below range", JSON.stringify({ pack: "felt", volume: -0.1 })],
  ["volume as text", JSON.stringify({ pack: "felt", volume: "loud" })],
  ["missing volume", JSON.stringify({ pack: "felt" })],
  ["unknown update sound", JSON.stringify({ pack: "felt", volume: 0.5, update: "siren" })],
  ["not an object", JSON.stringify("minimal")],
])("an invalid stored value (%s) falls back to the default", (_, stored) => {
  expect(parseSoundSettings(stored)).toEqual(defaultSoundSettings);
});
