import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";

import {
  type InstalledSkill,
  type Skill,
  type SkillCatalog,
  type SkillDocument,
  type SkillSource,
  skillContentLimit,
} from "@chef/domain";
import { Option, Schema } from "effect";

import { hasErrorCode } from "./errors";
import {
  type LocatedSkill,
  locateSkillsIn,
  repositorySkillsDirectory,
  userSkillsDirectory,
} from "./prompt-context";
import { execute } from "./tools";

export class SkillError extends Error {
  constructor(
    message: string,
    readonly field?: "name" | "source",
  ) {
    super(message);
  }
}

export interface SkillLocation {
  scope: Skill["scope"];
  directory: string;
  configDirectory: string | null;
  cliDirectory: string;
}

const homeDirectory = () => process.env.HOME || homedir();

export const userSkillLocation = (configDirectory: string | null): SkillLocation => ({
  scope: "user",
  directory: userSkillsDirectory(configDirectory),
  configDirectory,
  cliDirectory: homeDirectory(),
});

export const repositorySkillLocation = (
  repositoryPath: string,
  configDirectory: string | null,
): SkillLocation => ({
  scope: "project",
  directory: repositorySkillsDirectory(repositoryPath),
  configDirectory,
  cliDirectory: repositoryPath,
});

const maxSkillFileBytes = 1024 * 1024;

const SkillsLock = Schema.Struct({
  skills: Schema.Record({ key: Schema.String, value: Schema.Unknown }),
});

const decodeLock = Schema.decodeUnknownOption(Schema.parseJson(SkillsLock));
const decodeLockEntry = Schema.decodeUnknownOption(Schema.Struct({ source: Schema.String }));

function lockPath(location: SkillLocation): string {
  if (location.scope === "project") return join(location.cliDirectory, "skills-lock.json");

  const state = process.env.XDG_STATE_HOME;

  return state
    ? join(state, "skills", ".skill-lock.json")
    : join(homeDirectory(), ".agents", ".skill-lock.json");
}

