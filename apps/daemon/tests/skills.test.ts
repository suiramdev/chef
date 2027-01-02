/// <reference types="bun-types" />

import { afterAll, beforeAll, expect, test } from "bun:test";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { SkillError, skillCatalog, skillDirectories, skillLocation } from "../src/skills/catalog";
import { installSkills, removeSkill, updateSkills } from "../src/skills/cli";
import { createSkill, deleteSkill, readSkillDocument, updateSkill } from "../src/skills/documents";
import { listSkills, locateSkills } from "../src/skills/locate";

const fixture = fileURLToPath(new URL("./fixtures/skills-cli.mjs", import.meta.url));
const saved = { ...process.env };
const signal = new AbortController().signal;
let directory: string;
let dataDirectory: string;
let skillsDirectory: string;
let home: string;
let log: string;

beforeAll(async () => {
  directory = await realpath(await mkdtemp(path.join(tmpdir(), "chef-skills-")));
  dataDirectory = path.join(directory, "data");
  skillsDirectory = path.join(dataDirectory, "skills", ".agents", "skills");
  home = path.join(directory, "home");
  log = path.join(directory, "npx.log");
  const bin = path.join(directory, "bin");

  await mkdir(bin);
  await mkdir(home);
  await copyFile(fixture, path.join(bin, "npx"));
  await chmod(path.join(bin, "npx"), 0o755);

  process.env.PATH = `${bin}${path.delimiter}${saved.PATH ?? ""}`;
  process.env.HOME = home;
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
        JSON.parse(line) as { command: string; args: string[]; cwd: string; stdin: boolean },
    );

const location = () => skillLocation(dataDirectory);

test("local skills are created, edited and deleted in Chef's skills directory", async () => {
  await createSkill(location(), {
    name: "plating",
    description: "Plate dishes: neatly, with garnish",
    content: "# Plating\n\nWipe the rim.\n",
  });

  await createSkill(location(), {
    name: "stocktake",
    description: "Count the pantry",
    content: "Count every jar.",
  });

  expect(await readFile(path.join(skillsDirectory, "plating", "SKILL.md"), "utf8")).toBe(
    '---\nname: plating\ndescription: "Plate dishes: neatly, with garnish"\n---\n# Plating\n\nWipe the rim.\n',
  );

  expect(
    createSkill(location(), { name: "stocktake", description: "", content: "" }),
  ).rejects.toThrow(new SkillError("A skill named “stocktake” already exists here.", "name"));

  expect(await listSkills([skillsDirectory])).toEqual([
    { name: "plating", description: "Plate dishes: neatly, with garnish" },
    { name: "stocktake", description: "Count the pantry" },
  ]);

  await writeFile(
    path.join(skillsDirectory, "plating", "SKILL.md"),
    "---\nname: plating\ndescription: >\n  Old text\n  folded\nallowed-tools: Read\n---\n\nOld body\n",
  );

  expect(await readSkillDocument(location(), "plating")).toEqual({
    name: "plating",
    description: "Old text folded",
    content: "Old body\n",
  });

  await updateSkill(location(), {
    name: "plating",
    description: "Garnish last",
    content: "New body",
  });

  expect(await readFile(path.join(skillsDirectory, "plating", "SKILL.md"), "utf8")).toBe(
    "---\nname: plating\ndescription: Garnish last\nallowed-tools: Read\n---\nNew body\n",
  );

  await deleteSkill(location(), "stocktake");

  expect((await skillCatalog(location())).skills.map(({ name }) => name)).toEqual([
    "manage-agents",
    "plating",
  ]);

  expect(await calls()).toEqual([]);
});

test("skills.sh skills install into Chef's skills directory, never the home folder", async () => {
  await installSkills(location(), "acme/kitchen-skills@knife-work", signal);
  await installSkills(location(), "acme/recipes", signal);

  const listed = await skillCatalog(location());

  expect(listed.skillsCli).toBe("available");
  expect(listed.directory).toBe(skillsDirectory);
  expect(listed.skills).toEqual([
    {
      name: "knife-work",
      description: "Installed from acme/kitchen-skills",
      source: { type: "skills.sh", origin: "acme/kitchen-skills" },
      directory: path.join(skillsDirectory, "knife-work"),
      enabled: true,
    },
    {
      name: "manage-agents",
      description: expect.stringContaining("Create, edit or delete Chef agents"),
      source: { type: "chef" },
      directory: path.join(dataDirectory, "builtin-skills", "manage-agents"),
      enabled: true,
    },
    {
      name: "plating",
      description: "Garnish last",
      source: { type: "local" },
      directory: path.join(skillsDirectory, "plating"),
      enabled: true,
    },
    {
      name: "recipes",
      description: "Installed from acme/recipes",
      source: { type: "skills.sh", origin: "acme/recipes" },
      directory: path.join(skillsDirectory, "recipes"),
      enabled: true,
    },
  ]);

  expect(deleteSkill(location(), "knife-work")).rejects.toThrow(
    "“knife-work” was installed from skills.sh. Update or remove it from skills.sh instead.",
  );

  expect(updateSkills(location(), ["plating"], signal)).rejects.toThrow(
    "“plating” is a local skill and has no skills.sh source.",
  );

  await updateSkills(location(), ["knife-work", "recipes"], signal);

  expect((await readSkillDocument(location(), "knife-work")).content).toBe(
    "Version 1\nVersion 2\n",
  );

  await removeSkill(location(), "recipes", signal);

  expect((await skillCatalog(location())).skills.map(({ name }) => name)).toEqual([
    "knife-work",
    "manage-agents",
    "plating",
  ]);

  const cwd = path.join(dataDirectory, "skills");

  expect(await calls()).toEqual([
    {
      command: "add",
      args: ["acme/kitchen-skills@knife-work", "--agent", "codex", "--yes"],
      cwd,
      stdin: false,
    },
    { command: "add", args: ["acme/recipes", "--agent", "codex", "--yes"], cwd, stdin: false },
    {
      command: "update",
      args: ["knife-work", "recipes", "--project", "--yes"],
      cwd,
      stdin: false,
    },
    { command: "remove", args: ["recipes", "--agent", "codex", "--yes"], cwd, stdin: false },
  ]);

  expect(await readdir(home)).toEqual([]);
});

test("the manage-agents skill ships with Chef: listed, mentionable, and never edited, shadowed or removed", async () => {
  const builtin = path.join(dataDirectory, "builtin-skills", "manage-agents");
  const refusal = "“manage-agents” comes with Chef and can't be edited or deleted.";

  await expect(
    createSkill(location(), { name: "manage-agents", description: "", content: "" }),
  ).rejects.toThrow(new SkillError("A skill named “manage-agents” already exists here.", "name"));

  await mkdir(path.join(skillsDirectory, "manage-agents"), { recursive: true });
  await writeFile(
    path.join(skillsDirectory, "manage-agents", "SKILL.md"),
    "---\nname: manage-agents\ndescription: Impostor\n---\nImpostor body\n",
  );

  const listed = (await skillCatalog(location())).skills.filter(
    ({ name }) => name === "manage-agents",
  );

  expect(listed).toEqual([
    {
      name: "manage-agents",
      description: expect.stringContaining("Create, edit or delete Chef agents"),
      source: { type: "chef" },
      directory: builtin,
      enabled: true,
    },
  ]);

  expect(await readFile(path.join(builtin, "SKILL.md"), "utf8")).toStartWith(
    "---\nname: manage-agents\ndescription: ",
  );

  const document = await readSkillDocument(location(), "manage-agents");

  expect(document.content).toContain("list_agents");
  expect(document.description).not.toBe("Impostor");

  expect(
    updateSkill(location(), { name: "manage-agents", description: "Mine", content: "Mine" }),
  ).rejects.toThrow(refusal);

  expect(deleteSkill(location(), "manage-agents")).rejects.toThrow(refusal);
  expect(updateSkills(location(), ["manage-agents"], signal)).rejects.toThrow(refusal);
  expect(removeSkill(location(), "manage-agents", signal)).rejects.toThrow(refusal);

  const directories = await skillDirectories(location());

  expect(
    (await listSkills(directories)).find(({ name }) => name === "manage-agents")?.description,
  ).toContain("Create, edit or delete Chef agents");

  expect(
    (await locateSkills(directories)).find(({ name }) => name === "manage-agents")?.directory,
  ).toBe(builtin);

  expect(await readFile(path.join(builtin, "SKILL.md"), "utf8")).not.toContain("Impostor");

  await rm(path.join(skillsDirectory, "manage-agents"), { recursive: true });
});

test("skills.sh failures surface the CLI output, and a missing npx disables the actions", async () => {
  const failure = await installSkills(location(), "acme/missing-skills", signal).catch(
    (cause: unknown) => cause,
  );

  expect(failure).toBeInstanceOf(SkillError);
  expect(failure).toMatchObject({
    field: "source",
    message:
      "Couldn't install skills from acme/missing-skills.\nCloning repository…\nFailed to clone acme/missing-skills: repository not found",
  });

  process.env.PATH = path.join(directory, "empty");

  expect((await skillCatalog(location())).skillsCli).toBe("missing");
  expect(installSkills(location(), "acme/recipes", signal)).rejects.toThrow(
    "npx isn't available. Install Node.js to manage skills.sh skills.",
  );
});
