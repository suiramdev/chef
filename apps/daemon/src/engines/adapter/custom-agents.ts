import { readFileSync } from "node:fs";

import { Effect, Option, Schema } from "effect";
import { log } from "evlog";

import { type CliAgent, describeAgent, launchEnvironment } from "./cli-agent";

const CustomAgents = Schema.fromJsonString(
  Schema.Array(
    Schema.Struct({
      id: Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]{0,39}$/)),
      name: Schema.NonEmptyString,
      command: Schema.NonEmptyString,
      args: Schema.optional(Schema.Array(Schema.String)),
      website: Schema.optional(Schema.String),
    }),
  ),
);

const decodeCustomAgents = Schema.decodeUnknownOption(CustomAgents);

export function readCustomAgents(path: string, taken: ReadonlySet<string>): CliAgent[] {
  const text = Effect.runSync(
    Effect.try(() => readFileSync(path, "utf8")).pipe(Effect.orElseSucceed(() => undefined)),
  );

  if (text === undefined) return [];

  const agents = Option.getOrUndefined(decodeCustomAgents(text));

  if (!agents) {
    log.warn({ action: "custom_agents_unreadable", path });

    return [];
  }

  const ids = new Set(taken);

  return agents.flatMap(({ id, name, command, args = [], website = "" }) => {
    if (ids.has(id)) {
      log.warn({ action: "custom_agent_skipped", agent: id, reason: "This id is taken." });

      return [];
    }

    ids.add(id);

    return [
      describeAgent({
        id,
        name,
        binary: command,
        variable: undefined,
        installUrl: website,
        approvals: "best-effort",
        launch: (options) => ({
          command: options.binary,
          args,
          environment: launchEnvironment({ profileVariable: null, credentials: [] }, options),
        }),
      }),
    ];
  });
}
