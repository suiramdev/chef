import { expect, test } from "bun:test";

import type { SpokenMessage } from "@chef/domain";
import type { Heard } from "@chef/protocol";

import { soundsLikeEcho, Talk } from "../src/renderer/shared/lib/voice/talk";

const speaking = (text: string, spokenMs = 600, noise = false): Heard => ({
  text,
  speaking: true,
  spokenMs,
  noise,
  ended: false,
});

const finished = (text: string, noise = false): Heard => ({
  text,
  speaking: false,
  spokenMs: 0,
  noise,
  ended: text !== "",
});

const settle = () => new Promise((resolve) => setImmediate(resolve));

function openTalk() {
  const played: string[] = [];
  const said: Array<[string, SpokenMessage]> = [];
  const texts = new Map<AudioBuffer, string>();
  let finish = () => {};
  let soft = false;

  const talk = new Talk({
    speaker: {
      decode: async (audio) => {
        // SAFETY: Talk only passes the buffer back to play, which looks it up in this map.
        const buffer = {} as AudioBuffer;

        texts.set(buffer, new TextDecoder().decode(audio));

        return buffer;
      },
      play: (buffer) => {
        const { promise, resolve } = Promise.withResolvers<void>();

        played.push(texts.get(buffer) ?? "");
        finish = resolve;

        return { finished: promise, progress: () => 0.5 };
      },
      soften: (next) => {
        soft = next;
      },
      stop: () => finish(),
      close: () => finish(),
    },
    alreadySaid: [{ id: "old" }],
    speak: async (text) => new TextEncoder().encode(text),
    say: (text, spoken) => void said.push([text, spoken]),
    onChange: () => undefined,
    onProblem: (cause) => {
      throw cause;
    },
  });

  return {
    talk,
    played,
    said,
    soft: () => soft,
    next: async () => {
      finish();
      await settle();
    },
  };
}

const reply = {
  id: "new",
  text: "I fixed the login test. It read the session too early. Shall I open a pull request?",
  complete: true,
};

test("talking over the agent stops it, and the agent learns what was heard", async () => {
  const { talk, played, said, soft, next } = openTalk();

  talk.replies([{ id: "old", text: "Old news.", complete: true }, reply]);
  await settle();
  await next();

  expect(played).toEqual(["I fixed the login test.", "It read the session too early."]);

  talk.hear(speaking("", 200));

  expect(soft()).toBe(true);

  talk.hear(speaking("Wait, what about Windows"));
  talk.hear(finished("Wait, what about Windows?"));
  await settle();

  expect(soft()).toBe(false);
  expect(said).toEqual([
    ["Wait, what about Windows?", { heard: "I fixed the login test. It read the" }],
  ]);

  expect(played).toHaveLength(2);
});

test("a cough, a hum or the agent's own echo doesn't interrupt it", async () => {
  const { talk, played, said, soft, next } = openTalk();

  talk.replies([reply]);
  await settle();

  for (const heard of [
    "",
    "Mm-hmm.",
    "Yeah.",
    "Okay, right.",
    "Ouais.",
    "I fixed the login test",
  ]) {
    talk.hear(speaking(heard, 400));
    talk.hear(finished(heard));

    expect(soft()).toBe(false);
  }

  await next();

  expect(said).toEqual([]);
  expect(played).toEqual(["I fixed the login test.", "It read the session too early."]);
});

test("a noise that was mistaken for a word is dropped, but a short command isn't", async () => {
  const { talk, played, said, soft } = openTalk();

  talk.replies([reply]);
  await settle();
  talk.hear(speaking("What", 700, true));

  expect(soft()).toBe(false);

  talk.hear(finished("What", true));
  await settle();

  expect(said).toEqual([]);
  expect(played).toHaveLength(1);

  talk.hear(speaking("No.", 200, true));
  talk.hear(finished("No.", true));

  expect(said).toEqual([["No.", { heard: "I fixed" }]]);
});

test("a yes to the agent's question is an answer, even while it still speaks", async () => {
  const { talk, said, next } = openTalk();

  talk.replies([reply]);
  await settle();
  await next();
  await next();
  talk.hear(speaking("Yeah.", 300));
  talk.hear(finished("Yeah."));

  expect(said).toHaveLength(1);
  expect(said[0]?.[0]).toBe("Yeah.");
});

test("a reply is spoken while it is written, and its rest is dropped after an interruption", async () => {
  const { talk, played, said, next } = openTalk();
  const written = (text: string, complete = false) => talk.replies([{ id: "new", text, complete }]);

  written("I fixed the login");
  await settle();

  expect(played).toEqual([]);

  written("I fixed the login test. It read");
  await settle();

  expect(played).toEqual(["I fixed the login test."]);

  await next();
  talk.hear(speaking("Wait, which test"));
  written("I fixed the login test. It read the session too early. Shall");
  talk.hear(finished("Wait, which test?"));
  written("I fixed the login test. It read the session too early. Shall I merge?", true);
  await settle();

  expect(said).toEqual([["Wait, which test?", { heard: "I fixed the login test." }]]);
  expect(played).toEqual(["I fixed the login test."]);
});

test("a long noise pauses the agent, which then picks up the same sentence", async () => {
  const { talk, played } = openTalk();

  talk.replies([reply]);
  await settle();
  talk.hear(speaking("", 1600));
  await settle();

  expect(played).toHaveLength(1);

  talk.hear(finished(""));
  await settle();

  expect(played).toEqual(["I fixed the login test.", "I fixed the login test."]);
});

test("a short answer that repeats the agent's words isn't taken for an echo", () => {
  expect(soundsLikeEcho("Open it", ["Shall I open it?"])).toBe(false);
  expect(soundsLikeEcho("Yes, but only after the review", ["Shall I open it?"])).toBe(false);
});
