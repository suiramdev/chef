import { Effect, Match } from "effect";

import { attempt } from "../../shared/errors";
import { commandsOf, sent, type CommandOf, type Handler } from "../exchange";

const types = [
  "stage-attachment",
  "attachment-content",
  "thread",
  "start-mission",
  "create-thread",
  "send-message",
  "steer-queued-prompt",
  "remove-queued-prompt",
  "move-queued-prompt",
  "resume-queued-prompts",
  "clear-queued-prompts",
  "cancel-run",
  "rewind-thread",
  "respond-approval",
  "restart-conversation",
] as const;

export const isThreadCommand = commandsOf(types);

export const threadCommand: Handler<CommandOf<(typeof types)[number]>> = (
  { store, threads, broadcast, readSnapshot, snapshotChanged },
  { id, send },
  command,
) =>
  Effect.gen(function* () {
    if (command.type === "stage-attachment") {
      const attachment = yield* attempt(() => threads.stageAttachment(command));
      send({ id, type: "attachment-staged", attachment });

      return sent;
    }

    if (command.type === "attachment-content") {
      const content = yield* attempt(() =>
        threads.attachmentContent(command.missionId, command.attachmentId),
      );

      send({ id, type: "attachment-content", ...content });

      return sent;
    }

    if (command.type === "thread") {
      const state = yield* attempt(() =>
        threads.replay(command.missionId, command.threadId, command.after),
      );

      send({ id, type: "thread-state", ...state });

      return sent;
    }

    if (command.type === "start-mission") {
      const mission = yield* attempt(() => threads.start(command));

      const { draftId } = command;

      if (draftId)
        yield* attempt(() => store.markDraftLaunched(draftId, mission.id)).pipe(Effect.ignore);

      const snapshot = yield* attempt(() => readSnapshot());
      send({
        id,
        type: "mission-started",
        missionId: mission.id,
        threadId: mission.id,
        snapshot,
      });

      broadcast({ type: "snapshot-changed", snapshot });

      return sent;
    }

    if (command.type === "create-thread") {
      const threadId = yield* attempt(() => threads.create(command.missionId));

      // SAFETY: the new conversation is listed in the snapshot, so every client's conversation picker learns about it.
      yield* attempt(snapshotChanged);
      send({ id, type: "thread-created", missionId: command.missionId, threadId });

      return sent;
    }

    const delivery = yield* Match.value(command).pipe(
      Match.when({ type: "send-message" }, (message) => attempt(() => threads.send(message))),
      Match.when({ type: "steer-queued-prompt" }, (queued) =>
        attempt(async () =>
          threads.steerQueued(
            await threads.target(queued.missionId, queued.threadId),
            queued.promptId,
          ),
        ),
      ),
      Match.when({ type: "resume-queued-prompts" }, (queue) =>
        attempt(async () =>
          threads.resumeQueued(await threads.target(queue.missionId, queue.threadId)),
        ),
      ),
      Match.when({ type: "clear-queued-prompts" }, (queue) =>
        attempt(async () =>
          threads.clearQueued(await threads.target(queue.missionId, queue.threadId)),
        ),
      ),
      Match.when({ type: "remove-queued-prompt" }, (queued) =>
        attempt(async () =>
          threads.removeQueued(
            await threads.target(queued.missionId, queued.threadId),
            queued.promptId,
          ),
        ),
      ),
      Match.when({ type: "move-queued-prompt" }, (queued) =>
        attempt(async () =>
          threads.moveQueued(
            await threads.target(queued.missionId, queued.threadId),
            queued.promptId,
            queued.toIndex,
          ),
        ),
      ),
      Match.when({ type: "cancel-run" }, (run) =>
        attempt(async () => threads.cancel(await threads.target(run.missionId, run.threadId))),
      ),
      Match.when({ type: "rewind-thread" }, (rewind) =>
        attempt(async () =>
          threads.rewind(
            rewind.missionId,
            await threads.target(rewind.missionId, rewind.threadId),
            rewind.messageId,
          ),
        ),
      ),
      Match.when({ type: "respond-approval" }, (approval) =>
        attempt(async () =>
          threads.respond(
            await threads.target(approval.missionId, approval.threadId),
            approval.approvalId,
            approval.decision,
            approval.answers,
            approval.scope,
          ),
        ),
      ),
      Match.when({ type: "restart-conversation" }, (conversation) =>
        attempt(() =>
          threads.restartConversation(conversation.missionId, conversation.conversationId),
        ),
      ),
      Match.exhaustive,
    );

    send(delivery ? { id, type: "thread-ack", delivery } : { id, type: "thread-ack" });

    return sent;
  });
