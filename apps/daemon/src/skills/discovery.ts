import { readFile, realpath, stat } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";

import { installBuiltinSkills, isBuiltinSkill } from "./builtin";
import type { SkillLocation } from "./catalog";
import { type LocatedSkill, locateSkillsIn } from "./locate";
import { marketplaceEntries } from "./marketplace-folders";

export type SkillOrigin = "builtin" | "project" | "installed" | "user";

export type DiscoveredSkill = LocatedSkill & {
  readonly origin: SkillOrigin;
  readonly key: string;
};

export interface SkillSources {
  readonly location: SkillLocation;
  readonly home: string | null;
}

export type SkillStates = ReadonlyMap<string, boolean>;

export interface RepositoryRoot {
  readonly root: string;
  readonly checkout: string;
}

export const userSkillDirectories = (home: string): readonly string[] => [
  join(home, ".agents", "skills"),
  join(home, ".claude", "skills"),
];

const projectSkillFolders = [
  [".agents", "skills"],
  [".claude", "skills"],
] as const;

const canonical = (path: string) => realpath(path).catch(() => resolve(path));

async function worktreeCheckout(root: string): Promise<string | null> {
  const text = await readFile(join(root, ".git"), "utf8").catch(() => "");
  const gitdir = /^gitdir:\s*(.+)$/m.exec(text)?.[1]?.trim();

  if (!gitdir) return null;

  const worktreeGitDirectory = resolve(root, gitdir);
  const common = (
    await readFile(join(worktreeGitDirectory, "commondir"), "utf8").catch(() => "")
  ).trim();

  if (!common) return null;

  const commonDirectory = resolve(worktreeGitDirectory, common);

  return basename(commonDirectory) === ".git" ? canonical(dirname(commonDirectory)) : null;
}

export async function repositoryRoot(cwd: string): Promise<RepositoryRoot | null> {
  for (let directory = await canonical(cwd); ; directory = dirname(directory)) {
    const git = await stat(join(directory, ".git")).catch(() => null);

    if (git?.isDirectory()) return { root: directory, checkout: directory };

    if (git?.isFile())
      return { root: directory, checkout: (await worktreeCheckout(directory)) ?? directory };

    if (dirname(directory) === directory) return null;
  }
}

export async function projectSkillDirectories(
  cwd: string,
  home: string | null,
): Promise<{
  readonly directories: readonly string[];
  readonly repository: RepositoryRoot | null;
}> {
  const start = await canonical(cwd);
  const repository = await repositoryRoot(start);
  const excluded = new Set(home === null ? [] : userSkillDirectories(await canonical(home)));
  const directories: string[] = [];

  for (let directory = start; ; directory = dirname(directory)) {
    for (const folder of projectSkillFolders) {
      const candidate = join(directory, ...folder);

      if (!excluded.has(candidate)) directories.push(candidate);
    }

    if (repository === null || directory === repository.root || dirname(directory) === directory)
      break;
  }

  return { directories, repository };
}

const byName = (left: LocatedSkill, right: LocatedSkill) =>
  left.name < right.name ? -1 : left.name > right.name ? 1 : 0;

async function locate(directories: readonly string[]): Promise<LocatedSkill[]> {
  const located = await Promise.all(directories.map((directory) => locateSkillsIn(directory)));

  return located.flatMap((skills) => skills.sort(byName));
}

export async function projectSkills(cwd: string, home: string | null): Promise<DiscoveredSkill[]> {
  const { directories, repository } = await projectSkillDirectories(cwd, home);

  return (await locate(directories)).map((skill) => ({
    ...skill,
    origin: "project",
    key:
      repository === null
        ? skill.directory
        : join(repository.checkout, relative(repository.root, skill.directory)),
  }));
}

export async function userSkills(home: string): Promise<DiscoveredSkill[]> {
  return (await locate(userSkillDirectories(home))).map((skill) => ({
    ...skill,
    origin: "user",
    key: skill.directory,
  }));
}

export async function chefSkills(location: SkillLocation): Promise<{
  readonly builtin: DiscoveredSkill[];
  readonly installed: DiscoveredSkill[];
}> {
  await installBuiltinSkills(location.builtinDirectory);

  const bundles = (await marketplaceEntries(location.marketplaceDirectory)).map((entry) =>
    join(location.marketplaceDirectory, entry),
  );

  const [builtin, installed] = await Promise.all([
    locate([location.builtinDirectory]),
    locate([...bundles, location.directory]),
  ]);

  return {
    builtin: builtin
      .filter((skill) => isBuiltinSkill(skill.name))
      .map((skill) => ({ ...skill, origin: "builtin", key: skill.directory })),
    installed: installed
      .filter((skill) => !isBuiltinSkill(skill.name))
      .map((skill) => ({ ...skill, origin: "installed", key: skill.directory })),
  };
}

export async function discoverSkills(
  sources: SkillSources,
  cwds: readonly string[],
): Promise<DiscoveredSkill[]> {
  const [{ builtin, installed }, project, user] = await Promise.all([
    chefSkills(sources.location),
    Promise.all(cwds.map((cwd) => projectSkills(cwd, sources.home))),
    sources.home === null ? Promise.resolve([]) : userSkills(sources.home),
  ]);

  return [...builtin, ...project.flat(), ...installed, ...user];
}

export const skillEnabled = (states: SkillStates, skill: Pick<DiscoveredSkill, "key">) =>
  states.get(skill.key) !== false;

export function activeSkills(
  discovered: readonly DiscoveredSkill[],
  states: SkillStates,
): DiscoveredSkill[] {
  const active = new Map<string, DiscoveredSkill>();

  for (const skill of discovered)
    if (skillEnabled(states, skill) && !active.has(skill.name)) active.set(skill.name, skill);

  return [...active.values()];
}
