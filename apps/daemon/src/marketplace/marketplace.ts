import { createHash, randomUUID } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import { basename, join } from "node:path";

import type { Database } from "@chef/database";
import {
  allSkills,
  type Bot,
  type BotSkills,
  type MarketplaceAgentField,
  type MarketplaceCatalog,
  type MarketplaceInstall,
  type StoredMarketplaceInstall,
} from "@chef/domain";
import type { MarketplaceCommand } from "@chef/protocol";
import { log } from "evlog";

import { BotError, type Bots } from "../agents/bots";
import { hasErrorCode } from "../shared/errors";
import { installedSkills, SkillError, type SkillLocation } from "../skills/catalog";
import { copySkill } from "../skills/documents";
import { type ConnectorCatalog, uniqueBySlug } from "./connectors";
import { copyFolder, digestOf, replaceFolder } from "./folders";
import type { HostedMarketplace } from "./hosted";
import type { MarketplaceSource, SourceAgent, SourceSkill } from "./source";

type Command<Type extends MarketplaceCommand["type"]> = Omit<
  Extract<MarketplaceCommand, { type: Type }>,
  "type"
>;

type AgentInstall = Extract<StoredMarketplaceInstall, { kind: "agent" }>;

type SkillsInstall = Exclude<StoredMarketplaceInstall, AgentInstall>;

type SkillsKind = SkillsInstall["kind"];

export interface MarketplaceOptions {
  readonly database: Pick<
    Database,
    | "bots"
    | "mcpServers"
    | "marketplaceInstalls"
    | "saveMarketplaceInstall"
    | "deleteMarketplaceInstall"
    | "marketplaceReady"
    | "setMarketplaceReady"
  >;
  readonly bots: Pick<Bots, "seed" | "create" | "update">;
  readonly location: SkillLocation;
  readonly hosted: Pick<HostedMarketplace, "current" | "state" | "retry">;
  readonly connectors: Pick<ConnectorCatalog, "current">;
  readonly userPicksFirstAgent?: boolean;
}

const fileLimit = 256 * 1024;

const agentFields: ReadonlyArray<MarketplaceAgentField> = ["title", "description", "instructions"];

const textOf = ({ title, description, instructions }: Pick<Bot, MarketplaceAgentField>) => ({
  title,
  description,
  instructions,
});

const textDigest = (text: Pick<Bot, MarketplaceAgentField>) =>
  createHash("sha256")
    .update(JSON.stringify([text.title, text.description, text.instructions]))
    .digest("hex");

const editedFields = (bot: Bot, { baseline }: AgentInstall): MarketplaceAgentField[] =>
  baseline === null
    ? [...agentFields]
    : agentFields.filter((field) => bot[field] !== baseline[field]);

const sameName = (left: string, right: string) =>
  left.trim().toLocaleLowerCase() === right.trim().toLocaleLowerCase();

const unlisted = () => new SkillError("The Marketplace no longer lists this entry.");

const notInstalled = () => new SkillError("This entry isn't installed anymore.");

