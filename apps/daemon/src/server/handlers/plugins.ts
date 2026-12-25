import { Effect, Match } from "effect";

import { pluginCallAllowed } from "../../remote/access";
import { attempt } from "../../shared/errors";
import { commandsOf, sent, type CommandOf, type Handler } from "../exchange";

const types = [
  "plugins",
  "set-plugin-enabled",
  "set-plugin-order",
  "plugin-file",
  "call-plugin",
  "set-plugin-safe-mode",
  "plugin-updates",
] as const;

export const isPluginCommand = commandsOf(types);

export const pluginCommand: Handler<CommandOf<(typeof types)[number]>> = (
  { plugins, daemonParts, piExtensions },
  { id, send, connection },
  command,
) =>
  Match.value(command).pipe(
    Match.when({ type: "plugins" }, () =>
      Effect.map(
        attempt(() => plugins.list()),
        (list) =>
          send({ id, type: "plugins", plugins: list, daemonSafeMode: daemonParts.safeMode }),
      ),
    ),
    Match.when({ type: "set-plugin-safe-mode" }, ({ on }) =>
      Effect.map(
        attempt(async () => {
          await daemonParts.setSafeMode(on);

          return plugins.list();
        }),
        (list) =>
          send({ id, type: "plugins", plugins: list, daemonSafeMode: daemonParts.safeMode }),
      ),
    ),
    Match.when({ type: "call-plugin" }, (input) =>
      Effect.map(
        attempt(() =>
          daemonParts.call(input.id, input.method, input.input, (access) =>
            pluginCallAllowed(connection, access),
          ),
        ),
        (output) =>
          send(
            output === undefined
              ? {
                  id,
                  type: "error",
                  message: `This device isn't allowed to call ${input.method} of ${input.id}.`,
                  code: "forbidden",
                }
              : { id, type: "plugin-result", output },
          ),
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
    Match.when({ type: "plugin-updates" }, ({ sources }) =>
      Effect.map(
        attempt(() => piExtensions.describeUpdates(sources)),
        (updates) => send({ id, type: "plugin-updates", updates }),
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
