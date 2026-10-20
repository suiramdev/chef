import { open, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { type Skill, SkillName, type WorkspaceEntry } from "@chef/domain";
import { Effect, Option, Schema } from "effect";

import { attempt, noneOnErrorCode, runPromise } from "./errors";
import { execute } from "./tools";

const fileCacheMilliseconds = 5000;
const maxListingBytes = 64 * 1024 * 1024;
const maxPathLength = 1024;
const maxSkillBytes = 64 * 1024;
const maxDescriptionLength = 1024;

interface WorkspaceFile {
  path: string;
  kind: WorkspaceEntry["kind"];
  lowerPath: string;
  lowerName: string;
}

const listings = new Map<string, { expires: number; files: Promise<WorkspaceFile[]> }>();

async function listFiles(root: string): Promise<WorkspaceFile[]> {
  const { stdout } = await execute(
    "git",
    [
      "--literal-pathspecs",
      "-C",
      root,
      "-c",
      "core.fsmonitor=false",
      "ls-files",
      "--cached",
      "--others",
      "--exclude-standard",
      "--deduplicate",
      "-z",
    ],
    {
      encoding: "buffer",
      timeout: 5000,
      maxBuffer: maxListingBytes,
      killSignal: "SIGKILL",
      env: {
        ...Object.fromEntries(
          Object.entries(process.env).filter(
            ([key]) => !(process.platform === "win32" ? key.toUpperCase() : key).startsWith("GIT_"),
          ),
        ),
        GIT_OPTIONAL_LOCKS: "0",
        GIT_TERMINAL_PROMPT: "0",
      },
    },
  );

  const entries: WorkspaceFile[] = [];
  const folders = new Set<string>();
  const entry = (path: string, kind: WorkspaceEntry["kind"]) => {
    const lowerPath = path.toLowerCase();
    const lowerName = lowerPath.slice(lowerPath.lastIndexOf("/") + 1);

    entries.push({
      path,
      kind,
      lowerPath: kind === "folder" ? `${lowerPath}/` : lowerPath,
      lowerName,
    });
  };

  for (const path of stdout.toString("utf8").split("\0")) {
    if (path.length === 0 || path.length > maxPathLength) continue;
    entry(path, "file");

    for (let end = path.lastIndexOf("/"); end > 0; end = path.lastIndexOf("/", end - 1)) {
      const folder = path.slice(0, end);

      if (folders.has(folder)) break;
      folders.add(folder);
      entry(folder, "folder");
    }
  }

  return entries;
}

function cachedFiles(root: string): Promise<WorkspaceFile[]> {
  const now = Date.now();
  const cached = listings.get(root);

  if (cached && cached.expires > now) return cached.files;

  for (const [key, entry] of listings) if (entry.expires <= now) listings.delete(key);

  const files = listFiles(root);
  const entry = { expires: now + fileCacheMilliseconds, files };
  listings.set(root, entry);
  files.catch(() => {
    if (listings.get(root) === entry) listings.delete(root);
  });

  return files;
}

function isSubsequence(query: string, text: string): boolean {
  let index = 0;

  for (const character of text) {
    if (character === query[index]) index += 1;
    if (index === query.length) return true;
  }

  return false;
}

function rank(file: WorkspaceFile, query: string): number | null {
  if (file.lowerName === query) return 0;
  if (file.lowerName.startsWith(query)) return 1;
  if (file.lowerName.includes(query)) return 2;
  if (file.lowerPath.includes(query)) return 3;
  if (isSubsequence(query, file.lowerPath)) return 4;

  return null;
}

export async function listWorkspaceFiles(
  roots: ReadonlyArray<{ repositoryId: string; path: string }>,
  query: string,
  limit = 50,
): Promise<WorkspaceEntry[]> {
  const needle = query.trim().toLowerCase();

  if (needle.length === 0 || roots.length === 0) return [];

  const listed = await Promise.allSettled(roots.map((root) => cachedFiles(root.path)));
  const failure = listed.find((result) => result.status === "rejected");

  if (failure && listed.every((result) => result.status === "rejected")) throw failure.reason;

  const matches: Array<WorkspaceEntry & { rank: number }> = [];

  listed.forEach((result, index) => {
    if (result.status === "rejected") return;
    const repositoryId = roots[index]!.repositoryId;

    for (const file of result.value) {
      const score = rank(file, needle);

      if (score !== null)
        matches.push({ repositoryId, path: file.path, kind: file.kind, rank: score });
    }
  });

  return matches
    .sort(
      (left, right) =>
        left.rank - right.rank ||
        left.path.length - right.path.length ||
        (left.path < right.path ? -1 : left.path > right.path ? 1 : 0),
    )
    .slice(0, limit)
    .map(({ rank: _rank, ...entry }) => entry);
}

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
    return Schema.decodeUnknownOption(Schema.parseJson(Schema.String))(`"${double[1]}"`).pipe(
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

const readSkill = (directory: string, entry: string, scope: Skill["scope"]) =>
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
            scope,
            directory: join(directory, entry),
          });
        }),
      ),
    ),
  );

const skillsIn = (directory: string, scope: Skill["scope"]) =>
  attempt(() => readdir(directory)).pipe(
    noneOnErrorCode("ENOENT"),
    noneOnErrorCode("ENOTDIR"),
    Effect.map((entries) => Option.getOrElse(Option.flatten(entries), () => [])),
    Effect.flatMap((entries) =>
      Effect.forEach(
        entries.filter((entry) => !entry.startsWith(".")),
        (entry) => readSkill(directory, entry, scope),
        { concurrency: 16 },
      ),
    ),
    Effect.map((skills) => skills.flatMap((skill) => Option.toArray(skill))),
  );

export const userSkillsDirectory = (configDirectory: string | null) =>
  join(configDirectory ?? process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "skills");

export const repositorySkillsDirectory = (repositoryPath: string) =>
  join(repositoryPath, ".claude", "skills");

export const locateSkillsIn = (directory: string, scope: Skill["scope"]) =>
  runPromise(skillsIn(directory, scope));

function locateSkills(input: {
  configDirectory: string | null;
  repositoryPaths: readonly string[];
}): Promise<LocatedSkill[]> {
  return runPromise(
    Effect.all(
      [
        skillsIn(userSkillsDirectory(input.configDirectory), "user"),
        ...input.repositoryPaths.map((path) =>
          skillsIn(repositorySkillsDirectory(path), "project"),
        ),
      ],
      { concurrency: "unbounded" },
    ).pipe(
      Effect.map(([user = [], ...projects]) => {
        const skills = new Map<string, LocatedSkill>();

        for (const skill of user) if (!skills.has(skill.name)) skills.set(skill.name, skill);

        const project = new Set<string>();

        for (const skill of projects.flat()) {
          if (project.has(skill.name)) continue;
          project.add(skill.name);
          skills.set(skill.name, skill);
        }

        return [...skills.values()].sort((left, right) =>
          left.name < right.name ? -1 : left.name > right.name ? 1 : 0,
        );
      }),
    ),
  );
}

export async function listSkills(input: {
  configDirectory: string | null;
  repositoryPaths: readonly string[];
}): Promise<Skill[]> {
  return (await locateSkills(input)).map(({ directory: _directory, ...skill }) => skill);
}

export async function resolveSkill(
  input: { configDirectory: string | null; repositoryPaths: readonly string[] },
  name: string,
): Promise<LocatedSkill | null> {
  return (await locateSkills(input)).find((skill) => skill.name === name) ?? null;
}
