/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import {
  AgentAvatarId,
  avatarAccessories,
  avatarEyes,
  avatarPresetIds,
  avatarShapes,
} from "@chef/domain";
import { Schema } from "effect";

import { avatarOf, lookOf, palette, randomAvatar } from "../src/cast";
import { contrast, inkOn, toneOf } from "../src/tone";

const isAvatar = Schema.is(AgentAvatarId);
const colors = ["#000000", "#ffffff", "#1d2b53", ...palette.map(({ color }) => color)];

test("every color and accessory makes an avatar that reads back the same", () => {
  for (const accessory of avatarAccessories)
    for (const color of colors) {
      const look = { color, accessory };

      expect(isAvatar(avatarOf(look))).toBe(true);
      expect(lookOf(avatarOf(look))).toEqual(look);
    }
});

test("an avatar saved as a shape with eyes keeps its color and gets an accessory", () => {
  for (const shape of avatarShapes)
    for (const eyes of avatarEyes) {
      const id = `${shape}-1d2b53-${eyes}` as const;

      expect(isAvatar(id)).toBe(true);
      expect(lookOf(id).color).toBe("#1d2b53");
      expect(lookOf(id).accessory).not.toBe("none");
    }
});

test("an avatar from the first set becomes a look of its own once changed", () => {
  for (const preset of avatarPresetIds) {
    const look = { ...lookOf(preset), accessory: "bow" } as const;

    expect(lookOf(avatarOf(look))).toEqual(look);
  }
});

test("what is not a color and an accessory is not an avatar", () => {
  for (const text of ["dragon", "star-ff0000-round", "toque-red-crown", "toque-ff0000-laser"])
    expect(isAvatar(text), text).toBe(false);
});

test("a random avatar takes the color and accessory no other agent has", () => {
  const worn = avatarAccessories.filter((name) => name !== "none" && name !== "leaf");
  const taken = palette
    .slice(1)
    .map(({ color }, index) => avatarOf({ color, accessory: worn[index % worn.length]! }));

  expect(randomAvatar(taken)).toBe(avatarOf({ color: palette[0]!.color, accessory: "leaf" }));
  expect(randomAvatar([], randomAvatar(taken))).not.toBe(randomAvatar(taken));
});

test("eyes stand out on every color", () => {
  for (const color of colors)
    expect(contrast(inkOn(color), toneOf(color).middle), color).toBeGreaterThan(2.2);
});
