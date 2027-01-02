import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import { methods } from "@agentclientprotocol/sdk/unstable";
import { type AgentModel, EffortLevel } from "@chef/domain";
import { Option, Schema } from "effect";

import {
  type AgentConnection,
  type SelectOption,
  selectOptions,
  sessionOptions,
} from "./connection";

const effortScanLimit = 24;

const isEffortLevel = Schema.is(EffortLevel);

const CatalogModel = Schema.Struct({
  value: Schema.String,
  name: Schema.String,
  efforts: Schema.Array(EffortLevel),
});

export type CatalogModel = typeof CatalogModel.Type;

const Catalog = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Array(CatalogModel)));

export type Catalog = Readonly<Record<string, ReadonlyArray<CatalogModel>>>;

export const readCatalog = async (path: string): Promise<Catalog> =>
  Option.getOrElse(
    Schema.decodeUnknownOption(Catalog)(await readFile(path, "utf8").catch(() => "{}")),
    () => ({}),
  );

export async function writeCatalog(path: string, catalog: Catalog): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });

  const next = `${path}.${randomUUID()}`;

  await writeFile(next, JSON.stringify(catalog), { mode: 0o600 });
  await rename(next, path);
}

export const modelOption = (options: readonly SelectOption[]): SelectOption | undefined =>
  options.find(({ id, category }) => category === "model" || id === "model");

export const effortOption = (options: readonly SelectOption[]): SelectOption | undefined =>
  options.find(({ category }) => category === "thought_level");

export const effortValue = (option: SelectOption, effort: EffortLevel): string | undefined =>
  option.values.find(({ value }) => value === effort || (effort === "off" && value === "none"))
    ?.value;

const effortsOf = (options: readonly SelectOption[]): EffortLevel[] =>
  (effortOption(options)?.values ?? []).flatMap(({ value }) => {
    const level = value === "none" ? "off" : value;

    return isEffortLevel(level) ? [level] : [];
  });

export const ownModel = "default";

export async function offeredModels(
  connection: AgentConnection,
  { name: agentName, scansEfforts }: { readonly name: string; readonly scansEfforts: boolean },
  cwd: string,
  signal: AbortSignal,
): Promise<CatalogModel[]> {
  const { agent } = connection;
  const opened = await agent.request(methods.agent.session.new, {
    cwd,
    mcpServers: [],
  });

  const { sessionId } = opened;
  const initial = sessionOptions(opened);
  const models = modelOption(initial);

  if (!models || models.values.length === 0)
    return [{ value: ownModel, name: `${agentName} default`, efforts: effortsOf(initial) }];

  const scanned = scansEfforts && models.values.length <= effortScanLimit;
  const found: CatalogModel[] = [];

  for (const { value, name, description } of models.values) {
    signal.throwIfAborted();

    const options = scanned
      ? selectOptions(
          (
            await agent.request(methods.agent.session.setConfigOption, {
              sessionId,
              configId: models.id,
              value,
            })
          ).configOptions,
        )
      : initial;

    found.push({
      value,
      name: value === "default" && description ? `${name}: ${description.split(" · ")[0]}` : name,
      efforts: effortsOf(options),
    });
  }

  return found;
}

export const agentModel = (
  agent: { readonly id: string; readonly name: string },
  { value, name, efforts }: CatalogModel,
): AgentModel => ({
  id: `${agent.id}/${value}`,
  name,
  description: agent.id,
  reasoning: efforts.length > 0,
  effortLevels: [...efforts],
});

export function splitModel(
  model: string,
): { readonly agent: string; readonly value: string } | undefined {
  const slash = model.indexOf("/");

  return slash > 0 && slash < model.length - 1
    ? { agent: model.slice(0, slash), value: model.slice(slash + 1) }
    : undefined;
}
