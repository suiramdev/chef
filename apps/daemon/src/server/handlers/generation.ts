import { Effect } from "effect";

import { attempt } from "../../shared/errors";
import { commandsOf, sent, type CommandOf, type Handler } from "../exchange";

const types = [
  "rephrase-prompt",
  "cancel-rephrase",
  "improve-draft",
  "cancel-draft-improvement",
  "generate-commit-message",
  "cancel-commit-message",
  "cook-assistant-turn",
  "cancel-cook-assistant-turn",
] as const;

export const isGenerationCommand = commandsOf(types);

export const generationCommand: Handler<CommandOf<(typeof types)[number]>> = (
  { rephraser, draftAssistant, commitMessages, cookAssistant, broadcast, readSnapshot },
  { id, send },
  command,
) =>
  Effect.gen(function* () {
    if (command.type === "rephrase-prompt") {
      const rephrased = yield* attempt(() => rephraser.rephrase(command));
      send({ id, type: "prompt-rephrased", ...rephrased });

      return sent;
    }

    if (command.type === "cancel-rephrase") {
      rephraser.cancel(command.rephraseId);
      send({ id, type: "rephrase-cancelled" });

      return sent;
    }

    if (command.type === "improve-draft") {
      yield* attempt(() => draftAssistant.start(command));
      const snapshot = yield* attempt(readSnapshot);
      send({ id, type: "snapshot", snapshot });
      broadcast({ type: "snapshot-changed", snapshot });

      return sent;
    }

    if (command.type === "cancel-draft-improvement") {
      const changed = draftAssistant.cancel(command.requestId);
      send({ id, type: "draft-improvement-cancelled" });

      if (changed) broadcast({ type: "snapshot-changed", snapshot: yield* attempt(readSnapshot) });

      return sent;
    }

    if (command.type === "generate-commit-message") {
      const message = yield* attempt(() => commitMessages.write(command));
      send({ id, type: "commit-message-generated", message });

      return sent;
    }

    if (command.type === "cancel-commit-message") {
      commitMessages.cancel(command.requestId);
      send({ id, type: "commit-message-cancelled" });

      return sent;
    }

    if (command.type === "cook-assistant-turn") {
      const turn = yield* attempt(() => cookAssistant.turn(command));
      send({ id, type: "cook-assistant-replied", turn });

      return sent;
    }

    cookAssistant.cancel(command.requestId);
    send({ id, type: "cook-assistant-turn-cancelled" });

    return sent;
  });
