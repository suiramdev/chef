import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { type SkillDocument, skillContentLimit } from "@chef/domain";

import { hasErrorCode } from "../shared/errors";
import {
  SkillError,
  type SkillLocation,
  findSkill,
  installedSkills,
  findLocalSkill,
} from "./catalog";

const maxSkillFileBytes = 1024 * 1024;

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