export class Marketplace {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly options: MarketplaceOptions) {}

  start(): Promise<void> {
    return this.serial(() => this.addDefaults());
  }

  replaceSource(replace: () => Promise<void>): Promise<void> {
    return this.serial(async () => {
      await replace();
      await this.addDefaults().catch((cause: unknown) =>
        log.error({ action: "marketplace_defaults_failed", reason: String(cause) }),
      );
    });
  }

  private get source(): MarketplaceSource | null {
    return this.options.hosted.current();
  }

  private async addDefaults(): Promise<void> {
    const { database, bots } = this.options;
    const { source } = this;

    if (source === null || (await database.marketplaceReady())) return;

    const defaults = source.agents.filter((agent) => agent.default);
    const servers = await this.serverNames();
    const starters = (this.options.userPicksFirstAgent ? [] : defaults).map((agent) => ({
      agent,
      bot: this.botFor(agent, servers),
    }));

    if (await bots.seed(starters.map(({ bot }) => bot))) {
      for (const { agent, bot } of starters) await this.recordAgent(agent, bot.id);

      for (const { slug } of [...source.skills, ...source.packs].filter((entry) => entry.default))
        await this.ensureSkills(slug);
    } else for (const agent of defaults) await this.adopt(agent);

    const installed = await database.marketplaceInstalls();

    for (const { slug, requires } of defaults)
      if (installed.some((install) => install.kind === "agent" && install.slug === slug))
        for (const required of requires) await this.ensureSkills(required);

    await database.setMarketplaceReady();
  }

  async catalog({ retry = false } = {}): Promise<MarketplaceCatalog> {
    const { hosted } = this.options;

    if (retry) await hosted.retry();

    const { source } = this;
    const listing = this.options.connectors.current();

    return {
      version: source?.version ?? "",
      hosted: hosted.state(),
      categories: uniqueBySlug([...listing.categories, ...(source?.categories ?? [])]),
      agents: (source?.agents ?? []).map(
        ({ succeeds: _succeeds, previousNames: _previous, ...agent }) => agent,
      ),
      skills: source?.skills ?? [],
      packs: source?.packs ?? [],
      plugins: source?.plugins ?? [],
      connectors: listing.connectors,
      retiredConnectors: listing.retired,
      installs: await this.installs(),
    };
  }

  async readFile({ slug, path }: Command<"read-marketplace-file">): Promise<string> {
    const { source } = this;
    const entry = source?.skills.find((skill) => skill.slug === slug);

    if (!source || !entry) throw unlisted();

    if (!entry.files.includes(path)) throw new SkillError(`${slug} has no file named ${path}.`);

    const content = await readFile(join(source.directory, "skills", slug, path));

    if (content.length > fileLimit || content.includes(0))
      throw new SkillError("Chef can't show this file: it is too large or isn't text.");

    return content.toString("utf8");
  }

  async focusedAgents(): Promise<ReadonlySet<string>> {
    const focused = new Set(
      this.source?.agents.flatMap((agent) => (agent.focused ? [agent.slug] : [])),
    );

    return new Set(
      (await this.options.database.marketplaceInstalls()).flatMap((install) =>
        install.kind === "agent" && focused.has(install.slug) ? [install.botId] : [],
      ),
    );
  }

  install({ kind, slug, name }: Command<"install-marketplace-entry">): Promise<void> {
    return this.serial(async () => {
      if (kind === "agent") await this.installAgent(this.agent(slug), name);
      else await this.installSkills(kind, slug);

      log.info({ action: "marketplace_entry_installed", kind, slug });
    });
  }

  update({ kind, slug, edits }: Command<"update-marketplace-entry">): Promise<void> {
    return this.serial(async () => {
      if (kind === "agent") await this.updateAgent(this.agent(slug), edits);
      else await this.updateSkills(kind, slug, edits);

      log.info({ action: "marketplace_entry_updated", kind, slug, edits });
    });
  }

  remove(
    { kind, slug, alsoRemove }: Command<"remove-marketplace-entry">,
    deleteAgent: (botId: string) => Promise<void>,
  ): Promise<void> {
    return this.serial(async () => {
      const installs = await this.options.database.marketplaceInstalls();
      const install = installs.find((item) => item.kind === kind && item.slug === slug);

      if (!install) throw notInstalled();

      if (install.kind === "agent") {
        await deleteAgent(install.botId);
        await this.options.database.deleteMarketplaceInstall("agent", slug);
      } else await this.removeSkills(install);

      for (const other of installs)
        if (other.kind !== "agent" && other !== install && alsoRemove.includes(other.slug))
          await this.removeSkills(other);

      log.info({ action: "marketplace_entry_removed", kind, slug, alsoRemove });
    });
  }

  private async installs(): Promise<MarketplaceInstall[]> {
    const [stored, bots] = await Promise.all([
      this.options.database.marketplaceInstalls(),
      this.options.database.bots(),
    ]);

    const installs = await Promise.all(
      stored.map(async (install): Promise<MarketplaceInstall | null> => {
        if (install.kind === "agent") {
          const bot = bots.find((item) => item.id === install.botId && item.archivedAt === null);

          return bot
            ? {
                kind: "agent",
                slug: install.slug,
                version: install.version,
                botId: bot.id,
                edited: editedFields(bot, install),
              }
            : null;
        }

        return {
          kind: install.kind,
          slug: install.slug,
          version: install.version,
          skills: await this.namesOf(install),
          edited: (await this.editedSkills(install)).map((skill) => skill.name),
        };
      }),
    );

    return installs.filter((install) => install !== null);
  }

  private agent(slug: string): SourceAgent {
    const agent = this.source?.agents.find((item) => item.slug === slug);

    if (!agent) throw unlisted();

    return agent;
  }

  private bundle(slug: string): ReadonlyArray<SourceSkill> {
    const bundle = this.source?.bundles.get(slug);

    if (!bundle) throw unlisted();

    return bundle;
  }

  private skillsEntry(slug: string): { readonly kind: SkillsKind; readonly version: string } {
    const { source } = this;
    const pack = source?.packs.find((item) => item.slug === slug);
    const skill = source?.skills.find((item) => item.slug === slug);

    if (pack) return { kind: "pack", version: pack.version };

    if (skill) return { kind: "skill", version: skill.version };

    throw unlisted();
  }

  private skillsOf(agent: SourceAgent): BotSkills {
    if (!agent.focused) return allSkills;

    return {
      type: "selected",
      names: [
        ...agent.builtinSkills,
        ...agent.requires.flatMap((slug) => this.bundle(slug).map((skill) => skill.name)),
      ],
    };
  }

  private async serverNames(): Promise<string[]> {
    return (await this.options.database.mcpServers()).map(({ settings }) => settings.name);
  }

  private botFor(agent: SourceAgent, servers: ReadonlyArray<string>): Omit<Bot, "position"> {
    return {
      id: randomUUID(),
      name: agent.name,
      title: agent.title,
      description: agent.description,
      instructions: agent.instructions,
      image: null,
      avatar: agent.avatar,
      harnessId: "chef",
      agentAccountId: null,
      model: null,
      effort: null,
      approvalMode: "auto",
      skills: this.skillsOf(agent),
      mcpServers: agent.focused ? [] : servers,
      availability: { type: "everywhere" },
      createdAt: new Date().toISOString(),
      archivedAt: null,
    };
  }

  private recordAgent(agent: SourceAgent, botId: string): Promise<void> {
    return this.options.database.saveMarketplaceInstall({
      kind: "agent",
      slug: agent.slug,
      version: agent.version,
      botId,
      baseline: textOf(agent),
    });
  }

  private async adopt(agent: SourceAgent): Promise<void> {
    const { database } = this.options;

    if (!agent.succeeds) return;

    const { name, digests } = agent.succeeds;
    const active = (await database.bots()).filter((bot) => bot.archivedAt === null);
    const bot = active.find((item) => sameName(item.name, name));
    const installs = await database.marketplaceInstalls();

    if (!bot || installs.some((item) => item.kind === "agent" && item.slug === agent.slug)) return;

    if (!digests.includes(textDigest(bot))) {
      await database.saveMarketplaceInstall({
        kind: "agent",
        slug: agent.slug,
        version: "1.0.0",
        botId: bot.id,
        baseline: null,
      });

      return;
    }

    const free = !active.some((item) => item.id !== bot.id && sameName(item.name, agent.name));

    await this.options.bots.update(bot.id, {
      ...textOf(agent),
      name: free ? agent.name : bot.name,
      skills: this.withSkills(bot.skills, agent),
    });

    await this.recordAgent(agent, bot.id);
  }

  private withSkills(skills: BotSkills, agent: SourceAgent): BotSkills {
    if (skills.type !== "selected" || !agent.focused) return skills;

    const required = this.skillsOf(agent);

    return required.type === "selected"
      ? { type: "selected", names: [...new Set([...skills.names, ...required.names])] }
      : skills;
  }

  private async installAgent(agent: SourceAgent, requested?: string): Promise<void> {
    const name = (requested ?? agent.name).trim();
    const active = (await this.options.database.bots()).filter((bot) => bot.archivedAt === null);
    const installed = (await this.options.database.marketplaceInstalls()).find(
      (item): item is AgentInstall => item.kind === "agent" && item.slug === agent.slug,
    );

    if (active.some((bot) => bot.id === installed?.botId))
      throw new SkillError(`${agent.name} is already installed.`);

    if (active.some((bot) => sameName(bot.name, name)))
      throw new BotError(
        `You already have an agent named ${name}. Choose another name.`,
        "name",
        "name-taken",
      );

    for (const slug of agent.requires) await this.ensureSkills(slug);

    const {
      id: _id,
      createdAt: _created,
      archivedAt: _archived,
      ...settings
    } = this.botFor(agent, await this.serverNames());

    const bot = await this.options.bots.create({ ...settings, name });

    await this.recordAgent(agent, bot.id);
  }

  private async updateAgent(agent: SourceAgent, edits: "keep" | "replace"): Promise<void> {
    const { database, bots } = this.options;
    const install = (await database.marketplaceInstalls()).find(
      (item): item is AgentInstall => item.kind === "agent" && item.slug === agent.slug,
    );

    const active = (await database.bots()).filter((item) => item.archivedAt === null);
    const bot = active.find((item) => item.id === install?.botId);

    if (!install || !bot) throw notInstalled();

    for (const slug of agent.requires) await this.ensureSkills(slug);

    const kept = new Set(edits === "keep" ? editedFields(bot, install) : []);

    const renamed =
      agent.previousNames?.includes(bot.name) === true &&
      !active.some((item) => sameName(item.name, agent.name));

    await bots.update(bot.id, {
      name: renamed ? agent.name : bot.name,
      title: kept.has("title") ? bot.title : agent.title,
      description: kept.has("description") ? bot.description : agent.description,
      instructions: kept.has("instructions") ? bot.instructions : agent.instructions,
      skills: this.withSkills(bot.skills, agent),
    });

    await this.recordAgent(agent, bot.id);
  }

  private folder(slug: string): string {
    return join(this.options.location.marketplaceDirectory, slug);
  }

  private async installedIn(install: SkillsInstall) {
    return (await installedSkills(this.options.location)).filter(
      ({ source }) => source.type === "marketplace" && source.entry === install.slug,
    );
  }

  private async namesOf(install: SkillsInstall): Promise<string[]> {
    return (await this.installedIn(install)).map((skill) => skill.name);
  }

  private async editedSkills(install: SkillsInstall) {
    const skills = await this.installedIn(install);
    const digests = await Promise.all(skills.map((skill) => digestOf(skill.directory)));

    return skills.filter(
      (skill, index) => install.digests[basename(skill.directory)] !== digests[index],
    );
  }

  private async ensureSkills(slug: string): Promise<void> {
    const installs = await this.options.database.marketplaceInstalls();

    if (installs.some((install) => install.kind !== "agent" && install.slug === slug)) return;

    const names = new Set(this.bundle(slug).map((skill) => skill.name));
    const taken = (await installedSkills(this.options.location)).some((skill) =>
      names.has(skill.name),
    );

    if (!taken) await this.writeSkills(slug);
  }

  private async installSkills(kind: SkillsKind, slug: string): Promise<void> {
    if (this.skillsEntry(slug).kind !== kind) throw unlisted();

    const installs = await this.options.database.marketplaceInstalls();

    if (installs.some((install) => install.kind === kind && install.slug === slug))
      throw new SkillError(`${slug} is already installed.`);

    const names = new Set(this.bundle(slug).map((skill) => skill.name));
    const taken = (await installedSkills(this.options.location)).find((skill) =>
      names.has(skill.name),
    );

    if (taken)
      throw new SkillError(
        `You already have a skill named “${taken.name}”. Remove it, then install this one.`,
      );

    await this.writeSkills(slug);
  }

  private async writeSkills(slug: string): Promise<void> {
    const { kind, version } = this.skillsEntry(slug);
    const digests: Record<string, string> = {};

    await replaceFolder(this.folder(slug), async (staging) => {
      for (const skill of this.bundle(slug)) {
        const folder = basename(skill.directory);

        await copyFolder(skill.directory, join(staging, folder));

        digests[folder] = await digestOf(join(staging, folder));
      }
    }).catch((cause: unknown) => {
      if (hasErrorCode(cause, "ENOSPC"))
        throw new SkillError(`Couldn't install ${slug}: the disk is full. Nothing was added.`);

      throw cause;
    });

    await this.options.database.saveMarketplaceInstall({ kind, slug, version, digests });
  }

  private async skillsInstall(kind: SkillsKind, slug: string): Promise<SkillsInstall> {
    const install = (await this.options.database.marketplaceInstalls()).find(
      (item): item is SkillsInstall => item.kind === kind && item.slug === slug,
    );

    if (!install) throw notInstalled();

    return install;
  }

  private async updateSkills(
    kind: SkillsKind,
    slug: string,
    edits: "keep" | "replace",
  ): Promise<void> {
    const install = await this.skillsInstall(kind, slug);
    const before = await this.namesOf(install);

    if (this.skillsEntry(slug).kind !== kind) throw unlisted();

    if (edits === "keep")
      for (const skill of await this.editedSkills(install))
        await copySkill(this.options.location, skill, `${skill.name}-edited`);

    await this.writeSkills(slug);

    const after = this.bundle(slug).map((skill) => skill.name);

    await this.reselect(before, after);
  }

  private async removeSkills(install: SkillsInstall): Promise<void> {
    const names = await this.namesOf(install);

    await rm(this.folder(install.slug), { recursive: true, force: true });
    await this.options.database.deleteMarketplaceInstall(install.kind, install.slug);
    await this.reselect(names, []);
  }

  private async reselect(before: ReadonlyArray<string>, after: ReadonlyArray<string>) {
    const gone = new Set(before.filter((name) => !after.includes(name)));
    const added = after.filter((name) => !before.includes(name));

    if (gone.size === 0 && added.length === 0) return;

    for (const bot of await this.options.database.bots()) {
      if (bot.skills.type !== "selected") continue;

      const { names } = bot.skills;
      const complete = before.length > 0 && before.every((name) => names.includes(name));
      const next = [
        ...names.filter((name) => !gone.has(name)),
        ...(complete ? added.filter((name) => !names.includes(name)) : []),
      ];

      if (next.length !== names.length || added.length > 0)
        await this.options.bots.update(bot.id, { skills: { type: "selected", names: next } });
    }
  }

  private serial<T>(run: () => Promise<T>): Promise<T> {
    const next = this.queue.then(run, run);

    this.queue = next.catch(() => undefined);

    return next;
  }
}
