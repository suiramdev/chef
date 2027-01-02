import { Effect, Match } from "effect";

import { attempt } from "../../shared/errors";
import { commandsOf, sent, type CommandOf, type Handler } from "../exchange";

const types = [
  "stage-attachment",
  "attachment-content",
  "thread",
  "agent-chat",
  "search-messages",
  "start-mission",
  "send-message",
  "send-agent-message",
  "react-to-message",
  "remove-reaction",
  "cancel-run",
  "rewind-thread",
  "fork-mission",
  "respond-approval",
] as const;

export const isThreadCommand = commandsOf(types);

export const threadCommand: Handler<CommandOf<(typeof types)[number]>> = (
  { store, threads, broadcast, readSnapshot },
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
        threads.attachmentContent(command.missionId, command.threadId, command.attachmentId),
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

    if (command.type === "agent-chat") {
      const chat = yield* attempt(() => threads.agentChat(command.botId, command.before));
      send({ id, type: "agent-chat-state", ...chat });

      return sent;
    }

    if (command.type === "search-messages") {
      const matches = yield* attempt(() =>
        store.searchMessages(command.query, command.missionsOnly),
      );

      send({ id, type: "message-matches", ...matches });

      return sent;
    }

    if (command.type === "send-agent-message") {
      const sentTo = yield* attempt(() => threads.sendToAgent(command));
      send({ id, type: "agent-message-sent", botId: command.botId, ...sentTo });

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

    if (command.type === "fork-mission") {
      const mission = yield* attempt(async () =>
        threads.fork(
          command.missionId,
          await threads.target(command.missionId, command.threadId),
          command.messageId,
        ),
      );

      const snapshot = yield* attempt(() => readSnapshot());
      send({ id, type: "mission-started", missionId: mission.id, threadId: mission.id, snapshot });
      broadcast({ type: "snapshot-changed", snapshot });

      return sent;
    }

    const delivery = yield* Match.value(command).pipe(
      Match.when({ type: "send-message" }, (message) => attempt(() => threads.send(message))),
      Match.when({ type: "react-to-message" }, (reaction) =>
        attempt(() => threads.react(reaction)),
      ),
      Match.when({ type: "remove-reaction" }, (reaction) =>
        attempt(() => threads.removeReaction(reaction)),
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
            approval.credentials,
          ),
        ),
      ),
      Match.exhaustive,
    );

    send(delivery ? { id, type: "thread-ack", delivery } : { id, type: "thread-ack" });

    return sent;
  });
