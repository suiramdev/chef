/// <reference types="bun-types" />

import { afterAll, beforeAll, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { sliderTickPosition } from "../src/renderer/shared/lib/sound/ticks";

beforeAll(() => GlobalRegistrator.register());

afterAll(() => GlobalRegistrator.unregister());

function slider(attributes: string, focus = true): Element {
  document.body.innerHTML = `<div data-slot="slider"><input type="range" ${attributes} /></div>`;

  const input = document.querySelector("input");

  if (!input) throw new Error("Fixture needs a range input");
  if (focus) input.focus();

  return input;
}

test("a focused slider ticks at its position between min and max", () => {
  expect(sliderTickPosition(slider('aria-valuenow="25" min="0" max="100"'))).toBe(0.25);
  expect(
    sliderTickPosition(slider('aria-valuenow="15" aria-valuemin="10" aria-valuemax="20"')),
  ).toBe(0.5);
});

test("value changes the user isn't driving stay quiet", () => {
  expect(sliderTickPosition(slider('aria-valuenow="25"', false))).toBeNull();
});

test.each([
  ["disabled", 'aria-valuenow="25" disabled'],
  ["aria-disabled", 'aria-valuenow="25" aria-disabled="true"'],
  ["opted out", 'aria-valuenow="25" data-sound="off"'],
  ["no value", ""],
  ["empty range", 'aria-valuenow="5" min="5" max="5"'],
])("a %s slider doesn't tick", (_, attributes) => {
  expect(sliderTickPosition(slider(attributes))).toBeNull();
});

test("only sliders tick", () => {
  document.body.innerHTML = '<button aria-valuenow="3">Go</button>';

  const button = document.querySelector("button");

  button?.focus();

  expect(button && sliderTickPosition(button)).toBeNull();
});
