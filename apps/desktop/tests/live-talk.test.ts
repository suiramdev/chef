import { expect, jest, test } from "bun:test";

import { LiveTalk, type LiveTalkState } from "../src/renderer/shared/lib/voice/live-talk";
import type { Reply } from "../src/renderer/shared/lib/voice/talk";

const reply = (id: string, text: string, complete = true): Reply => ({ id, text, complete });

const request = (id: string, text: string) =>
  ({ type: "delegation.created", item: { id, content: [{ text }] } }) as const;

function openTalk(alreadySaid: ReadonlyArray<Reply> = []) {
  const spoken: string[] = [];
  const asked: string[] = [];
  const states: LiveTalkState[] = [];

  const talk = new LiveTalk({
    name: "Lead",
    alreadySaid,
    speak: (text) => void spoken.push(text),
    ask: (text) => void asked.push(text),
    onChange: (state) => void states.push(state),
  });

  return { talk, spoken, asked, states };
}

const idle = { replies: [], working: false, needsApproval: false };

test("a request goes to the agent once, and only its new, finished answers are spoken", () => {
  const before = reply("before", "Said before the call.");
  const { talk, spoken, asked } = openTalk([before]);

  talk.receive(request("one", "Fix the tests"));
  talk.receive(request("one", "Fix the tests"));

  expect(asked).toEqual(["Fix the tests"]);

  talk.update({ ...idle, working: true, replies: [before, reply("new", "The **tests**", false)] });

  expect(spoken).toEqual([]);

  const done = [before, reply("new", "The **tests** pass.")];

  talk.update({ ...idle, replies: done });
  talk.update({ ...idle, replies: done });

  expect(spoken).toEqual(["The tests pass."]);
});

test("the voice says when the agent needs an approval, once for each", () => {
  const { talk, spoken } = openTalk();

  talk.update({ ...idle, working: true, needsApproval: true });
  talk.update({ ...idle, working: true, needsApproval: true });

  expect(spoken).toEqual([
    "Lead needs the user's approval before it can go on. It's on the screen.",
  ]);

  talk.update({ ...idle, working: true });
  talk.update({ ...idle, working: true, needsApproval: true });

  expect(spoken).toHaveLength(2);
});

test("the voice says when the agent stops without an answer, unless one is just late", () => {
  jest.useFakeTimers();

  const { talk, spoken } = openTalk();

  talk.receive(request("one", "Fix the tests"));
  talk.update({ ...idle, working: true });
  talk.update(idle);
  talk.update({ ...idle, replies: [reply("late", "Fixed.")] });
  jest.advanceTimersByTime(5000);

  expect(spoken).toEqual(["Fixed."]);

  talk.receive(request("two", "Ship it"));
  talk.update({ ...idle, working: true });
  talk.update(idle);
  jest.advanceTimersByTime(5000);

  expect(spoken.at(-1)).toBe("Lead stopped without an answer. The chat may show why.");

  jest.useRealTimers();
});

test("what each side says shows while they say it", () => {
  const { talk, states } = openTalk();

  talk.receive({ type: "turn.created", turn: { id: "me", role: "user", transcript: " Hello" } });
  talk.receive({ type: "turn.delta", turn_id: "me", delta: " there" });
  talk.receive({ type: "turn.created", turn: { id: "agent", role: "assistant" } });
  talk.receive({ type: "turn.done", turn: { id: "me", role: "user" } });
  talk.receive({ type: "turn.done", turn: { id: "agent", role: "assistant" } });

  expect(states).toEqual([
    { hearing: "Hello", speaking: false },
    { hearing: "Hello there", speaking: false },
    { hearing: "Hello there", speaking: true },
    { hearing: null, speaking: true },
    { hearing: null, speaking: false },
  ]);
});
