import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, join, sep } from "node:path";

import { type BotSkills, botUsesSkill } from "@chef/domain";

import { repositoryRoot } from "../../skills/discovery";
import type { LocatedSkill } from "../../skills/locate";

const contextNames = ["AGENTS.md", "CLAUDE.md"] as const;

interface ContextFile {
  readonly name: (typeof contextNames)[number];
  readonly directory: string;
  readonly path: string;
  readonly text: string;
}

async function contextFiles(cwd: string): Promise<ContextFile[]> {
  const root = (await repositoryRoot(cwd))?.root ?? cwd;
  const directories = [cwd];

  for (let current = cwd; current !== root && dirname(current) !== current;)
    directories.unshift((current = dirname(current)));

  const found = await Promise.all(
    directories.flatMap((directory) =>
      contextNames.map(async (name) => {
        const path = join(directory, name);
        const text = await readFile(path, "utf8").catch(() => undefined);

        return text === undefined ? [] : [{ name, directory, path, text }];
      }),
    ),
  );

  return found.flat();
}

export async function contextFingerprint(cwd: string): Promise<string> {
  const files = await contextFiles(cwd);

  return createHash("sha256")
    .update(JSON.stringify(files.map(({ path, text }) => [path, text])))
    .digest("hex");
}

export type ReadsInstructions = "AGENTS.md" | "CLAUDE.md" | "both" | "neither";

export async function projectInstructions(reads: ReadsInstructions, cwd: string): Promise<string> {
  if (reads === "both") return "";

  const files = await contextFiles(cwd);

  return files
    .filter(
      ({ name, directory }) =>
        name !== reads &&
        !files.some(
          (other) =>
            other.directory === directory &&
            other.name !== name &&
            (reads === "neither" ? other.name === "AGENTS.md" : other.name === reads),
        ),
    )
    .map(
      ({ path, text }) => `<project_instructions path="${path}">\n${text}\n</project_instructions>`,
    )
    .join("\n\n");
}

const escaped = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export function skillInstructions(
  skills: ReadonlyArray<LocatedSkill>,
  scope: BotSkills | undefined,
  own: string | undefined,
): string {
  const usable = skills.filter(
    ({ name, directory }) =>
      (own !== undefined && directory.startsWith(`${own}${sep}`)) ||
      scope === undefined ||
      botUsesSkill(scope, name),
  );

  if (usable.length === 0) return "";

  return [
    "These skills give instructions for specific tasks. When a task matches a description, read that skill's file before you start. Resolve its relative paths against the skill's folder.",
    "<available_skills>",
    ...usable.map(
      ({ name, description, directory }) =>
        `<skill><name>${escaped(name)}</name><description>${escaped(description)}</description><location>${escaped(join(directory, "SKILL.md"))}</location></skill>`,
    ),
    "</available_skills>",
  ].join("\n");
}
