import { Effect, Match } from "effect";

import { attempt } from "../../shared/errors";
import { commandsOf, sent, type CommandOf, type Handler } from "../exchange";

const types = ["plugins", "set-plugin-enabled", "set-plugin-order", "plugin-file"] as const;

export const isPluginCommand = commandsOf(types);

export const pluginCommand: Handler<CommandOf<(typeof types)[number]>> = (
  { plugins },
  { id, send },
  command,
) =>
  Match.value(command).pipe(
    Match.when({ type: "plugins" }, () =>
      Effect.map(
        attempt(() => plugins.list()),
        (list) => send({ id, type: "plugins", plugins: list }),
      ),
    ),
    Match.when({ type: "set-plugin-enabled" }, (input) =>
      Effect.map(
        attempt(() => plugins.setEnabled(input.id, input.enabled)),
        (list) => send({ id, type: "plugins", plugins: list }),
      ),
    ),
    Match.when({ type: "set-plugin-order" }, (input) =>
      Effect.map(
        attempt(() => plugins.setOrder(input.ids)),
        (list) => send({ id, type: "plugins", plugins: list }),
      ),
    ),
    Match.when({ type: "plugin-file" }, (input) =>
      Effect.map(
        attempt(() => plugins.file(input.id, input.digest, input.path)),
        (file) => send({ id, type: "plugin-file", ...file }),
      ),
    ),
    Match.exhaustive,
    Effect.as(sent),
  );
