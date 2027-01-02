import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";

import type { InstalledSkill, SkillCatalog, SkillSource } from "@chef/domain";
import { Option, Schema } from "effect";

import { hasErrorCode } from "../shared/errors";
import { builtinSkills, installBuiltinSkills, isBuiltinSkill } from "./builtin";
import { projectSkills, skillEnabled, type SkillStates, userSkills } from "./discovery";
import { type LocatedSkill, locateSkillsIn } from "./locate";
import { marketplaceEntries } from "./marketplace-folders";
import { npx } from "./npx";

export class SkillError extends Error {
  constructor(
    message: string,
    readonly field?: "name" | "source",
  ) {
    super(message);
  }
}

export interface SkillLocation {
  directory: string;
  cliDirectory: string;
  builtinDirectory: string;
  marketplaceDirectory: string;
}

// SAFETY: the skills CLI installs its codex target into <cwd>/.agents/skills and records sources in <cwd>/skills-lock.json when run without --global, so running it from Chef's own folder keeps it out of ~/.agents and every repository.
export const skillLocation = (dataDirectory: string): SkillLocation => {
  const cliDirectory = join(dataDirectory, "skills");

  return {
    directory: join(cliDirectory, ".agents", "skills"),
    cliDirectory,
    builtinDirectory: join(dataDirectory, "builtin-skills"),
    marketplaceDirectory: join(dataDirectory, "marketplace-skills"),
  };
};

export async function skillDirectories(location: SkillLocation): Promise<readonly string[]> {
  await installBuiltinSkills(location.builtinDirectory);

  return [
    location.builtinDirectory,
    ...(await marketplaceEntries(location.marketplaceDirectory)).map((entry) =>
      join(location.marketplaceDirectory, entry),
    ),
    location.directory,
  ];
}

const SkillsLock = Schema.Struct({
  skills: Schema.Record(Schema.String, Schema.Unknown),
});

const decodeLock = Schema.decodeUnknownOption(Schema.fromJsonString(SkillsLock));
const decodeLockEntry = Schema.decodeUnknownOption(Schema.Struct({ source: Schema.String }));

async function readLock(location: SkillLocation): Promise<Map<string, string>> {
  const text = await readFile(join(location.cliDirectory, "skills-lock.json"), "utf8").catch(
    (cause: unknown) => {
      if (hasErrorCode(cause, "ENOENT") || hasErrorCode(cause, "ENOTDIR")) return "";
      throw cause;
    },
  );

  const origins = new Map<string, string>();

  for (const [name, entry] of Object.entries(
    decodeLock(text).pipe(Option.getOrElse(() => ({ skills: {} }))).skills,
  ))
    Option.map(decodeLockEntry(entry), ({ source }) => origins.set(name, source));

  return origins;
}

const sourceOf = (skill: LocatedSkill, lock: Map<string, string>): SkillSource => {
  const origin = lock.get(basename(skill.directory)) ?? lock.get(skill.name);

  return origin === undefined ? { type: "local" } : { type: "skills.sh", origin };
};

export async function installedSkills(location: SkillLocation): Promise<InstalledSkill[]> {
  const [skills, lock, bundled] = await Promise.all([
    locateSkillsIn(location.directory),
    readLock(location),
    marketplaceEntries(location.marketplaceDirectory).then((entries) =>
      Promise.all(
        entries.map(async (entry) =>
          (await locateSkillsIn(join(location.marketplaceDirectory, entry))).map(
            (skill): InstalledSkill => ({
              ...skill,
              source: { type: "marketplace", entry },
              enabled: true,
            }),
          ),
        ),
      ),
    ),
    installBuiltinSkills(location.builtinDirectory),
  ]);

  const builtins = builtinSkills.map(({ name, description }): InstalledSkill => ({
    name,
    description,
    source: { type: "chef" },
    directory: join(location.builtinDirectory, name),
    enabled: true,
  }));

  return [
    ...builtins,
    ...bundled.flat(),
    ...skills
      .filter((skill) => !isBuiltinSkill(skill.name))
      .map((skill) => ({ ...skill, source: sourceOf(skill, lock), enabled: true })),
  ].sort(byName);
}

const byName = (left: InstalledSkill, right: InstalledSkill) =>
  left.name < right.name ? -1 : left.name > right.name ? 1 : 0;

export interface CatalogProject {
  readonly id: string;
  readonly name: string;
  readonly checkouts: readonly string[];
}

export interface CatalogDiscovery {
  readonly home: string | null;
  readonly states: SkillStates;
  readonly projects: readonly CatalogProject[];
}

const noDiscovery: CatalogDiscovery = { home: null, states: new Map(), projects: [] };

async function discoveredSkills(discovery: CatalogDiscovery): Promise<InstalledSkill[]> {
  const [user, projects] = await Promise.all([
    discovery.home === null ? Promise.resolve([]) : userSkills(discovery.home),
    Promise.all(
      discovery.projects.map(async (project) =>
        (
          await Promise.all(
            project.checkouts.map((checkout) => projectSkills(checkout, discovery.home)),
          )
        )
          .flat()
          .map((skill): InstalledSkill => ({
            name: skill.name,
            description: skill.description,
            source: { type: "project", projectId: project.id, projectName: project.name },
            directory: skill.key,
            enabled: skillEnabled(discovery.states, skill),
          })),
      ),
    ),
  ]);

  return [
    ...projects.flat(),
    ...user.map((skill): InstalledSkill => ({
      name: skill.name,
      description: skill.description,
      source: { type: "user" },
      directory: skill.key,
      enabled: skillEnabled(discovery.states, skill),
    })),
  ].sort(byName);
}

function skillsCliStatus(): Promise<SkillCatalog["skillsCli"]> {
  return npx(["--version"], {
    timeout: 5000,
    maxBuffer: 64 * 1024,
    env: { ...process.env, NO_COLOR: "1" },
  }).then(
    () => "available",
    () => "missing",
  );
}

export async function skillCatalog(
  location: SkillLocation,
  discovery: CatalogDiscovery = noDiscovery,
): Promise<SkillCatalog> {
  const [installed, discovered, skillsCli] = await Promise.all([
    installedSkills(location),
    discoveredSkills(discovery),
    skillsCliStatus(),
  ]);

  const skills = [
    ...installed.map((skill) => ({
      ...skill,
      enabled: skillEnabled(discovery.states, { key: skill.directory }),
    })),
    ...discovered,
  ];

  return { directory: location.directory, skills, skillsCli };
}

export const builtinSkillError = (name: string) =>
  new SkillError(`“${name}” comes with Chef and can't be edited or deleted.`);

export async function findSkill(location: SkillLocation, name: string): Promise<InstalledSkill> {
  const skill = (await installedSkills(location)).find((item) => item.name === name);

  if (!skill) throw new SkillError(`The skill “${name}” no longer exists.`);

  return skill;
}

export async function findLocalSkill(
  location: SkillLocation,
  name: string,
): Promise<InstalledSkill> {
  const skill = await findSkill(location, name);

  if (skill.source.type === "chef") throw builtinSkillError(name);

  if (skill.source.type === "marketplace")
    throw new SkillError(`“${name}” came from the Marketplace. Update or remove it there instead.`);

  if (skill.source.type !== "local")
    throw new SkillError(
      `“${name}” was installed from skills.sh. Update or remove it from skills.sh instead.`,
    );

  return skill;
}