async function readLock(location: SkillLocation): Promise<Map<string, string>> {
  const text = await readFile(lockPath(location), "utf8").catch((cause: unknown) => {
    if (hasErrorCode(cause, "ENOENT") || hasErrorCode(cause, "ENOTDIR")) return "";
    throw cause;
  });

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

async function installedSkills(location: SkillLocation): Promise<InstalledSkill[]> {
  const [skills, lock] = await Promise.all([
    locateSkillsIn(location.directory, location.scope),
    readLock(location),
  ]);

  return skills
    .map((skill) => ({ ...skill, source: sourceOf(skill, lock) }))
    .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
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

export async function skillCatalog(input: {
  configDirectory: string | null;
  repositories: ReadonlyArray<{ projectId: string; repositoryId: string; path: string }>;
}): Promise<SkillCatalog> {
  const user = userSkillLocation(input.configDirectory);
  const [userSkills, skillsCli, ...repositories] = await Promise.all([
    installedSkills(user),
    skillsCliStatus(),
    ...input.repositories.map(async (repository) => {
      const location = repositorySkillLocation(repository.path, input.configDirectory);

      return {
        projectId: repository.projectId,
        repositoryId: repository.repositoryId,
        directory: location.directory,
        skills: await installedSkills(location),
      };
    }),
  ]);

  return { user: { directory: user.directory, skills: userSkills }, repositories, skillsCli };
}

async function findSkill(location: SkillLocation, name: string): Promise<InstalledSkill> {
  const skill = (await installedSkills(location)).find((item) => item.name === name);

  if (!skill) throw new SkillError(`The skill “${name}” no longer exists.`);

  return skill;
}

async function findLocalSkill(location: SkillLocation, name: string): Promise<InstalledSkill> {
  const skill = await findSkill(location, name);

  if (skill.source.type !== "local")
    throw new SkillError(
      `“${name}” was installed from skills.sh. Update or remove it from skills.sh instead.`,
    );

  return skill;
}

function splitSkillFile(text: string): { fields: string[]; body: string } {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);

  if (lines[0]?.trimEnd() !== "---") return { fields: [], body: text };

  const end = lines.findIndex(
    (line, index) => index > 0 && (line.trimEnd() === "---" || line.trimEnd() === "..."),
  );

  if (end === -1) return { fields: [], body: text };

  const fields: string[] = [];
  let skipping = false;

  for (const line of lines.slice(1, end)) {
    if (/^(?:name|description):(?:[ \t]|$)/.test(line)) skipping = true;
    else if (!/^(?:[ \t]|$)/.test(line)) skipping = false;

    if (!skipping) fields.push(line);
  }

  return { fields, body: lines.slice(end + 1).join("\n") };
}

const plainScalar = /^[A-Za-z][^\n:#"'`{}[\],&*!|>%@]*$/;
const reservedScalar = /^(?:true|false|yes|no|on|off|null|y|n|~)$/i;

const yamlScalar = (value: string) =>
  plainScalar.test(value) && value.trim() === value && !reservedScalar.test(value)
    ? value
    : JSON.stringify(value);

function skillFile(
  input: { name: string; description: string; content: string },
  fields: readonly string[] = [],
): string {
  const body = input.content.replace(/^(?:[ \t]*\r?\n)+/, "").trimEnd();

  return [
    "---",
    `name: ${input.name}`,
    `description: ${yamlScalar(input.description.trim())}`,
    ...fields,
    "---",
    ...(body.length > 0 ? [body] : []),
    "",
  ].join("\n");
}

async function readSkillFile(directory: string): Promise<string> {
  const path = join(directory, "SKILL.md");

  if ((await stat(path)).size > maxSkillFileBytes)
    throw new SkillError("This skill is too large to edit in Chef.");

  return readFile(path, "utf8");
}

export async function readSkillDocument(
  location: SkillLocation,
  name: string,
): Promise<SkillDocument> {
  const skill = await findSkill(location, name);
  const { body } = splitSkillFile(await readSkillFile(skill.directory));
  const content = body.replace(/^(?:[ \t]*\r?\n)+/, "");

  if (content.length > skillContentLimit)
    throw new SkillError("This skill is too large to edit in Chef.");

  return { name: skill.name, description: skill.description, content };
}

export async function createSkill(
  location: SkillLocation,
  input: { name: string; description: string; content: string },
): Promise<void> {
  if ((await installedSkills(location)).some((skill) => skill.name === input.name))
    throw new SkillError(`A skill named “${input.name}” already exists here.`, "name");

  const directory = join(location.directory, input.name);

  await mkdir(location.directory, { recursive: true });
  await mkdir(directory).catch((cause: unknown) => {
    if (hasErrorCode(cause, "EEXIST"))
      throw new SkillError(`A folder named “${input.name}” already exists here.`, "name");

    throw cause;
  });

  await writeFile(join(directory, "SKILL.md"), skillFile(input), { flag: "wx" });
}

export async function updateSkill(
  location: SkillLocation,
  input: { name: string; description: string; content: string },
): Promise<void> {
  const skill = await findLocalSkill(location, input.name);
  const { fields } = splitSkillFile(await readSkillFile(skill.directory));

  await writeFile(join(skill.directory, "SKILL.md"), skillFile(input, fields));
}

export async function deleteSkill(location: SkillLocation, name: string): Promise<void> {
  const skill = await findLocalSkill(location, name);

  await rm(skill.directory, { recursive: true });
}

const terminalEscape = new RegExp(String.raw`\u001b\[[0-9;?]*[A-Za-z]`, "g");

const cliNoise = /^(?:Tip:|Canceled$|Cancelled$|Done!?$|Installation failed$)/;

const CliFailure = Schema.Struct({ stdout: Schema.String, stderr: Schema.String });
const cliFailure = Schema.decodeUnknownOption(CliFailure);
const timedOut = Schema.is(Schema.Struct({ killed: Schema.Literal(true) }));

function cliReason(cause: unknown): string {
  return Option.match(cliFailure(cause), {
    onNone: () => "",
    onSome: ({ stdout, stderr }) =>
      `${stdout}\n${stderr}`
        .replace(terminalEscape, "")
        .split("\n")
        .map((line) => (line.split("\r").at(-1) ?? "").replace(/^[\s│┌└◇◆●■▲✗✓-]+/u, ""))
        .filter((line) => /[A-Za-z]/.test(line) && !cliNoise.test(line))
        .slice(-6)
        .join("\n")
        .slice(-1200),
  });
}

let cliQueue: Promise<unknown> = Promise.resolve();

async function runSkillsCli(
  location: SkillLocation,
  args: readonly string[],
  action: string,
  signal: AbortSignal,
): Promise<void> {
  const folder = await stat(location.cliDirectory).catch(() => null);

  if (!folder?.isDirectory())
    throw new SkillError(`Couldn't ${action}: ${location.cliDirectory} doesn't exist.`);

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    CI: "1",
    NO_COLOR: "1",
    FORCE_COLOR: "0",
    DISABLE_TELEMETRY: "1",
    DO_NOT_TRACK: "1",
    GIT_TERMINAL_PROMPT: "0",
    npm_config_yes: "true",
    npm_config_update_notifier: "false",
  };

  if (location.configDirectory !== null) env.CLAUDE_CONFIG_DIR = location.configDirectory;

  const run = cliQueue.then(() =>
    execute("npx", ["--yes", "skills@1", ...args], {
      cwd: location.cliDirectory,
      timeout: 170_000,
      maxBuffer: 4 * 1024 * 1024,
      encoding: "utf8",
      signal,
      env,
    }),
  );

  cliQueue = run.catch(() => undefined);

  await run.catch((cause: unknown) => {
    if (hasErrorCode(cause, "ENOENT"))
      throw new SkillError("npx isn't available. Install Node.js to manage skills.sh skills.");

    if (signal.aborted) throw new SkillError("The local service is shutting down.");
    if (timedOut(cause)) throw new SkillError(`Couldn't ${action}: skills.sh took too long.`);

    const reason = cliReason(cause);

    throw new SkillError(`Couldn't ${action}.${reason ? `\n${reason}` : ""}`);
  });
}

const scopeFlag = (location: SkillLocation) =>
  location.scope === "user" ? "--global" : "--project";

export function installSkills(
  location: SkillLocation,
  source: string,
  signal: AbortSignal,
): Promise<void> {
  return runSkillsCli(
    location,
    [
      "add",
      source,
      "--agent",
      "claude-code",
      ...(location.scope === "user" ? ["--global"] : []),
      "--yes",
    ],
    `install skills from ${source}`,
    signal,
  ).catch((cause: unknown) => {
    throw cause instanceof SkillError ? new SkillError(cause.message, "source") : cause;
  });
}

async function skillsShNames(location: SkillLocation, names: readonly string[]) {
  const skills = await installedSkills(location);

  return names.map((name) => {
    const skill = skills.find((item) => item.name === name);

    if (!skill) throw new SkillError(`The skill “${name}” no longer exists.`);
    if (skill.source.type !== "skills.sh")
      throw new SkillError(`“${name}” is a local skill and has no skills.sh source.`);

    return basename(skill.directory);
  });
}

export async function updateSkills(
  location: SkillLocation,
  names: readonly string[],
  signal: AbortSignal,
): Promise<void> {
  const folders = await skillsShNames(location, names);

  await runSkillsCli(
    location,
    ["update", ...folders, scopeFlag(location), "--yes"],
    names.length === 1 ? `update ${names[0]}` : "update skills",
    signal,
  );
}

export async function removeSkill(
  location: SkillLocation,
  name: string,
  signal: AbortSignal,
): Promise<void> {
  const [folder] = await skillsShNames(location, [name]);

  await runSkillsCli(
    location,
    [
      "remove",
      folder!,
      "--agent",
      "claude-code",
      ...(location.scope === "user" ? ["--global"] : []),
      "--yes",
    ],
    `remove ${name}`,
    signal,
  );
}
