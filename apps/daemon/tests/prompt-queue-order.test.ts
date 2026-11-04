/// <reference types="bun-types" />

import { beforeEach, describe, expect, test } from "bun:test";

import type { SendMessageCommand } from "@chef/protocol";

import { PromptQueue } from "../src/threads/PromptQueue";

const missionId = "8f3ce2fe-453e-4143-b597-df43d67cc958";

const command = (prompt: string): SendMessageCommand => ({
  type: "send-message",
  missionId,
  prompt,
  model: null,
  effort: null,
  fastMode: false,
  approvalMode: "auto",
  context: { mentions: [], attachmentIds: [] },
});

describe("queued prompt order", () => {
  let queue: PromptQueue;
  const prompts = () => queue.view()[0]?.prompts.map((queued) => queued.prompt) ?? [];
  const idOf = (prompt: string) =>
    queue.view()[0]!.prompts.find((queued) => queued.prompt === prompt)!.id;

  beforeEach(() => {
    queue = new PromptQueue();

    for (const prompt of ["first", "second", "third"]) queue.add(command(prompt));
  });

  test("moving the last message to the top makes it the next one sent", () => {
    expect(queue.move(missionId, idOf("third"), 0)).toBe("moved");
    expect(prompts()).toEqual(["third", "first", "second"]);
    expect(queue.next(missionId)?.command.prompt).toBe("third");
    expect(queue.next(missionId)?.command.prompt).toBe("first");
  });

  test("moves a message to the bottom and clamps past the end", () => {
    expect(queue.move(missionId, idOf("first"), 2)).toBe("moved");
    expect(prompts()).toEqual(["second", "third", "first"]);

    expect(queue.move(missionId, idOf("second"), 99)).toBe("moved");
    expect(prompts()).toEqual(["third", "first", "second"]);
  });

  test("moving a message to its own position changes nothing", () => {
    expect(queue.move(missionId, idOf("second"), 1)).toBe("unchanged");
    expect(prompts()).toEqual(["first", "second", "third"]);
  });

  test("an unknown or already sent message is reported as missing", () => {
    expect(queue.move(missionId, "00000000-0000-4000-8000-000000000000", 0)).toBe("missing");
    expect(queue.move("00000000-0000-4000-8000-000000000001", idOf("first"), 0)).toBe("missing");

    const sent = queue.next(missionId)!;

    expect(queue.move(missionId, sent.id, 1)).toBe("missing");
    expect(prompts()).toEqual(["second", "third"]);
  });
});
