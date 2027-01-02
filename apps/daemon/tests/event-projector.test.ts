/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import { Cause, Effect, Exit, Fiber, Queue, Stream } from "effect";
import { TestClock } from "effect/testing";

import type { EngineEvent } from "../src/engines/engine";
import {
  deltaTextLimit,
  makeEventProjector,
  type Coalescing,
  type EventBody,
  type ProjectorOptions,
} from "../src/threads/event-projector";

const messageId = "00000000-0000-4000-8000-000000000001";

const coalescing: Coalescing = { window: "50 millis", size: 4096 };

const message = (text: string): EngineEvent => ({ type: "message.delta", text });
const reasoning = (text: string): EngineEvent => ({ type: "reasoning.delta", text });

const tool: EngineEvent = {
  type: "tool.updated",
  activity: { callId: "read", toolName: "Read", status: "running", operation: {} },
};

const start: EventBody = { type: "message-start", messageId, role: "assistant" };
const delta = (text: string): EventBody => ({ type: "message-delta", messageId, text });
const thought = (text: string): EventBody => ({ type: "thinking-delta", text });

const activity: EventBody = {
  type: "tool-activity",
  callId: "read",
  toolName: "Read",
  status: "running",
  operation: {},
};

const projecting = <A>(
  use: (harness: {
    readonly events: Queue.Queue<EngineEvent, Cause.Done | Error>;
    readonly writes: Queue.Queue<ReadonlyArray<EventBody>>;
    readonly run: Fiber.Fiber<void, unknown>;
    readonly reply: () => { readonly started: boolean; readonly text: string };
  }) => Effect.Effect<A, unknown>,
  options: Partial<ProjectorOptions> = {},
) =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const events = yield* Queue.unbounded<EngineEvent, Cause.Done | Error>();
        const writes = yield* Queue.unbounded<ReadonlyArray<EventBody>>();
        const projector = makeEventProjector({
          messageId,
          phase: "response",
          replyLimit: Number.POSITIVE_INFINITY,
          emit: (batch) => Queue.offer(writes, batch),
          approve: () => Effect.succeed({ decision: "allow" }),
          coalescing,
          ...options,
        });

        const run = yield* projector
          .run({ events: Stream.fromQueue(events), respond: () => Effect.void })
          .pipe(Effect.forkScoped);

        return yield* use({ events, writes, run, reply: projector.reply });
      }),
    ).pipe(Effect.provide(TestClock.layer())),
  );

const project = (input: ReadonlyArray<EngineEvent>, options: Partial<ProjectorOptions> = {}) =>
  projecting(
    ({ events, writes, run, reply }) =>
      Effect.gen(function* () {
        yield* Queue.offerAll(events, input);
        yield* Queue.end(events);
        yield* Fiber.join(run);

        return { writes: yield* Queue.takeAll(writes), reply: reply() };
      }),
    options,
  );

