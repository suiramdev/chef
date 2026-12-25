import { Effect, Match } from "effect";

import { attempt } from "../../shared/errors";
import { commandsOf, sent, type CommandOf, type Handler } from "../exchange";

const types = [
  "marketplace",
  "read-marketplace-file",
  "install-marketplace-entry",
  "update-marketplace-entry",
  "remove-marketplace-entry",
] as const;

export const isMarketplaceCommand = commandsOf(types);

export const marketplaceCommand: Handler<CommandOf<(typeof types)[number]>> = (
  { marketplace, threads, refreshSessions, snapshotChanged },
  { id, send },
  command,
) =>
  Effect.gen(function* () {
    if (command.type === "read-marketplace-file") {
      const content = yield* attempt(() => marketplace.readFile(command));

      send({ id, type: "marketplace-file", path: command.path, content });

      return sent;
    }

    if (command.type !== "marketplace")
      yield* attempt(() =>
        Match.value(command).pipe(
          Match.when({ type: "install-marketplace-entry" }, (input) => marketplace.install(input)),
          Match.when({ type: "update-marketplace-entry" }, (input) => marketplace.update(input)),
          Match.when({ type: "remove-marketplace-entry" }, (input) =>
            marketplace.remove(input, (botId) => threads.deleteAgent(botId)),
          ),
          Match.exhaustive,
        ),
      ).pipe(
        Effect.ensuring(
          Effect.promise(async () => {
            refreshSessions();
            await snapshotChanged();
          }),
        ),
      );

    const catalog = yield* attempt(() =>
      marketplace.catalog({ retry: command.type === "marketplace" && command.retry === true }),
    );

    send({ id, type: "marketplace", catalog });

    return sent;
  });
