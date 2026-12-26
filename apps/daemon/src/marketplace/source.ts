import { readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";

import {
  ListedAgent,
  ListedChefPlugin,
  type MarketplaceAgent,
  MarketplaceCategory,
  type MarketplacePack,
  MarketplacePackEntry,
  MarketplacePlugin,
  type MarketplaceSkill,
  MarketplaceSkillEntry,
  type Skill,
} from "@chef/domain";
import { Option, Schema } from "effect";
import { log } from "evlog";

import { sdkProblem } from "../plugins/sdk-version";
import { locateSkillsIn } from "../skills/locate";
import { filesIn } from "./folders";

const Entries = Schema.Array(Schema.Unknown);

const decodeListing = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      schemaVersion: Schema.Literal(1),
      catalogVersion: Schema.NonEmptyString,
      categories: Entries,
      agents: Entries,
      skills: Entries,
      packs: Entries,
      plugins: Entries,
      chefPlugins: Schema.optional(Entries),
    }),
  ),
);

const decodeCategory = Schema.decodeUnknownOption(MarketplaceCategory);
const decodeAgent = Schema.decodeUnknownOption(ListedAgent);
const decodeSkill = Schema.decodeUnknownOption(MarketplaceSkillEntry);
const decodePack = Schema.decodeUnknownOption(MarketplacePackEntry);
const decodePlugin = Schema.decodeUnknownOption(MarketplacePlugin);
const decodeChefPlugin = Schema.decodeUnknownOption(ListedChefPlugin);

export type SourceAgent = ListedAgent & {
  readonly instructions: MarketplaceAgent["instructions"];
};

export type SourceSkill = Skill & { readonly directory: string };

export interface MarketplaceSource {
  readonly version: string;
  readonly categories: ReadonlyArray<MarketplaceCategory>;
  readonly agents: ReadonlyArray<SourceAgent>;
  readonly skills: ReadonlyArray<MarketplaceSkill>;
  readonly packs: ReadonlyArray<MarketplacePack>;
  readonly plugins: ReadonlyArray<MarketplacePlugin>;
  readonly bundles: ReadonlyMap<string, ReadonlyArray<SourceSkill>>;
  readonly directory: string;
}

async function skillBundle(directory: string, slug: string): Promise<ReadonlyArray<SourceSkill>> {
  const [skill] = (await locateSkillsIn(directory)).filter((item) => item.name === slug);

  if (!skill || basename(skill.directory) !== slug)
    throw new Error(`The Marketplace skill ${slug} has no SKILL.md with that name.`);

  return [skill];
}

async function packBundle(directory: string, slug: string): Promise<ReadonlyArray<SourceSkill>> {
  const root = join(directory, "packs", slug, "skills");
  const skills = await locateSkillsIn(root);

  if (skills.length === 0 || skills.length !== (await readdir(root)).length)
    throw new Error(`The Marketplace pack ${slug} has a folder without a valid SKILL.md.`);

  return skills.toSorted((left, right) => left.name.localeCompare(right.name));
}

async function readable<Entry, Value>(
  kind: string,
  entries: ReadonlyArray<Option.Option<Entry>>,
  read: (entry: Entry) => Promise<Value>,
): Promise<ReadonlyArray<Value>> {
  const values = await Promise.all(
    entries.map(async (entry) => {
      if (Option.isNone(entry)) return [];

      return read(entry.value).then(
        (value) => [value],
        (cause: unknown) => {
          log.warn({ action: "marketplace_entry_unreadable", kind, reason: String(cause) });

          return [];
        },
      );
    }),
  );

  const found = values.flat();

  if (found.length < entries.length)
    log.warn({
      action: "marketplace_entries_skipped",
      kind,
      skipped: entries.length - found.length,
    });

  return found;
}

export async function readMarketplace(directory: string): Promise<MarketplaceSource> {
  const listing = decodeListing(await readFile(join(directory, "catalog.json"), "utf8"));
  const bundles = new Map<string, ReadonlyArray<SourceSkill>>();

  const skills = await readable(
    "skill",
    listing.skills.map((entry) => decodeSkill(entry)),
    async (skill) => {
      const folder = join(directory, "skills", skill.slug);
      const files = await filesIn(folder);

      bundles.set(skill.slug, await skillBundle(join(directory, "skills"), skill.slug));

      return { ...skill, files };
    },
  );

  const packs = await readable(
    "pack",
    listing.packs.map((entry) => decodePack(entry)),
    async (pack) => {
      const bundle = await packBundle(directory, pack.slug);

      bundles.set(pack.slug, bundle);

      return { ...pack, skills: bundle.map(({ name, description }) => ({ name, description })) };
    },
  );

  const agents = await readable(
    "agent",
    listing.agents.map((entry) => decodeAgent(entry)),
    async (agent) => {
      const missing = agent.requires.find((required) => !bundles.has(required));

      if (missing !== undefined)
        throw new Error(
          `The Marketplace agent ${agent.slug} requires ${missing}, which isn't here.`,
        );

      const instructions = await readFile(join(directory, "agents", `${agent.slug}.md`), "utf8");

      return { ...agent, instructions: instructions.trim() };
    },
  );

  const plugins = await readable(
    "plugin",
    listing.plugins.map((entry) => decodePlugin(entry)),
    async (plugin) => plugin,
  );

  const chefPlugins = await readable(
    "chef-plugin",
    (listing.chefPlugins ?? []).map((entry) => decodeChefPlugin(entry)),
    async ({ sdk, ...plugin }) => (sdkProblem(sdk) === null ? [plugin] : []),
  );

  const taken = new Set(plugins.map(({ slug }) => slug));
  const allPlugins = [...chefPlugins.flat().filter(({ slug }) => !taken.has(slug)), ...plugins];

  if (agents.length + skills.length + packs.length + allPlugins.length === 0)
    throw new Error("The Marketplace lists nothing Chef can read.");

  return {
    version: listing.catalogVersion,
    categories: listing.categories.flatMap((entry) => Option.toArray(decodeCategory(entry))),
    agents,
    skills,
    packs,
    plugins: allPlugins,
    bundles,
    directory,
  };
}
