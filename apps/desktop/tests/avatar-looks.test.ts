/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import {
  AgentAvatarId,
  avatarEyes,
  avatarPresetIds,
  avatarShapes,
  type AvatarShape,
} from "@chef/domain";
import { Schema } from "effect";

import { avatarOf, lookOf } from "../src/renderer/shared/lib/avatars/cast";
import { inkOn } from "../src/renderer/shared/lib/avatars/face";

const isAvatar = Schema.is(AgentAvatarId);

test("every shape, eyes and color makes an avatar that reads back the same", () => {
  for (const shape of avatarShapes)
    for (const eyes of avatarEyes)
      for (const color of ["#000000", "#ffffff", "#1d2b53"]) {
        const look = { shape, color, eyes };

        expect(isAvatar(avatarOf(look))).toBe(true);
        expect(lookOf(avatarOf(look))).toEqual(look);
      }
});

test("an avatar from the first set becomes a look of its own once changed", () => {
  for (const preset of avatarPresetIds) {
    const shape: AvatarShape = "pill";
    const changed = avatarOf({ ...lookOf(preset), shape });

    expect(lookOf(changed)).toEqual({ ...lookOf(preset), shape });
  }
});

test("what is not a shape, a color and eyes is not an avatar", () => {
  for (const text of ["dragon", "star-ff0000-round", "circle-red-round", "circle-ff0000-laser"])
    expect(isAvatar(text), text).toBe(false);
});

test("eyes turn light on a color too dark for them", () => {
  expect(inkOn("#1d2b53")).not.toBe(inkOn("#edbe32"));
  expect(inkOn("#000000")).toBe(inkOn("#1d2b53"));

  for (const preset of avatarPresetIds)
    expect(inkOn(lookOf(preset).color), preset).toBe(inkOn("#ffffff"));
});
