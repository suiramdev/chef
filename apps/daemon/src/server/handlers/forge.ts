import type { Response } from "@chef/protocol";
import { Effect, Match } from "effect";

import { listTools } from "../../forge/cli-tools";
import {
  actOnForgeItem,
  compareForgeBranches,
  forgeCheckLog,
  forgeItem,
  forgeItemFiles,
  forgeItems,
  forgeRepositoryChoices,
  openPullRequest,
  searchForgeItems,
} from "../../forge/items";
import { listForgeRepositories } from "../../forge/repositories";
import { forgeStatus } from "../../forge/status";
import { attempt } from "../../shared/errors";
import { changed, commandsOf, sent, type CommandOf, type Handler } from "../exchange";

const types = ["tools", "forge-repositories", "forge-status", "set-forge-host-enabled"] as const;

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

    yield* attempt(() => store.setForgeHostEnabled(command.host, command.enabled));

    return changed;
  });

const itemTypes = [
  "forge-items",
  "search-forge-items",
  "forge-item",
  "forge-item-files",
  "forge-check-log",
  "act-on-forge-item",
  "forge-repository-choices",
  "compare-forge-branches",
  "open-pull-request",
] as const;

export const isForgeItemCommand = commandsOf(itemTypes);

export const forgeItemCommand: Handler<CommandOf<(typeof itemTypes)[number]>> = (
  { store, shutdown },
  { id, send },
  command,
) =>
  Match.value(command).pipe(
    Match.withReturnType<Effect.Effect<Response, unknown>>(),
    Match.when({ type: "forge-items" }, ({ scope }) =>
      attempt(() => forgeItems(store, scope)).pipe(
        Effect.map((found) => ({ id, type: "forge-items", forgeItems: found })),
      ),
    ),
    Match.when({ type: "search-forge-items" }, ({ projectId, query, kind }) =>
      attempt(() => searchForgeItems(store, projectId, query, kind)).pipe(
        Effect.map((found) => ({ id, type: "forge-items", forgeItems: found })),
      ),
    ),
    Match.when({ type: "forge-item" }, ({ item }) =>
      attempt(() => forgeItem(store, item)).pipe(
        Effect.map((found) => ({ id, type: "forge-item", item: found })),
      ),
    ),
    Match.when({ type: "forge-item-files" }, ({ item }) =>
      attempt(async () => forgeItemFiles(item)).pipe(
        Effect.map((found) => ({ id, type: "forge-item-files", ...found })),
      ),
    ),
    Match.when({ type: "forge-check-log" }, ({ item, url }) =>
      attempt(async () => forgeCheckLog(item, url)).pipe(
        Effect.map((log) => ({ id, type: "forge-check-log", log })),
      ),
    ),
    Match.when({ type: "act-on-forge-item" }, ({ item, action }) =>
      attempt(async () => actOnForgeItem(item, action)).pipe(
        Effect.map(() => ({ id, type: "ack" })),
      ),
    ),
    Match.when({ type: "forge-repository-choices" }, ({ repository }) =>
      attempt(async () => forgeRepositoryChoices(repository)).pipe(
        Effect.map((choices) => ({ id, type: "forge-repository-choices", choices })),
      ),
    ),
    Match.when({ type: "compare-forge-branches" }, ({ repository, base, head }) =>
      attempt(() => compareForgeBranches(store, repository, base, head, shutdown)).pipe(
        Effect.map((comparison) => ({ id, type: "forge-comparison", comparison })),
      ),
    ),
    Match.when({ type: "open-pull-request" }, (opening) =>
      attempt(() => openPullRequest(store, opening, shutdown)).pipe(
        Effect.map((opened) => ({ id, type: "pull-request-opened", ...opened })),
      ),
    ),
    Match.exhaustive,
    Effect.map((response) => {
      send(response);

      return sent;
    }),
  );
