/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import { messageContext, type MentionTarget, type Recipient } from "@chef/domain";

import {
  availableRecipient,
  newlyMentioned,
  piRecipient,
} from "../src/renderer/features/select-recipient/model/recipients";
import {
  addressedRecipients,
  pickedRecipient,
} from "../src/renderer/pages/mission/model/recipients";

const dev: Recipient = { type: "bot", botId: "dev" };
const reviewer: Recipient = { type: "bot", botId: "reviewer" };
const bot = (botId: string): MentionTarget => ({ type: "bot", botId });

const context = (targets: ReadonlyArray<MentionTarget>, recipients?: ReadonlyArray<Recipient>) =>
  messageContext(
    {
      mentions: targets.map((target, index) => ({ start: index, end: index + 1, target })),
      recipients,
    },
    [],
  );

describe("newlyMentioned", () => {
  test("the newest added mention wins", () => {
    expect(newlyMentioned([], [dev])).toEqual(dev);
    expect(newlyMentioned([dev], [dev, reviewer])).toEqual(reviewer);
    expect(newlyMentioned([reviewer], [dev, reviewer])).toEqual(dev);
    expect(newlyMentioned([], [dev, reviewer])).toEqual(reviewer);
  });

  test("removing a mention keeps the manual pick", () => {
    expect(newlyMentioned([dev, reviewer], [dev])).toBeUndefined();
    expect(newlyMentioned([dev], [])).toBeUndefined();
  });
});

describe("availableRecipient", () => {
  test("keeps Pi and agents that are available", () => {
    expect(availableRecipient(piRecipient, [])).toEqual(piRecipient);
    expect(availableRecipient(dev, [{ id: "dev" }])).toEqual(dev);
  });

  test("falls back to Pi when the agent isn't available", () => {
    expect(availableRecipient(dev, [{ id: "reviewer" }])).toEqual(piRecipient);
  });
});

describe("sent message recipients", () => {
  test("the label names the picked agent and every mentioned agent", () => {
    expect(addressedRecipients(context([bot("dev"), bot("reviewer")], [reviewer]))).toEqual([
      dev,
      reviewer,
    ]);

    expect(addressedRecipients(context([bot("dev")], [piRecipient]))).toEqual([piRecipient, dev]);
  });

  test("a prompt without agents goes to Pi", () => {
    expect(addressedRecipients(null)).toEqual([piRecipient]);
    expect(addressedRecipients(context([]))).toEqual([piRecipient]);
  });

  test("the picker restores the picked recipient, not the mentions", () => {
    expect(pickedRecipient(context([bot("dev")], [reviewer]))).toEqual(reviewer);
    expect(pickedRecipient(context([bot("dev")]))).toEqual(dev);
    expect(pickedRecipient(null)).toEqual(piRecipient);
  });
});
