import { randomUUID } from "node:crypto";

import type { ThreadEventInput } from "@chef/database";
import type { Author } from "@chef/domain";
import { Deferred, Effect, Match, Semaphore, Stream, type Duration, type Scope } from "effect";

import type { AgentApprovalDecision, AgentApprovalRequest } from "../agents/request";
import type { EngineEvent, EngineSession, ResumeToken } from "../engines/engine";

export type EventBody<T = ThreadEventInput> = T extends unknown
  ? Omit<T, "missionId" | "runId">
  : never;

export const deltaTextLimit = 16384;

export interface Coalescing {
  readonly window: Duration.Input;
  readonly size: number;
}

export const deltaCoalescing: Coalescing = { window: "50 millis", size: 4096 };

export interface ProjectorOptions {
  readonly messageId: string;
  readonly phase: "response" | "delegation";
  readonly author?: Author;
  readonly replyLimit: number;
  readonly emit: (events: ReadonlyArray<EventBody>) => Effect.Effect<void, unknown>;
  readonly approve: (
    request: AgentApprovalRequest,
  ) => Effect.Effect<AgentApprovalDecision, unknown>;
  readonly ready?: (token: ResumeToken) => Effect.Effect<void, unknown>;
  readonly checkpoint?: (sessionId: string, checkpoint: string) => Effect.Effect<void, unknown>;
  readonly end?: (messageId: string, text: string) => Effect.Effect<EventBody, unknown>;
  readonly coalescing?: Coalescing;
  readonly silent?: () => boolean;
}

export interface Reply {
  readonly messageId: string;
  readonly started: boolean;
  readonly text: string;
}

export interface EventProjector {
  readonly run: (
    session: Pick<EngineSession, "events" | "respond">,
  ) => Effect.Effect<void, unknown, Scope.Scope>;
  readonly reply: () => Reply;
  readonly interject: <E>(
    work: (previous: Reply) => Effect.Effect<boolean, E>,
  ) => Effect.Effect<boolean, unknown>;
}

type Delta =
  | { readonly type: "message-delta" }
  | { readonly type: "draft-delta"; readonly callId: string; readonly messageId: string }
  | { readonly type: "thinking-delta" }
  | { readonly type: "interface-delta"; readonly callId: string };

type Buffer = Delta & { text: string };

const sameDelta = (left: Delta, right: Delta) =>
  left.type === "interface-delta" || left.type === "draft-delta"
    ? right.type === left.type && left.callId === right.callId
    : left.type === right.type;

function slices(text: string): string[] {
  const parts: string[] = [];

  for (let offset = 0; offset < text.length; offset += deltaTextLimit)
    parts.push(text.slice(offset, offset + deltaTextLimit));

  return parts;
}

