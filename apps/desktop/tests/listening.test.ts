import { expect, test } from "bun:test";

import type { Heard } from "@chef/protocol";

import { startListening } from "../src/renderer/shared/lib/voice/listening";
import { spokenSentences } from "../src/renderer/shared/lib/voice/spoken-text";

test("an agent's Markdown is spoken as plain sentences, without code, tables or addresses", () => {
  expect(
    spokenSentences(
      "## Done\n\nI fixed **the login test**. See [the pull request](https://example.com/1).\n\n```ts\nconst secret = 1;\n```\n\n- Run `bun test`\n\n| a | b |\n| - | - |",
    ),
  ).toEqual(["Done", "I fixed the login test.", "See the pull request.", "Run bun test"]);

  expect(spokenSentences("snake_case_names stay whole")).toEqual(["snake_case_names stay whole"]);
});

test("a long sentence is cut between words", () => {
  const sentences = spokenSentences("word ".repeat(120));

  expect(sentences.length).toBeGreaterThan(1);
  expect(sentences.every((sentence) => sentence.length <= 160)).toBe(true);
  expect(sentences.join(" ").split(" ")).toHaveLength(120);
});

test("finishing sends what the microphone still held, then closes it", async () => {
  const sent: Array<{ audio: Uint8Array; finish: boolean }> = [];
  let held = new Uint8Array([1, 2]);
  let closed = 0;
  const heard: Heard = {
    text: "all of it",
    ended: true,
    speaking: false,
    spokenMs: 0,
    noise: false,
  };

  const listening = startListening({
    microphone: {
      take: () => {
        const taken = held;

        held = new Uint8Array();

        return taken;
      },
      close: () => {
        closed += 1;
      },
    },
    hear: async (audio, finish) => {
      sent.push({ audio, finish });

      return heard;
    },
    onHeard: () => undefined,
    onProblem: () => undefined,
  });

  expect(await listening.finish()).toEqual(heard);
  expect(sent).toEqual([{ audio: new Uint8Array([1, 2]), finish: true }]);
  expect(closed).toBe(1);
  expect(await listening.finish()).toBeNull();
});