describe("EventProjector", () => {
  test("a message streams as it is written and ends once, with what the finished one adds", async () => {
    const { writes } = await project([
      { type: "message.drafted", callId: "a", text: "I fixed " },
      { type: "message.drafted", callId: "a", text: "the test." },
      { type: "message.sent", callId: "a", text: "I fixed the test. Done.", workDone: true },
      { type: "message.sent", callId: "b", text: "Bye." },
    ]);

    const events = writes.flat();
    const texts = Map.groupBy(
      events.filter((event) => event.type === "message-delta"),
      (event) => event.messageId,
    );

    expect([...texts.values()].map((parts) => parts.map(({ text }) => text).join(""))).toEqual([
      "I fixed the test. Done.",
      "Bye.",
    ]);

    expect(events.filter((event) => event.type === "message-end")).toMatchObject([
      { workDone: true },
      {},
    ]);

    expect(events.filter((event) => event.type === "message-start")).toHaveLength(2);
  });

  test("a message cut off while it was written still ends", async () => {
    const { writes } = await project([
      { type: "message.drafted", callId: "a", text: "I fixed" },
      { type: "turn.completed", structuredOutput: undefined },
    ]);

    expect(writes.flat().map(({ type }) => type)).toEqual([
      "message-start",
      "message-delta",
      "message-end",
    ]);
  });

  test("merges consecutive text deltas into one write and flushes it before the next event", async () => {
    const { writes } = await project([
      message("Checking "),
      message("the "),
      message("pantry."),
      tool,
      message("Done."),
      { type: "turn.completed", structuredOutput: undefined },
    ]);

    expect(writes).toEqual([
      [start],
      [delta("Checking the pantry.")],
      [activity],
      [delta("Done.")],
    ]);
  });

  test("keeps thinking and reply text in their relative order", async () => {
    const { writes } = await project([
      reasoning("Weighing "),
      reasoning("the layout."),
      message("Top shelf."),
      reasoning("Unstreamed reasoning."),
      message("Bottom shelf."),
    ]);

    expect(writes).toEqual([
      [thought("Weighing the layout.")],
      [start],
      [delta("Top shelf.")],
      [thought("Unstreamed reasoning.")],
      [delta("Bottom shelf.")],
    ]);
  });

  test("flushes before usage, generation start and approvals", async () => {
    const { writes } = await project([
      { type: "generation.started", sessionId: "resumed" },
      message("Before the approval."),
      {
        type: "approval.requested",
        requestId: "1",
        request: { toolName: "Bash", input: "{}", signal: new AbortController().signal },
      },
      message("After it."),
      {
        type: "usage.reported",
        report: { complete: true, costUsd: 0, durationMs: 1, apiDurationMs: 0, models: [] },
        sessionId: "resumed",
      },
    ]);

    expect(writes).toEqual([
      [{ type: "run-usage", phase: "response", sessionId: "resumed", report: null }],
      [start],
      [delta("Before the approval.")],
      [delta("After it.")],
      [
        {
          type: "run-usage",
          phase: "response",
          sessionId: "resumed",
          report: { complete: true, costUsd: 0, durationMs: 1, apiDurationMs: 0, models: [] },
        },
      ],
    ]);
  });

  test("flushes once the buffer reaches the configured size", async () => {
    const { writes } = await project(
      [message("aaaa"), message("bbbb"), message("cc"), message("d")],
      {
        coalescing: { window: "50 millis", size: 10 },
      },
    );

    expect(writes).toEqual([[start], [delta("aaaabbbbcc")], [delta("d")]]);
  });

  test("flushes the buffer after the window even when no other event follows", () =>
    projecting(({ events, writes, run }) =>
      Effect.gen(function* () {
        yield* Queue.offerAll(events, [message("Checking "), message("the pantry.")]);

        expect(yield* Queue.take(writes)).toEqual([start]);

        yield* TestClock.adjust("49 millis");
        yield* Effect.yieldNow;

        expect(yield* Queue.size(writes)).toBe(0);

        yield* TestClock.adjust("1 millis");

        expect(yield* Queue.take(writes)).toEqual([delta("Checking the pantry.")]);

        yield* Queue.offer(events, message("Later."));
        yield* Queue.end(events);
        yield* Fiber.join(run);

        expect(yield* Queue.takeAll(writes)).toEqual([[delta("Later.")]]);
      }),
    ));

  test("a window that elapses after another flush does not persist the next buffer early", () =>
    projecting(({ events, writes }) =>
      Effect.gen(function* () {
        yield* Queue.offerAll(events, [message("First."), tool]);

        expect(yield* Queue.take(writes)).toEqual([start]);
        expect(yield* Queue.take(writes)).toEqual([delta("First.")]);
        expect(yield* Queue.take(writes)).toEqual([activity]);

        yield* TestClock.adjust("30 millis");
        yield* Queue.offer(events, message("Second."));
        yield* Effect.yieldNow;
        yield* TestClock.adjust("20 millis");
        yield* Effect.yieldNow;

        expect(yield* Queue.size(writes)).toBe(0);

        yield* TestClock.adjust("30 millis");

        expect(yield* Queue.take(writes)).toEqual([delta("Second.")]);
      }),
    ));

  test("persists buffered text before a failing turn ends the run", () =>
    projecting(({ events, writes, run, reply }) =>
      Effect.gen(function* () {
        const failure = new Error("Chef session ended unexpectedly");

        yield* Queue.offerAll(events, [
          reasoning("Thinking."),
          message("Partial "),
          message("reply"),
        ]);

        yield* Queue.fail(events, failure);

        expect(yield* Fiber.await(run)).toEqual(Exit.fail(failure));
        expect(yield* Queue.takeAll(writes)).toEqual([
          [thought("Thinking.")],
          [start],
          [delta("Partial reply")],
        ]);

        expect(reply()).toEqual({ messageId, started: true, text: "Partial reply" });
      }),
    ));

  test("a failed window flush fails the run without waiting for the next event", () =>
    projecting(
      ({ events, run }) =>
        Effect.gen(function* () {
          yield* Queue.offer(events, message("Lost write."));
          yield* Effect.yieldNow;
          yield* TestClock.adjust("50 millis");

          const exit = yield* Fiber.await(run);

          expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toEqual(
            new Error("Chef could not store the delta."),
          );
        }),
      {
        emit: (batch) =>
          batch.some((event) => event.type === "message-delta")
            ? Effect.fail(new Error("Chef could not store the delta."))
            : Effect.void,
      },
    ));

  test("splits text at the persisted delta limit and keeps every character", async () => {
    const long = Array.from({ length: 2 * deltaTextLimit + 100 }, (_, index) =>
      String.fromCharCode(97 + (index % 26)),
    ).join("");

    const { writes, reply } = await project([message(long.slice(0, 7)), message(long.slice(7))]);
    const deltas = writes.flat().filter((event) => event.type === "message-delta");

    expect(writes.map((batch) => batch.length)).toEqual([1, 3]);
    expect(deltas.map((event) => event.text.length)).toEqual([deltaTextLimit, deltaTextLimit, 100]);

    expect(deltas.map((event) => event.text).join("")).toBe(long);
    expect(reply.text).toBe(long);
  });

  test("keeps the reply up to its limit while persisting the whole text", async () => {
    const { writes, reply } = await project([message("The child "), message("read the label.")], {
      phase: "delegation",
      replyLimit: 12,
    });

    expect(writes).toEqual([[start], [delta("The child read the label.")]]);
    expect(reply).toEqual({ messageId, started: true, text: "The child re" });
  });

  test("ignores empty deltas and starts no message without text", async () => {
    const { writes, reply } = await project([message(""), reasoning(""), tool]);

    expect(writes).toEqual([[activity]]);
    expect(reply).toEqual({ messageId, started: false, text: "" });
  });

  test("a sent message is its own whole message, after the text before it, while the reply keeps its id", async () => {
    const long = "b".repeat(deltaTextLimit + 5);
    const author = {
      type: "bot" as const,
      botId: "00000000-0000-4000-8000-0000000000b0",
      name: "Dev",
    };

    const ended: Array<readonly [string, string]> = [];
    const { writes, reply } = await project(
      [
        message("Noting the order."),
        { type: "message.sent", text: "On it.", workDone: true },
        tool,
        { type: "message.sent", text: long },
        message("Afterthought."),
      ],
      {
        author,
        end: (id, text) =>
          Effect.sync(() => {
            ended.push([id, text]);

            return { type: "message-end", messageId: id };
          }),
      },
    );

    const sent = writes.filter((batch) => batch[0]?.type === "message-start" && batch[0].sent);
    const ids = sent.map((batch) => (batch[0]?.type === "message-start" ? batch[0].messageId : ""));

    expect(writes).toEqual([
      [{ ...start, author }],
      [delta("Noting the order.")],
      sent[0],
      [activity],
      sent[1],
      [delta("Afterthought.")],
    ]);

    expect(new Set([messageId, ...ids]).size).toBe(3);
    expect(sent[0]).toEqual([
      {
        type: "message-start",
        messageId: ids[0],
        role: "assistant",
        author,
        sent: true,
        workDone: true,
      },
      { type: "message-delta", messageId: ids[0], text: "On it." },
      { type: "message-end", messageId: ids[0] },
    ]);

    expect(sent[1]!.map((event) => event.type)).toEqual([
      "message-start",
      "message-delta",
      "message-delta",
      "message-end",
    ]);

    expect(ended).toEqual([
      [ids[0], "On it."],
      [ids[1], long],
    ]);

    expect(reply).toEqual({ messageId, started: true, text: "Noting the order.Afterthought." });
  });

  test("200 streamed token deltas persist as a handful of writes", async () => {
    const tokens = Array.from({ length: 200 }, (_, index) => `token${index} `);
    const { writes } = await project(tokens.map(message));
    const deltas = writes.flat().filter((event) => event.type === "message-delta");

    expect(deltas.map((event) => event.text).join("")).toBe(tokens.join(""));
    expect(deltas.length).toBeLessThanOrEqual(2);
    expect(writes.length).toBe(1 + deltas.length);
  });
});
