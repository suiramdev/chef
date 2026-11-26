import { open, readdir } from "node:fs/promises";
import { join } from "node:path";

import { type Skill, SkillName } from "@chef/domain";
import { Effect, Option, Schema } from "effect";

import { attempt, noneOnErrorCode, runPromise } from "../shared/errors";

const maxSkillBytes = 64 * 1024;
const maxDescriptionLength = 1024;

function scalar(head: string, continuation: readonly string[]): string {
  if (head.startsWith("|") || head.startsWith(">")) {
    const indent = Math.min(
      ...continuation
        .filter((line) => line.trim().length > 0)
        .map((line) => line.length - line.trimStart().length),
    );

    const lines = continuation.map((line) => (line.trim().length > 0 ? line.slice(indent) : ""));

    if (head.startsWith("|")) return lines.join("\n").trim();

    return lines
      .join("\n")
      .split(/\n{2,}/)
      .map((paragraph) => paragraph.replaceAll("\n", " "))
      .join("\n")
      .trim();
  }

  const folded = [head, ...continuation.map((line) => line.trim())]
    .filter((line) => line.length > 0)
    .join(" ");

  const double = /^"((?:[^"\\]|\\.)*)"/.exec(folded);

  if (double)
    return Schema.decodeUnknownOption(Schema.fromJsonString(Schema.String))(`"${double[1]}"`).pipe(
      Option.getOrElse(() => double[1]!),
    );

  const single = /^'((?:[^']|'')*)'/.exec(folded);

  if (single) return single[1]!.replaceAll("''", "'");

  return folded.replace(/\s+#.*$/, "").trim();
}

function parseFrontmatter(text: string): Map<string, string> {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const fields = new Map<string, string>();

  if (lines[0]?.trimEnd() !== "---") return fields;

  for (let index = 1; index < lines.length;) {
    const line = lines[index]!;

    if (line.trimEnd() === "---" || line.trimEnd() === "...") return fields;
    index += 1;

    const field = /^([A-Za-z0-9_-]+):(?:[ \t]+(.*))?$/.exec(line);

    if (!field) continue;

    const continuation: string[] = [];

    while (index < lines.length && /^(?:[ \t]|$)/.test(lines[index]!)) {
      continuation.push(lines[index]!);
      index += 1;
    }

    while (continuation.length > 0 && continuation.at(-1)!.trim().length === 0) continuation.pop();
    fields.set(field[1]!, scalar((field[2] ?? "").trim(), continuation));
  }

  return new Map();
}

const isSkillName = Schema.is(SkillName);

const readPrefix = (path: string) =>
  Effect.acquireUseRelease(
    attempt(() => open(path, "r")),
    (handle) =>
      attempt(() => handle.read(Buffer.alloc(maxSkillBytes), 0, maxSkillBytes, 0)).pipe(
        Effect.map(({ buffer, bytesRead }) => buffer.subarray(0, bytesRead).toString("utf8")),
      ),
    (handle) => Effect.promise(() => handle.close()),
  );

export type LocatedSkill = Skill & { directory: string };

const readSkill = (directory: string, entry: string) =>
  readPrefix(join(directory, entry, "SKILL.md")).pipe(
    noneOnErrorCode("ENOENT"),
    noneOnErrorCode("ENOTDIR"),
    Effect.map((contents) =>
      Option.flatten(contents).pipe(
        Option.flatMap((text): Option.Option<LocatedSkill> => {
          const fields = parseFrontmatter(text);
          const declared = fields.get("name");
          const name = declared !== undefined && isSkillName(declared) ? declared : entry;

          if (!isSkillName(name)) return Option.none();

          return Option.some({
            name,
            description: (fields.get("description") ?? "").slice(0, maxDescriptionLength),
            directory: join(directory, entry),
          });
        }),
      ),
    ),
  );

const skillsIn = (directory: string) =>
  attempt(() => readdir(directory)).pipe(
    noneOnErrorCode("ENOENT"),
    noneOnErrorCode("ENOTDIR"),
    Effect.map((entries) => Option.getOrElse(Option.flatten(entries), () => [])),
    Effect.flatMap((entries) =>
      Effect.forEach(
        entries.filter((entry) => !entry.startsWith(".")),
        (entry) => readSkill(directory, entry),
        { concurrency: 16 },
      ),
    ),
    Effect.map((skills) => skills.flatMap((skill) => Option.toArray(skill))),
  );

export const locateSkillsIn = (directory: string) => runPromise(skillsIn(directory));

export function locateSkills(directories: readonly string[]): Promise<LocatedSkill[]> {
  return runPromise(
    Effect.forEach(directories, skillsIn, { concurrency: "unbounded" }).pipe(
      Effect.map((located) => {
        const skills = new Map<string, LocatedSkill>();

        for (const skill of located.flat())
          if (!skills.has(skill.name)) skills.set(skill.name, skill);

        return [...skills.values()].sort((left, right) =>
          left.name < right.name ? -1 : left.name > right.name ? 1 : 0,
        );
      }),
    ),
  );
}

export async function listSkills(directories: readonly string[]): Promise<Skill[]> {
  return (await locateSkills(directories)).map(({ directory: _directory, ...skill }) => skill);
}

export async function resolveSkill(
  directories: readonly string[],
  name: string,
): Promise<LocatedSkill | null> {
  return (await locateSkills(directories)).find((skill) => skill.name === name) ?? null;
}
