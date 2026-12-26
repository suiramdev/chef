/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import { idHere, idThere, qualify, serverOf, unqualify } from "../src/renderer/shared/api/servers";

const mission = "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const thread = "0a1b2c3d-4e5f-4061-8273-94a5b6c7d8e9";

test("a remote server's daemon ids are qualified by it, and This computer's stay as they are", () => {
  const reply = {
    id: "reply-1",
    type: "thread-state",
    mission: { id: mission, name: "Plan", parentMissionId: null, botIds: [thread] },
    events: [{ threadId: thread, model: "fixture/opus", requestId: thread }],
  };

  expect(qualify("local", reply)).toBe(reply);
  expect(qualify("a1b2c3d4", reply)).toEqual({
    id: "reply-1",
    type: "thread-state",
    mission: {
      id: `a1b2c3d4~${mission}`,
      name: "Plan",
      parentMissionId: null,
      botIds: [`a1b2c3d4~${thread}`],
    },
    events: [{ threadId: `a1b2c3d4~${thread}`, model: "fixture/opus", requestId: thread }],
  });

  expect(serverOf(`a1b2c3d4~${mission}`)).toBe("a1b2c3d4");
  expect(serverOf(mission)).toBe("local");
});

test("a request goes to the server its ids name, unwrapped, and never to two servers", () => {
  expect(
    unqualify({ type: "send-message", missionId: `a1b2c3d4~${mission}`, threadId: thread }),
  ).toEqual({
    serverId: "a1b2c3d4",
    value: { type: "send-message", missionId: mission, threadId: thread },
  });

  expect(unqualify({ type: "snapshot" })).toEqual({
    serverId: "local",
    value: { type: "snapshot" },
  });

  expect(() =>
    unqualify({ missionId: `a1b2c3d4~${mission}`, threadId: `ffffffff~${thread}` }),
  ).toThrow("two servers");
});

test("what a plug-in says to its daemon part, and hears from it, keeps its ids as they are", () => {
  const here = `a1b2c3d4~${mission}`;
  const inputs = [
    JSON.stringify(here),
    JSON.stringify({ missionId: here, other: `ffffffff~${thread}` }),
  ];

  for (const input of inputs) {
    const command = { type: "call-plugin", id: "pot", method: "stir", input };

    expect(unqualify(command)).toEqual({ serverId: "local", value: command });
  }

  for (const text of [
    JSON.stringify(mission),
    JSON.stringify({ id: mission, threadIds: [thread] }),
  ]) {
    const result = { id: "reply-1", type: "plugin-result", output: text };
    const event = { type: "plugin-event", plugin: "pot", event: "stirred", data: text };

    expect(qualify("a1b2c3d4", result)).toEqual(result);
    expect(qualify("a1b2c3d4", event)).toEqual(event);
  }
});

test("a plug-in translates one id between this computer and a server", () => {
  const here = idHere("a1b2c3d4", mission);

  expect(here).toBe(`a1b2c3d4~${mission}`);
  expect(idHere("local", mission)).toBe(mission);
  expect(idHere("a1b2c3d4", "soup")).toBe("soup");
  expect(idThere(here)).toBe(mission);
  expect(idThere(mission)).toBe(mission);
});
