import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";

import type { InstalledSkill, SkillCatalog, SkillSource } from "@chef/domain";
import { Option, Schema } from "effect";

import { execute } from "../forge/cli-tools";
import { hasErrorCode } from "../shared/errors";
import { builtinSkills, installBuiltinSkills, isBuiltinSkill } from "./builtin";
import { type LocatedSkill, locateSkillsIn } from "./locate";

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
  // SAFETY: where the skills that ship with Chef are written; apart from the user's skills and the skills CLI's folder, so neither can edit or remove them.
  builtinDirectory: string;
}

// SAFETY: the skills CLI installs its pi target into <cwd>/.agents/skills and records sources in <cwd>/skills-lock.json when run without --global, so running it from Chef's own folder keeps it out of ~/.agents and every repository.
export const skillLocation = (dataDirectory: string): SkillLocation => {
  const cliDirectory = join(dataDirectory, "skills");

  return {
    directory: join(cliDirectory, ".agents", "skills"),
    cliDirectory,
    builtinDirectory: join(dataDirectory, "builtin-skills"),
  };
};

// SAFETY: the folders a session or a mention finds skills in, built-ins first: on a name clash the first folder wins, so a user skill never shadows one that ships with Chef.
export async function skillDirectories(location: SkillLocation): Promise<readonly string[]> {
  await installBuiltinSkills(location.builtinDirectory);

  return [location.builtinDirectory, location.directory];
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
  const [skills, lock] = await Promise.all([
    locateSkillsIn(location.directory),
    readLock(location),
    installBuiltinSkills(location.builtinDirectory),
  ]);

  const builtins = builtinSkills.map(({ name, description }): InstalledSkill => ({
    name,
    description,
    source: { type: "chef" },
    directory: join(location.builtinDirectory, name),
  }));

  return [
    ...builtins,
    ...skills
      .filter((skill) => !isBuiltinSkill(skill.name))
      .map((skill) => ({ ...skill, source: sourceOf(skill, lock) })),
  ].sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
}

function skillsCliStatus(): Promise<SkillCatalog["skillsCli"]> {
  return execute("npx", ["--version"], {
    timeout: 5000,
    maxBuffer: 64 * 1024,
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1" },
  }).then(
    () => "available",
    () => "missing",
  );
}

export async function skillCatalog(location: SkillLocation): Promise<SkillCatalog> {
  const [skills, skillsCli] = await Promise.all([installedSkills(location), skillsCliStatus()]);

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

  if (skill.source.type !== "local")
    throw new SkillError(
      `“${name}” was installed from skills.sh. Update or remove it from skills.sh instead.`,
    );

  return skill;
}
