import { randomUUID } from "node:crypto";

import type { ThreadEventInput } from "@chef/database";
import type { MessageAuthor } from "@chef/domain";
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
  // SAFETY: set when the reply is a bot's; Pi's replies stay unattributed, as they were before bots spoke.
  readonly author?: MessageAuthor;
  readonly replyLimit: number;
  readonly emit: (events: ReadonlyArray<EventBody>) => Effect.Effect<void, unknown>;
  readonly approve: (
    request: AgentApprovalRequest,
  ) => Effect.Effect<AgentApprovalDecision, unknown>;
  readonly ready?: (token: ResumeToken) => Effect.Effect<void, unknown>;
  readonly checkpoint?: (sessionId: string, checkpoint: string) => Effect.Effect<void, unknown>;
  // SAFETY: ends a message the agent sent, keeping the local images it embeds; without it the message ends bare.
  readonly end?: (messageId: string, text: string) => Effect.Effect<EventBody, unknown>;
  readonly coalescing?: Coalescing;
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

type DeltaType = "message-delta" | "thinking-delta";

export function makeEventProjector(options: ProjectorOptions): EventProjector {
  const { window, size } = options.coalescing ?? deltaCoalescing;
  const lock = Semaphore.makeUnsafe(1);
  let messageId = options.messageId;
  let started = false;
  let reply = "";
  let buffered: { readonly type: DeltaType; text: string } | undefined;
  // SAFETY: each flush starts a new epoch, so a stale window timer never persists a later buffer early.
  let epoch = 0;

  const delta = (type: DeltaType, text: string): EventBody =>
    type === "message-delta" ? { type, messageId, text } : { type: "thinking-delta", text };

  // SAFETY: callers hold the lock, so a timer and the stream never persist the same buffer twice.
  const persistBuffer = Effect.suspend(() => {
    const pending = buffered;
    const events: EventBody[] = [];

    buffered = undefined;
    epoch += 1;

    for (let offset = 0; pending && offset < pending.text.length; offset += deltaTextLimit)
      events.push(delta(pending.type, pending.text.slice(offset, offset + deltaTextLimit)));

    return events.length ? options.emit(events) : Effect.void;
  });

  const flush = Semaphore.withPermit(lock, persistBuffer);

  const emitNow = (events: ReadonlyArray<EventBody>) =>
    Semaphore.withPermit(lock, Effect.andThen(persistBuffer, options.emit(events)));

  // SAFETY: a sent message is whole when it arrives, so it starts, fills and ends in one write, under an id of its own; the reply the agent may still be writing keeps its id.
  const sendMessage = (text: string) =>
    Semaphore.withPermit(
      lock,
      Effect.gen(function* () {
        yield* persistBuffer;
        const id = randomUUID();
        const chunks: EventBody[] = [];

        for (let offset = 0; offset < text.length; offset += deltaTextLimit)
          chunks.push({
            type: "message-delta",
            messageId: id,
            text: text.slice(offset, offset + deltaTextLimit),
          });

        const end = options.end
          ? yield* options.end(id, text)
          : { type: "message-end" as const, messageId: id };

        yield* options.emit([
          options.author
            ? {
                type: "message-start",
                messageId: id,
                role: "assistant",
                author: options.author,
                sent: true,
              }
            : { type: "message-start", messageId: id, role: "assistant", sent: true },
          ...chunks,
          end,
        ]);
      }),
    );

  const append = (
    type: DeltaType,
    text: string,
    scope: Scope.Scope,
    failed: Deferred.Deferred<never, unknown>,
  ) =>
    Semaphore.withPermit(
      lock,
      Effect.gen(function* () {
        if (!text) return;
        if (buffered && buffered.type !== type) yield* persistBuffer;

        if (type === "message-delta") {
          if (!started) {
            yield* options.emit([
              options.author
                ? { type: "message-start", messageId, role: "assistant", author: options.author }
                : { type: "message-start", messageId, role: "assistant" },
            ]);

            started = true;
          }

          if (reply.length < options.replyLimit)
            reply += text.slice(0, options.replyLimit - reply.length);
        }

        if (buffered) buffered.text += text;
        else {
          const scheduled = epoch;

          buffered = { type, text };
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
        "message.delta": ({ text }) => append("message-delta", text, scope, failed),
        "message.sent": ({ text }) => sendMessage(text),
        "reasoning.delta": ({ text }) => append("thinking-delta", text, scope, failed),
        "tool.updated": ({ activity }) => emitNow([{ type: "tool-activity", ...activity }]),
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
        notice: ({ level, text }) => emitNow([{ type: "notice", level, text }]),
        "turn.completed": () => flush,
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
          Effect.tapCause(() => Effect.ignore(flush)),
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
