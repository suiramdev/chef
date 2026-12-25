/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import { pickHeadline } from "../src/headline";

const morning = [
  "What's for breakfast",
  "What are we cooking this morning",
  "What's brewing this morning",
];

const lunch = [
  "What's on the lunch menu",
  "What are we cooking for lunch",
  "What's the dish of the day",
];

const afternoon = [
  "What are we cooking this afternoon",
  "What's in the oven this afternoon",
  "Time for a little snack",
];

const evening = ["What's for dinner", "What are we cooking tonight", "What's on the menu tonight"];

const night = ["Fancy a midnight snack", "What are we cooking this late", "What's still simmering"];

test.each([
  ["05:00", 5, 0, morning],
  ["10:59", 10, 59, morning],
  ["11:00", 11, 0, lunch],
  ["13:59", 13, 59, lunch],
  ["14:00", 14, 0, afternoon],
  ["17:59", 17, 59, afternoon],
  ["18:00", 18, 0, evening],
  ["21:59", 21, 59, evening],
  ["22:00", 22, 0, night],
  ["00:00", 0, 0, night],
  ["04:59", 4, 59, night],
])("at %s local time the headline comes from that part of the day", (_, hour, minute, phrases) => {
  const now = new Date(2026, 5, 15, hour, minute);

  expect([0, 0.34, 0.67].map((random) => pickHeadline(now, random))).toEqual(phrases);
  expect([0.33, 0.66, 0.999].map((random) => pickHeadline(now, random))).toEqual(phrases);
});