export function makeEventProjector(options: ProjectorOptions): EventProjector {
  const { window, size } = options.coalescing ?? deltaCoalescing;
  const lock = Semaphore.makeUnsafe(1);
  let messageId = options.messageId;
  let started = false;
  let reply = "";
  let buffered: Buffer | undefined;
  const drafts = new Map<string, { readonly messageId: string; text: string }>();
  // SAFETY: each flush starts a new epoch, so a stale window timer never persists a later buffer early.
  let epoch = 0;

  const delta = (pending: Delta, text: string): EventBody =>
    Match.value(pending).pipe(
      Match.discriminatorsExhaustive("type")({
        "message-delta": (): EventBody => ({ type: "message-delta", messageId, text }),
        "draft-delta": (draft): EventBody => ({
          type: "message-delta",
          messageId: draft.messageId,
          text,
        }),
        "thinking-delta": (): EventBody => ({ type: "thinking-delta", text }),
        "interface-delta": ({ callId }): EventBody => ({ type: "interface-delta", callId, text }),
      }),
    );

  const attribution = options.author ? { author: options.author } : undefined;
  const messageStart = (
    id: string,
    extra: { sent?: true; workDone?: boolean } = {},
  ): EventBody => ({
    type: "message-start",
    messageId: id,
    role: "assistant",
    ...attribution,
    ...extra,
  });

  // SAFETY: callers hold the lock, so a timer and the stream never persist the same buffer twice.
  const persistBuffer = Effect.suspend(() => {
    const pending = buffered;

    buffered = undefined;
    epoch += 1;

    const events = pending ? slices(pending.text).map((text) => delta(pending, text)) : [];

    return events.length ? options.emit(events) : Effect.void;
  });

  const flush = Semaphore.withPermit(lock, persistBuffer);

  const emitNow = (events: ReadonlyArray<EventBody>) =>
    Semaphore.withPermit(lock, Effect.andThen(persistBuffer, options.emit(events)));

  const endOf = (id: string, text: string): Effect.Effect<EventBody, unknown> =>
    options.end ? options.end(id, text) : Effect.succeed({ type: "message-end", messageId: id });

  const endDrafts = Semaphore.withPermit(
    lock,
    Effect.gen(function* () {
      yield* persistBuffer;

      for (const [callId, draft] of drafts) {
        drafts.delete(callId);
        yield* options.emit([yield* endOf(draft.messageId, draft.text)]);
      }
    }),
  );

  const draftMessage = (
    callId: string,
    text: string,
    scope: Scope.Scope,
    failed: Deferred.Deferred<never, unknown>,
  ) =>
    Effect.gen(function* () {
      let draft = drafts.get(callId);

      if (!draft) {
        draft = { messageId: randomUUID(), text: "" };
        drafts.set(callId, draft);
        yield* emitNow([messageStart(draft.messageId, { sent: true })]);
      }

      draft.text += text;
      yield* append(
        { type: "draft-delta", callId, messageId: draft.messageId },
        text,
        scope,
        failed,
      );
    });

  const sendMessage = (text: string, workDone?: boolean, callId?: string) =>
    Semaphore.withPermit(
      lock,
      Effect.gen(function* () {
        yield* persistBuffer;
        const draft = callId === undefined ? undefined : drafts.get(callId);

        if (callId !== undefined && draft) {
          drafts.delete(callId);
          const rest = text.startsWith(draft.text) ? text.slice(draft.text.length) : "";
          const ending = yield* endOf(draft.messageId, text);

          yield* options.emit([
            ...slices(rest).map((part): EventBody => ({
              type: "message-delta",
              messageId: draft.messageId,
              text: part,
            })),
            ending.type === "message-end" && workDone ? { ...ending, workDone } : ending,
          ]);

          return;
        }

        const id = randomUUID();
        const chunks = slices(text).map((part): EventBody => ({
          type: "message-delta",
          messageId: id,
          text: part,
        }));

        yield* options.emit([
          messageStart(id, { sent: true, workDone }),
          ...chunks,
          yield* endOf(id, text),
        ]);
      }),
    );

  const append = (
    kind: Delta,
    text: string,
    scope: Scope.Scope,
    failed: Deferred.Deferred<never, unknown>,
  ) =>
    Semaphore.withPermit(
      lock,
      Effect.gen(function* () {
        if (!text) return;
        if (buffered && !sameDelta(buffered, kind)) yield* persistBuffer;

        if (kind.type === "message-delta") {
          if (!started) {
            yield* options.emit([messageStart(messageId)]);

            started = true;
          }

          if (reply.length < options.replyLimit)
            reply += text.slice(0, options.replyLimit - reply.length);
        }

        if (buffered) buffered.text += text;
        else {
          const scheduled = epoch;

          buffered = { ...kind, text };
          yield* Effect.sleep(window).pipe(
            Effect.andThen(
              Semaphore.withPermit(
                lock,
                Effect.suspend(() => (epoch === scheduled ? persistBuffer : Effect.void)),
              ),
            ),
            Effect.catchCause((cause) => Deferred.failCause(failed, cause)),
            Effect.forkIn(scope),
          );
        }

        if (buffered.text.length >= size) yield* persistBuffer;
      }),
    );

  const project = (
    session: Pick<EngineSession, "respond">,
    event: EngineEvent,
    scope: Scope.Scope,
    failed: Deferred.Deferred<never, unknown>,
  ): Effect.Effect<void, unknown> =>
    Match.value(event).pipe(
      Match.discriminatorsExhaustive("type")({
        "session.ready": ({ resumeToken }) =>
          options.ready ? Effect.andThen(flush, options.ready(resumeToken)) : flush,
        "session.checkpoint": ({ sessionId, checkpoint }) =>
          options.checkpoint
            ? Effect.andThen(flush, options.checkpoint(sessionId, checkpoint))
            : Effect.void,
        "turn.started": () => flush,
        "message.delta": ({ text }) =>
          append(
            { type: options.silent?.() ? "thinking-delta" : "message-delta" },
            text,
            scope,
            failed,
          ),
        "message.drafted": ({ callId, text }) => draftMessage(callId, text, scope, failed),
        "message.sent": ({ text, workDone, callId }) => sendMessage(text, workDone, callId),
        "reasoning.delta": ({ text }) => append({ type: "thinking-delta" }, text, scope, failed),
        "tool.updated": ({ activity }) => emitNow([{ type: "tool-activity", ...activity }]),
        "interface.started": ({ callId, title }) =>
          emitNow([{ type: "interface-started", callId, title }]),
        "interface.delta": ({ callId, text }) =>
          append({ type: "interface-delta", callId }, text, scope, failed),
        "interface.shown": ({ interfaceId, callId, title, program }) =>
          emitNow([{ type: "interface", interfaceId, callId, title, program }]),
        "interface.withdrawn": ({ callId }) => emitNow([{ type: "interface-withdrawn", callId }]),
        "tasks.updated": ({ tasks }) => emitNow([{ type: "tasks-updated", tasks }]),
        // SAFETY: a pending decision must not hold back the stream, or other tool updates and the denial of this request on cancel would wait on the user.
        "approval.requested": ({ requestId, request }) =>
          flush.pipe(
            Effect.andThen(
              Effect.forkIn(session.respond(requestId, options.approve(request)), scope),
            ),
          ),
        "generation.started": ({ sessionId }) =>
          emitNow([{ type: "run-usage", phase: options.phase, sessionId, report: null }]),
        "usage.reported": ({ report, sessionId }) =>
          emitNow([{ type: "run-usage", phase: options.phase, sessionId, report }]),
        "context.measured": ({ usage }) => emitNow([{ type: "context-usage", usage }]),
        notice: ({ level, text, source }) =>
          emitNow([
            { type: "notice", level, text, ...(source === undefined ? undefined : { source }) },
          ]),
        "turn.completed": () => endDrafts,
      }),
    );

  return {
    run: (session) =>
      Effect.gen(function* () {
        const scope = yield* Effect.scope;
        const failed = yield* Deferred.make<never, unknown>();

        yield* session.events.pipe(
          Stream.interruptWhen(Deferred.await(failed)),
          Stream.runForEach((event) => project(session, event, scope, failed)),
          Effect.tapCause(() => Effect.ignore(endDrafts)),
        );

        yield* flush;
      }),
    reply: () => ({ messageId, started, text: reply }),
    interject: (work) =>
      Semaphore.withPermit(
        lock,
        Effect.gen(function* () {
          yield* persistBuffer;
          const accepted = yield* work({ messageId, started, text: reply });

          if (accepted) {
            messageId = randomUUID();
            started = false;
            reply = "";
          }

          return accepted;
        }),
      ),
  };
}
