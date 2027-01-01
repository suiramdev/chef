/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import { ownerChangeParts } from "../src/owner-change";

type Change = Parameters<typeof ownerChangeParts>[0];

const lead = { botId: "lead", name: "Lead" };
const dev = { botId: "dev", name: "Dev" };
const user: Change["author"] = { type: "person", personId: null, name: null };

const line = (author: Change["author"], from: Change["from"], to: Change["to"]) => {
  const { lead: start, trail } = ownerChangeParts({ author, from, to });

  return `${start} this mission${trail}`;
};

test("an owner change names the agents involved", () => {
  expect(line(user, lead, dev)).toBe("You handed this mission to Dev");
  expect(line({ type: "bot", ...lead }, lead, dev)).toBe("Lead handed this mission to Dev");
  expect(line({ type: "bot", ...dev }, lead, dev)).toBe("Dev took over this mission from Lead");
});

test("an owner change from or to no agent reads without a name for it", () => {
  expect(line({ type: "assistant" }, null, dev)).toBe("Handed this mission to Dev");
  expect(line(user, dev, null)).toBe("You took back this mission from Dev");
  expect(line({ type: "bot", ...dev }, dev, null)).toBe("Dev handed back this mission");
});
