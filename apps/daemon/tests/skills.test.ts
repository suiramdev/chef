/// <reference types="bun-types" />

import { afterAll, beforeAll, expect, test } from "bun:test";
import { chmod, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { listSkills } from "../src/prompt-context";
import {
  createSkill,
  deleteSkill,
  installSkills,
  readSkillDocument,
  removeSkill,
  repositorySkillLocation,
  SkillError,
  skillCatalog,
  updateSkill,
  updateSkills,
  userSkillLocation,
} from "../src/skills";

const fixture = fileURLToPath(new URL("./fixtures/skills-cli.mjs", import.meta.url));
const saved = { ...process.env };
const signal = new AbortController().signal;
let directory: string;
let configDirectory: string;
let repository: string;
let log: string;

beforeAll(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "chef-skills-"));
  configDirectory = path.join(directory, "profile");
  repository = path.join(directory, "pantry");
  log = path.join(directory, "npx.log");
  const bin = path.join(directory, "bin");

  await mkdir(bin);
  await mkdir(repository);
  await mkdir(path.join(directory, "home"));
  await copyFile(fixture, path.join(bin, "npx"));
  await chmod(path.join(bin, "npx"), 0o755);

  process.env.PATH = `${bin}${path.delimiter}${saved.PATH ?? ""}`;
  process.env.HOME = path.join(directory, "home");
  process.env.CLAUDE_CONFIG_DIR = path.join(directory, "default-claude");
  process.env.SKILLS_FIXTURE_LOG = log;
  delete process.env.XDG_STATE_HOME;
});

afterAll(async () => {
  process.env = saved;
  await rm(directory, { recursive: true, force: true });
});

// SAFETY: the fixture writes one JSON record per line with these fields.
const calls = async () =>
  (await readFile(log, "utf8").catch(() => ""))
    .split("\n")
    .filter(Boolean)
    .map(
      (line) =>
        JSON.parse(line) as {
          command: string;
          args: string[];
          cwd: string;
          claudeConfigDirectory: string | null;
          stdin: boolean;
        },
    );

const catalog = () =>
  skillCatalog({
    configDirectory,
    repositories: [{ projectId: "project", repositoryId: "repository", path: repository }],
  });

test("local skills are created, edited and deleted where Claude Code reads them", async () => {
  const user = userSkillLocation(configDirectory);
  const project = repositorySkillLocation(repository, configDirectory);

  await createSkill(user, {
    name: "plating",
    description: "Plate dishes: neatly, with garnish",
    content: "# Plating\n\nWipe the rim.\n",
  });

  await createSkill(project, {
    name: "stocktake",
    description: "Count the pantry",
    content: "Count every jar.",
  });

  expect(await readFile(path.join(configDirectory, "skills", "plating", "SKILL.md"), "utf8")).toBe(
    '---\nname: plating\ndescription: "Plate dishes: neatly, with garnish"\n---\n# Plating\n\nWipe the rim.\n',
  );

  expect(createSkill(project, { name: "stocktake", description: "", content: "" })).rejects.toThrow(
    new SkillError("A skill named “stocktake” already exists here.", "name"),
  );

  expect(await listSkills({ configDirectory, repositoryPaths: [repository] })).toEqual([
    { name: "plating", description: "Plate dishes: neatly, with garnish", scope: "user" },
    { name: "stocktake", description: "Count the pantry", scope: "project" },
  ]);

  await writeFile(
    path.join(configDirectory, "skills", "plating", "SKILL.md"),
    "---\nname: plating\ndescription: >\n  Old text\n  folded\nallowed-tools: Read\n---\n\nOld body\n",
  );

  expect(await readSkillDocument(user, "plating")).toEqual({
    name: "plating",
    description: "Old text folded",
    content: "Old body\n",
  });

  await updateSkill(user, { name: "plating", description: "Garnish last", content: "New body" });

  expect(await readFile(path.join(configDirectory, "skills", "plating", "SKILL.md"), "utf8")).toBe(
    "---\nname: plating\ndescription: Garnish last\nallowed-tools: Read\n---\nNew body\n",
  );

  await deleteSkill(project, "stocktake");

  expect((await catalog()).repositories[0]!.skills).toEqual([]);
  expect(await calls()).toEqual([]);
});

