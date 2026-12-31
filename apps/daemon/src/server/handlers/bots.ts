import { Effect } from "effect";

import { attempt } from "../../shared/errors";
import { changed, commandsOf, sent, type CommandOf, type Handler } from "../exchange";

const types = [
  "list-bots",
  "create-bot",
  "update-bot",
  "archive-bot",
  "delete-bot",
  "reorder-bots",
  "set-default-bot",
] as const;

export const isBotCommand = commandsOf(types);

export const botCommand: Handler<CommandOf<(typeof types)[number]>> = (
  { bots, threads, broadcast, readSnapshot },
  { id, send },
  command,
) =>
  Effect.gen(function* () {
    if (command.type === "list-bots") {
      send({ id, type: "bots", bots: yield* attempt(() => bots.list()) });

      return sent;
    }

    if (command.type === "create-bot") {
      const { type: _, memory = [], ...input } = command;
      const bot = yield* attempt(() =>
        threads.withAgentMemory(memory, (botId) => bots.create(input, botId)),
      );

      send({ id, type: "bot", bot });
      broadcast({ type: "snapshot-changed", snapshot: yield* attempt(readSnapshot) });

      return sent;
    }

    if (command.type === "update-bot") {
      const { type: _, botId, ...patch } = command;
      yield* attempt(() => bots.update(botId, patch));
    } else if (command.type === "archive-bot") {
      yield* attempt(() => bots.setArchived(command.botId, command.archived));
    } else if (command.type === "delete-bot") {
      yield* attempt(() => threads.deleteAgent(command.botId));
    } else if (command.type === "reorder-bots") {
      yield* attempt(() => bots.reorder(command.botIds));
    } else {
      yield* attempt(() => bots.setDefault(command.botId));
    }

    return changed;
  });
