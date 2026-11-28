/// <reference types="bun-types" />

import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";

import {
  AssistantMessageEventStream,
  fauxAssistantMessage,
  fauxProvider,
  isRetryableAssistantError,
  type AssistantMessage,
} from "@earendil-works/pi-ai";

import {
  eventGapTimeoutMs,
  firstEventTimeoutMs,
  stallMessage,
  watchStalls,
} from "../src/engines/pi/stream-watchdog";

const model = fauxProvider({ provider: "faux", models: [{ id: "m1" }] }).models[0];

const partial = (text: string): AssistantMessage => ({
  ...fauxAssistantMessage(text),
  api: model.api,
  provider: model.provider,
  model: model.id,
  stopReason: "stop",
});

// SAFETY: stands in for a provider: the test pushes its events, and the watchdog sees them the way it sees a real provider's.
function watched(caller?: AbortSignal) {
  const provider = new AssistantMessageEventStream();
  let request: AbortSignal | undefined;
  const stream = watchStalls(model, caller, (signal) => {
    request = signal;

    return provider;
  });

  return { stream, request: () => request, provider };
}

beforeEach(() => jest.useFakeTimers());

afterEach(() => jest.useRealTimers());

describe("the model stream watchdog", () => {
  test("a request that sends no first event is aborted and ends with an error Pi retries", async () => {
    const { stream, request } = watched();

    jest.advanceTimersByTime(firstEventTimeoutMs - 1);

    expect(request()?.aborted).toBe(false);

    jest.advanceTimersByTime(1);
    const result = await stream.result();

    expect(request()?.aborted).toBe(true);
    expect(result.stopReason).toBe("error");
    expect(result.errorMessage).toBe(stallMessage(firstEventTimeoutMs));
    expect(isRetryableAssistantError(result)).toBe(true);
  });

  test("a stream that goes silent mid-response is aborted, keeping what it streamed so far", async () => {
    const { stream, request, provider } = watched();
    const sofar = partial("Half an ans");

    provider.push({ type: "start", partial: sofar });
    provider.push({ type: "text_delta", contentIndex: 0, delta: "Half an ans", partial: sofar });
    jest.advanceTimersByTime(eventGapTimeoutMs);

    const result = await stream.result();

    // SAFETY: the provider's own ending after the abort is dropped, so Pi sees one terminal event.
    provider.push({ type: "error", reason: "aborted", error: { ...sofar, stopReason: "aborted" } });
    provider.end();

    const events = [];

    for await (const event of stream) events.push(event.type);

    expect(request()?.aborted).toBe(true);
    expect(result.content).toEqual(sofar.content);
    expect(result.errorMessage).toBe(stallMessage(eventGapTimeoutMs));
    expect(isRetryableAssistantError(result)).toBe(true);
    expect(events).toEqual(["start", "text_delta", "error"]);
  });

  test("a slow response that keeps streaming is never aborted, however long it runs", async () => {
    const { stream, request, provider } = watched();
    const growing = partial("");

    provider.push({ type: "start", partial: growing });

    for (let chunk = 0; chunk < 20; chunk += 1) {
      jest.advanceTimersByTime(eventGapTimeoutMs - 1_000);
      provider.push({ type: "text_delta", contentIndex: 0, delta: "x", partial: growing });
    }

    provider.push({ type: "done", reason: "stop", message: growing });
    provider.end();
    jest.advanceTimersByTime(eventGapTimeoutMs * 2);

    const result = await stream.result();

    expect(request()?.aborted).toBe(false);
    expect(result.stopReason).toBe("stop");
    expect(jest.getTimerCount()).toBe(0);
  });

  test("a stream the provider ends without a terminal event stops the timer", () => {
    const { request, provider } = watched();

    provider.push({ type: "start", partial: partial("") });
    provider.end();
    jest.advanceTimersByTime(eventGapTimeoutMs * 2);

    expect(request()?.aborted).toBe(false);
    expect(jest.getTimerCount()).toBe(0);
  });

  test("the caller's abort reaches the request, and a stall after it ends as aborted, which Pi never retries", async () => {
    const caller = new AbortController();
    const { stream, request } = watched(caller.signal);

    caller.abort();

    expect(request()?.aborted).toBe(true);

    jest.advanceTimersByTime(firstEventTimeoutMs);
    const result = await stream.result();

    expect(result.stopReason).toBe("aborted");
    expect(isRetryableAssistantError(result)).toBe(false);
  });
});
