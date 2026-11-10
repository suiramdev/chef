import type { Response } from "@chef/protocol";
import { Effect, Match } from "effect";

import { listTools } from "../../forge/cli-tools";
import { forgeItems } from "../../forge/items";
import { listForgeRepositories } from "../../forge/repositories";
import { forgeStatus } from "../../forge/status";
import { attempt } from "../../shared/errors";
import { changed, commandsOf, sent, type CommandOf, type Handler } from "../exchange";

const types = [
  "tools",
  "forge-repositories",
  "forge-status",
  "forge-items",
  "set-forge-host-enabled",
] as const;

export const isForgeCommand = commandsOf(types);

export const forgeCommand: Handler<CommandOf<(typeof types)[number]>> = (
  { store },
  { id, send },
  command,
) =>
  Effect.gen(function* () {
    if (
      command.type === "tools" ||
      command.type === "forge-repositories" ||
      command.type === "forge-status"
    ) {
      const response: Response = yield* Match.value(command).pipe(
        Match.withReturnType<Effect.Effect<Response, unknown>>(),
        Match.when({ type: "tools" }, () =>
          attempt(() => listTools()).pipe(Effect.map((tools) => ({ id, type: "tools", tools }))),
        ),
        Match.when({ type: "forge-status" }, ({ provider }) =>
          attempt(() => forgeStatus(provider)).pipe(
            Effect.map((status) => ({ id, type: "forge-status", status })),
          ),
        ),
        Match.when({ type: "forge-repositories" }, ({ query }) =>
          attempt(() => listForgeRepositories(query)).pipe(
            Effect.map((page) => ({ id, type: "forge-repositories", page })),
          ),
        ),
        Match.exhaustive,
      );

      send(response);

      return sent;
    }

    if (command.type === "forge-items") {
      const { projects } = yield* attempt(() => store.snapshot());
      const items = yield* attempt(() => forgeItems(projects));

      send({ id, type: "forge-items", forgeItems: items });

      return sent;
    }

    yield* attempt(() => store.setForgeHostEnabled(command.host, command.enabled));

    return changed;
  });
