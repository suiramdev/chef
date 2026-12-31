import type { Response } from "@chef/protocol";
import { Effect, Match } from "effect";

import { attempt } from "../../shared/errors";
import { commandsOf, sent, type CommandOf, type Handler } from "../exchange";

const types = [
  "reading-guide",
  "write-reading-guide",
  "stop-reading-guide",
  "ask-reading-guide",
] as const;

export const isReadingGuideCommand = commandsOf(types);

export const readingGuideCommand: Handler<CommandOf<(typeof types)[number]>> = (
  { readingGuides },
  { id, send },
  command,
) =>
  Effect.gen(function* () {
    const guide = yield* attempt(() =>
      Match.value(command).pipe(
        Match.when({ type: "reading-guide" }, ({ item }) => readingGuides.read(item)),
        Match.when({ type: "write-reading-guide" }, (write) => readingGuides.write(write)),
        Match.when({ type: "stop-reading-guide" }, ({ item }) => readingGuides.stop(item)),
        Match.when({ type: "ask-reading-guide" }, (ask) => readingGuides.ask(ask)),
        Match.exhaustive,
      ),
    );

    send({ id, type: "reading-guide", guide } satisfies Response);

    return sent;
  });
