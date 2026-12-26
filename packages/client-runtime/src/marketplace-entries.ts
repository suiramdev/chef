import type {
  Bot,
  MarketplaceAgent,
  MarketplaceAgentField,
  MarketplaceCatalog,
  MarketplaceInstall,
  MarketplacePack,
  MarketplacePlugin,
  MarketplaceSkill,
  PiExtensionCatalog,
  PiExtensionEntry,
  PiPackage,
} from "@chef/domain";

import { packageName } from "./pi-package-name";

export type AgentInstall = Extract<MarketplaceInstall, { kind: "agent" }>;

export type SkillsInstall = Exclude<MarketplaceInstall, AgentInstall>;

export type SkillEntry =
  | (MarketplaceSkill & { readonly kind: "skill" })
  | (MarketplacePack & { readonly kind: "pack" });

export type PluginState = {
  readonly extensions: ReadonlyArray<PiExtensionEntry>;
  readonly pkg: PiPackage | null;
  readonly installed: boolean;
};

export const isRetired = (
  catalog: MarketplaceCatalog | undefined,
  entry: { readonly slug: string } | undefined,
) => entry === undefined && catalog !== undefined && (catalog.hosted ?? "ready") === "ready";

export const agentInstall = (catalog: MarketplaceCatalog, slug: string) =>
  catalog.installs.find(
    (install): install is AgentInstall => install.kind === "agent" && install.slug === slug,
  );

export const skillsInstall = (catalog: MarketplaceCatalog, slug: string) =>
  catalog.installs.find(
    (install): install is SkillsInstall => install.kind !== "agent" && install.slug === slug,
  );

export const skillEntries = (catalog: MarketplaceCatalog): ReadonlyArray<SkillEntry> => [
  ...catalog.packs.map((pack) => ({ ...pack, kind: "pack" as const })),
  ...catalog.skills.map((skill) => ({ ...skill, kind: "skill" as const })),
];

export const outdated = (
  entry: { readonly version: string } | undefined,
  install: { readonly version: string } | undefined,
) => entry !== undefined && install !== undefined && entry.version !== install.version;

export function pluginState(
  plugin: MarketplacePlugin,
  plugins: PiExtensionCatalog | undefined,
): PluginState {
  const pkg =
    plugins?.packages.find(
      (item) => !item.local && packageName(item.source) === packageName(plugin.source),
    ) ?? null;

  return {
    extensions: pkg
      ? (plugins?.extensions.filter((extension) => extension.source === pkg.source) ?? [])
      : [],
    pkg,
    installed: pkg !== null,
  };
}

export const updateCount = (
  catalog: MarketplaceCatalog | undefined,
  plugins: PiExtensionCatalog | undefined,
) =>
  (catalog
    ? catalog.agents.filter((agent) => outdated(agent, agentInstall(catalog, agent.slug))).length +
      skillEntries(catalog).filter((entry) => outdated(entry, skillsInstall(catalog, entry.slug)))
        .length
    : 0) + (plugins?.packages.filter((pkg) => pkg.updateAvailable).length ?? 0);

export const matches = (query: string, ...texts: ReadonlyArray<string>) =>
  query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => texts.some((text) => text.toLowerCase().includes(word)));

export const agentMatches = (query: string, agent: MarketplaceAgent) =>
  matches(query, agent.name, agent.title, agent.summary, agent.description);

export const skillMatches = (query: string, entry: SkillEntry) =>
  matches(
    query,
    entry.slug,
    entry.summary,
    entry.description,
    ...(entry.kind === "pack" ? entry.skills.map((skill) => skill.name) : []),
  );

export const pluginMatches = (query: string, plugin: MarketplacePlugin) =>
  matches(query, plugin.name ?? "", plugin.slug, plugin.summary, plugin.description);

const fieldNames: Record<MarketplaceAgentField, string> = {
  title: "title",
  description: "description",
  instructions: "instructions",
};

export const listNames = (names: ReadonlyArray<string>) =>
  names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

export const editedText = (fields: ReadonlyArray<MarketplaceAgentField>) =>
  listNames(fields.map((field) => fieldNames[field]));

export const skillUsers = (agents: ReadonlyArray<Bot>, names: ReadonlyArray<string>) =>
  agents.filter(
    (agent) =>
      agent.archivedAt === null &&
      agent.skills.type === "selected" &&
      agent.skills.names.some((name) => names.includes(name)),
  );
