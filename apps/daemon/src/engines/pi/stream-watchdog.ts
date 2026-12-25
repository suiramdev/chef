import type {
  Api,
  AssistantMessage,
  AssistantMessageEvent,
  AssistantMessageEventStream,
  KnownApi,
  Model,
} from "@earendil-works/pi-ai";

// SAFETY: covers request setup and the provider's response headers; Anthropic sends its first event right after them, so a healthy request starts well within this.
export const firstEventTimeoutMs = 60_000;
// SAFETY: a long generation keeps streaming deltas, so only silence counts; the window is wider than the first one because a model can pause between chunks of summarized thinking.
export const eventGapTimeoutMs = 120_000;

export interface StallWindows {
  readonly firstEventMs: number;
  readonly eventGapMs: number;
}

const defaultWindows: StallWindows = {
  firstEventMs: firstEventTimeoutMs,
  eventGapMs: eventGapTimeoutMs,
};

// SAFETY: Pi's built-in HTTP provider APIs stream events while the model generates, so silence means a stuck request. An extension's provider (a CLI bridge) may send nothing until it is done, and a virtual model routes to a physical model whose own request is watched, so neither is timed.
const streamingApis: ReadonlySet<string> = new Set<KnownApi>([
  "openai-completions",
  "mistral-conversations",
  "openai-responses",
  "azure-openai-responses",
  "openai-codex-responses",
  "anthropic-messages",
  "bedrock-converse-stream",
  "google-generative-ai",
  "google-interactions",
  "google-vertex",
  "pi-messages",
]);

export interface StallWatch extends StallWindows {
  readonly apis: ReadonlySet<string>;
}

export const defaultStallWatch: StallWatch = { ...defaultWindows, apis: streamingApis };

const seconds = (ms: number) => `${Math.round(ms / 1000)} s`;

// SAFETY: worded so Pi's retry policy reads it as a transient timeout ("timed out"), which its auto-retry sends again.
export const stallMessage = (waitedMs: number) =>
  `The model provider sent nothing for ${seconds(waitedMs)}, so Chef timed out the request.`;

function stalledMessage(
  model: Model<Api>,
  partial: AssistantMessage | undefined,
  startedAt: number,
  errorMessage: string,
): AssistantMessage {
  if (partial)
    return { ...partial, content: [...partial.content], stopReason: "error", errorMessage };

  return {
    role: "assistant",
    content: [],
    api: model.api,
    provider: model.provider,
    model: model.id,
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: "error",
    errorMessage,
    timestamp: startedAt,
  };
}

// SAFETY: ends a model request whose stream goes silent (no first event within firstEventMs, or no new event for eventGapMs): the request is aborted and its stream ends with a retryable error, so Pi's auto-retry sends it again instead of waiting on the HTTP client's minutes-long timeouts. Only this request stops; the run goes on, and a caller's own abort still ends it as aborted.
export function watchStalls(
  model: Model<Api>,
  signal: AbortSignal | undefined,
  open: (signal: AbortSignal) => AssistantMessageEventStream,
  windows: StallWindows = defaultWindows,
): AssistantMessageEventStream {
  const request = new AbortController();
  const cancel = () => request.abort(signal?.reason);

  if (signal?.aborted) cancel();
  else signal?.addEventListener("abort", cancel, { once: true });

  const startedAt = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let settled = false;
  let partial: AssistantMessage | undefined;

  const settle = () => {
    settled = true;
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  };

  let stream: AssistantMessageEventStream;

  try {
    stream = open(request.signal);
  } catch (cause) {
    settle();

    throw cause;
  }

  const push = stream.push.bind(stream);
  const end = stream.end.bind(stream);

  const stall = (waitedMs: number) => {
    if (settled) return;
    settle();

    // SAFETY: a request the caller already aborted ends as aborted, which Pi never retries.
    const reason = signal?.aborted ? "aborted" : "error";
    const errorMessage = stallMessage(waitedMs);

    // SAFETY: the stream ignores events after its first terminal one, so the provider's own "aborted" ending, which follows this abort, never reaches Pi.
    push({
      type: "error",
      reason,
      error: { ...stalledMessage(model, partial, startedAt, errorMessage), stopReason: reason },
    });

    request.abort(new Error(errorMessage));
  };

  const arm = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => stall(ms), ms);
  };

  // SAFETY: observes events where the provider pushes them, so the watchdog times the provider, never how fast Pi consumes the stream.
  stream.push = (event: AssistantMessageEvent) => {
    if (!settled) {
      if (event.type === "done" || event.type === "error") settle();
      else {
        partial = event.partial;
        arm(windows.eventGapMs);
      }
    }

    push(event);
  };

  // SAFETY: a provider that ends its stream without a terminal event leaves nothing to time.
  stream.end = (result?: AssistantMessage) => {
    settle();
    end(result);
  };

  if (!settled) arm(windows.firstEventMs);

  return stream;
}
