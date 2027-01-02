import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import { Effect, Option, Schema } from "effect";
import { log } from "evlog";

import { type CliAgent, describeAgent, launchEnvironment } from "./cli-agent";

const CustomAgent = Schema.Struct({
  id: Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]{0,39}$/)),
  name: Schema.NonEmptyString,
  command: Schema.NonEmptyString,
  args: Schema.optional(Schema.Array(Schema.String)),
  website: Schema.optional(Schema.String),
});

export type CustomAgent = typeof CustomAgent.Type;

export type CustomAgents = ReadonlyArray<CustomAgent>;

export class CustomAgentError extends Error {}

export interface CustomAgentChange {
  readonly providerId?: string | undefined;
  readonly name: string;
  readonly command: string;
  readonly args: ReadonlyArray<string>;
}

const decodeCustomAgents = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Array(CustomAgent)),
);

export function readCustomAgents(path: string): CustomAgents | undefined {
  if (!existsSync(path)) return [];

  const agents = Effect.runSync(
    Effect.try(() => readFileSync(path, "utf8")).pipe(
      Effect.map((text) => Option.getOrUndefined(decodeCustomAgents(text))),
      Effect.orElseSucceed(() => undefined),
    ),
  );

  if (!agents) log.warn({ action: "custom_agents_unreadable", path });

  return agents;
}

export async function writeCustomAgents(path: string, agents: CustomAgents): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });

  const next = `${path}.${randomUUID()}`;

  await writeFile(next, `${JSON.stringify(agents, null, 2)}\n`, { mode: 0o600 });
  await rename(next, path);
}

function newId(name: string, taken: ReadonlySet<string>): string {
  const words = name
    .normalize("NFKD")
    .toLowerCase()
    .replaceAll(/\p{M}/gu, "")
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^[^a-z]+|-+$/g, "")
    .slice(0, 32);

  const base = words || "agent";

  for (let number = 1; ; number += 1) {
    const id = number === 1 ? base : `${base}-${number}`;

    if (!taken.has(id)) return id;
  }
}

export function withCustomAgent(
  agents: CustomAgents,
  builtIn: ReadonlySet<string>,
  { providerId, ...change }: CustomAgentChange,
): { readonly id: string; readonly agents: CustomAgents } {
  const settings = { ...change, name: change.name.trim(), command: change.command.trim() };

  if (providerId === undefined) {
    const id = newId(settings.name, new Set([...builtIn, ...agents.map((agent) => agent.id)]));

    return { id, agents: [...agents, { id, ...settings }] };
  }

  if (!agents.some(({ id }) => id === providerId))
    throw new CustomAgentError("This agent was removed. Add it again.");

  return {
    id: providerId,
    agents: agents.map((agent) => (agent.id === providerId ? { ...agent, ...settings } : agent)),
  };
}

export const customAgent = ({
  id,
  name,
  command,
  args = [],
  website = "",
}: CustomAgent): CliAgent =>
  describeAgent({
    id,
    name,
    binary: command.startsWith("~/") ? join(homedir(), command.slice(2)) : command,
    variable: undefined,
    installUrl: website,
    custom: { command, args },
    approvals: "best-effort",
    launch: (options) => ({
      command: options.binary,
      args,
      environment: launchEnvironment({ profileVariable: null, credentials: [] }, options),
    }),
  });