test("skills.sh skills are listed with their origin and managed through npx skills", async () => {
  const user = userSkillLocation(configDirectory);
  const project = repositorySkillLocation(repository, configDirectory);

  await installSkills(user, "acme/kitchen-skills@knife-work", signal);
  await installSkills(project, "acme/recipes", signal);

  const listed = await catalog();

  expect(listed.skillsCli).toBe("available");
  expect(listed.user.directory).toBe(path.join(configDirectory, "skills"));
  expect(listed.user.skills.map(({ name, source }) => ({ name, source }))).toEqual([
    { name: "knife-work", source: { type: "skills.sh", origin: "acme/kitchen-skills" } },
    { name: "plating", source: { type: "local" } },
  ]);

  expect(listed.repositories[0]!.skills).toEqual([
    {
      name: "recipes",
      description: "Installed from acme/recipes",
      scope: "project",
      source: { type: "skills.sh", origin: "acme/recipes" },
      directory: path.join(repository, ".claude", "skills", "recipes"),
    },
  ]);

  expect(deleteSkill(user, "knife-work")).rejects.toThrow(
    "“knife-work” was installed from skills.sh. Update or remove it from skills.sh instead.",
  );

  expect(updateSkills(user, ["plating"], signal)).rejects.toThrow(
    "“plating” is a local skill and has no skills.sh source.",
  );

  await updateSkills(user, ["knife-work"], signal);
  await updateSkills(project, ["recipes"], signal);

  expect((await readSkillDocument(user, "knife-work")).content).toBe("Version 1\nVersion 2\n");

  await removeSkill(project, "recipes", signal);

  expect((await catalog()).repositories[0]!.skills).toEqual([]);
  expect(await calls()).toEqual([
    {
      command: "add",
      args: ["acme/kitchen-skills@knife-work", "--agent", "claude-code", "--global", "--yes"],
      cwd: path.join(directory, "home"),
      claudeConfigDirectory: configDirectory,
      stdin: false,
    },
    {
      command: "add",
      args: ["acme/recipes", "--agent", "claude-code", "--yes"],
      cwd: repository,
      claudeConfigDirectory: configDirectory,
      stdin: false,
    },
    {
      command: "update",
      args: ["knife-work", "--global", "--yes"],
      cwd: path.join(directory, "home"),
      claudeConfigDirectory: configDirectory,
      stdin: false,
    },
    {
      command: "update",
      args: ["recipes", "--project", "--yes"],
      cwd: repository,
      claudeConfigDirectory: configDirectory,
      stdin: false,
    },
    {
      command: "remove",
      args: ["recipes", "--agent", "claude-code", "--yes"],
      cwd: repository,
      claudeConfigDirectory: configDirectory,
      stdin: false,
    },
  ]);
});

test("skills.sh failures surface the CLI output, and a missing npx disables the actions", async () => {
  const failure = await installSkills(userSkillLocation(null), "acme/missing-skills", signal).catch(
    (cause: unknown) => cause,
  );

  expect(failure).toBeInstanceOf(SkillError);
  expect(failure).toMatchObject({
    field: "source",
    message:
      "Couldn't install skills from acme/missing-skills.\nCloning repository…\nFailed to clone acme/missing-skills: repository not found",
  });

  expect((await calls()).at(-1)?.claudeConfigDirectory).toBe(
    path.join(directory, "default-claude"),
  );

  process.env.PATH = path.join(directory, "empty");

  expect((await catalog()).skillsCli).toBe("missing");
  expect(installSkills(userSkillLocation(null), "acme/recipes", signal)).rejects.toThrow(
    "npx isn't available. Install Node.js to manage skills.sh skills.",
  );
});
