import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

import { Effect, Schema } from "effect";

import type { PiTool } from "./sdk";

const EditParams = Schema.Struct({
  path: Schema.String,
  edits: Schema.Array(
    Schema.Struct({
      op: Schema.Literals(["replace", "insert_after", "insert_before"]),
      start: Schema.String,
      end: Schema.optional(Schema.String),
      lines: Schema.optional(Schema.Array(Schema.String)),
    }),
  ),
});

const alphabet = "0123456789abcdefghjkmnpqrstvwxyz";

export function lineHash(line: string): string {
  // SAFETY: FNV-1a over the line without trailing whitespace, so a stray space or \r never breaks an anchor; two characters keep the read output small, and the line number disambiguates collisions.
  let hash = 0x811c9dc5;

  for (const char of line.replace(/^\uFEFF/, "").trimEnd()) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }

  return alphabet[hash & 31]! + alphabet[(hash >>> 5) & 31]!;
}

export const anchor = (number: number, line: string): string => `${number}#${lineHash(line)}`;

const tagged = (number: number, line: string): string => `${anchor(number, line)}:${line}`;

// SAFETY: tags only the leading output lines that are exactly the file's lines from `offset`, so Pi's truncation notices and over-long-line hints pass through untouched.
export function tagReadOutput(
  output: string,
  fileLines: readonly string[],
  offset: number,
): string {
  const lines = output.split("\n");
  let index = 0;

  while (index < lines.length && offset - 1 + index < fileLines.length) {
    const fileLine = fileLines[offset - 1 + index]!;

    if (lines[index] !== fileLine) break;
    lines[index] = tagged(offset + index, fileLine);
    index += 1;
  }

  return lines.join("\n");
}

export interface HashlineEdit {
  readonly op: "replace" | "insert_after" | "insert_before";
  readonly start: string;
  readonly end?: string | undefined;
  readonly lines?: readonly string[] | undefined;
}

interface Resolved {
  readonly op: HashlineEdit["op"];
  readonly from: number;
  readonly to: number;
  readonly lines: readonly string[];
}

export class HashlineError extends Error {}

function context(fileLines: readonly string[], number: number): string {
  const from = Math.max(1, number - 2);
  const to = Math.min(fileLines.length, number + 2);
  const rows: string[] = [];

  for (let n = from; n <= to; n++) rows.push(`  ${tagged(n, fileLines[n - 1]!)}`);
  return rows.join("\n");
}

function parseAnchor(value: string, fileLines: readonly string[], problems: string[]): number {
  const match = /^\s*(\d+)\s*(?:#\s*([0-9a-z]{2}))?/.exec(value);

  if (!match) {
    problems.push(`"${value}" is not an anchor; use LINE#HASH as shown by read, such as 12#ab.`);

    return -1;
  }

  const number = Number(match[1]);

  if (number === 0 && match[2] === undefined) return 0;
  if (match[2] === undefined) {
    problems.push(`"${value}" has no hash; use LINE#HASH as shown by read.`);

    return -1;
  }

  if (number < 1 || number > fileLines.length) {
    problems.push(`Line ${number} does not exist; the file has ${fileLines.length} lines.`);

    return -1;
  }

  if (lineHash(fileLines[number - 1]!) !== match[2]) {
    problems.push(
      `Anchor ${number}#${match[2]} no longer matches the file. Current lines:\n${context(fileLines, number)}`,
    );

    return -1;
  }

  return number;
}

export interface HashlineResult {
  readonly lines: string[];
  readonly summary: string;
}

// SAFETY: every edit is checked against the same snapshot before any is applied, so a call lands whole or not at all.
export function applyHashlineEdits(
  fileLines: readonly string[],
  edits: readonly HashlineEdit[],
): HashlineResult {
  if (edits.length === 0) throw new HashlineError("No edits given.");
  const problems: string[] = [];
  const resolved: Resolved[] = [];

  for (const edit of edits) {
    const from = parseAnchor(edit.start, fileLines, problems);
    const to = edit.end === undefined ? from : parseAnchor(edit.end, fileLines, problems);

    if (from < 0 || to < 0) continue;
    if (edit.op === "replace" && from === 0) problems.push(`replace needs a line anchor, not 0.`);
    else if (edit.op === "insert_before" && from === 0)
      problems.push(`insert_before needs a line anchor; use insert_after 0 to insert at the top.`);
    else if (to < from) problems.push(`Range ${edit.start}..${edit.end} ends before it starts.`);
    else if (edit.op !== "replace" && edit.end !== undefined)
      problems.push(`${edit.op} takes only start, not end.`);
    else if (edit.op !== "replace" && (edit.lines ?? []).length === 0)
      problems.push(`${edit.op} at ${edit.start} has no lines to insert.`);
    else resolved.push({ op: edit.op, from, to, lines: edit.lines ?? [] });
  }

  const ranges = resolved.filter((edit) => edit.op === "replace");

  for (const [i, a] of ranges.entries())
    for (const b of ranges.slice(i + 1))
      if (a.from <= b.to && b.from <= a.to)
        problems.push(
          `Replaced ranges ${a.from}-${a.to} and ${b.from}-${b.to} overlap; merge them.`,
        );

  for (const insert of resolved.filter((edit) => edit.op !== "replace"))
    for (const range of ranges)
      if (insert.from >= range.from && insert.from <= range.to)
        problems.push(
          `${insert.op} at line ${insert.from} falls inside replaced range ${range.from}-${range.to}; put the new lines in that replace instead.`,
        );

  if (problems.length > 0)
    throw new HashlineError(`No edits were applied.\n${problems.join("\n")}`);

  // SAFETY: applied bottom-up so earlier line numbers stay valid; at one line, inserts after it go first, then the replace, then inserts before it.
  const rank = { insert_after: 0, replace: 1, insert_before: 2 } as const;
  const ordered = [...resolved].sort((a, b) => b.from - a.from || rank[a.op] - rank[b.op]);
  const lines = [...fileLines];

  for (const edit of ordered) {
    if (edit.op === "replace") lines.splice(edit.from - 1, edit.to - edit.from + 1, ...edit.lines);
    else if (edit.op === "insert_after") lines.splice(edit.from, 0, ...edit.lines);
    else lines.splice(edit.from - 1, 0, ...edit.lines);
  }

  return { lines, summary: `Applied ${edits.length} edit${edits.length === 1 ? "" : "s"}.` };
}

interface FileText {
  readonly bom: string;
  readonly eol: string;
  readonly lines: string[];
  readonly finalNewline: boolean;
}

export function splitFile(raw: string): FileText {
  const bom = raw.startsWith("\uFEFF") ? "\uFEFF" : "";
  const body = raw.slice(bom.length);
  const eol = body.includes("\r\n") ? "\r\n" : "\n";
  const normalized = body.replace(/\r\n/g, "\n");
  const finalNewline = normalized.endsWith("\n");
  const lines = (finalNewline ? normalized.slice(0, -1) : normalized).split("\n");

  return { bom, eol, lines: normalized === "" ? [] : lines, finalNewline };
}

export const joinFile = (file: FileText, lines: readonly string[]): string =>
  file.bom + lines.join(file.eol) + (file.finalNewline && lines.length > 0 ? file.eol : "");

// SAFETY: split exactly as Pi's read splits, so tags line up with its output.
const readLines = (raw: string): string[] => raw.split("\n");

const textOf = (content: readonly { type: string; text?: string }[]) =>
  content.flatMap((part) => (part.type === "text" && part.text !== undefined ? [part.text] : []));

type PiReadSdk = Pick<
  typeof import("@earendil-works/pi-coding-agent"),
  "createReadToolDefinition" | "defineTool" | "withFileMutationQueue"
>;

// SAFETY: wraps Pi's own read, so images, truncation and paths behave as before; only text output gains anchors.
export function hashlineReadTool(sdk: PiReadSdk, cwd: string): PiTool {
  const read = sdk.createReadToolDefinition(cwd);

  return sdk.defineTool({
    ...read,
    description: `${read.description} Each text line is shown as LINE#HASH:content; pass LINE#HASH anchors to edit.`,
    execute: async (toolCallId, params, signal, update, ctx) => {
      const result = await read.execute(toolCallId, params, signal, update, ctx);

      const { path, offset } = params;

      if (
        textOf(result.content).length === 0 ||
        result.content.some((part) => part.type === "image")
      )
        return result;

      const fileLines = readLines(await readFile(resolve(cwd, path), "utf8"));

      return {
        ...result,
        content: result.content.map((part) =>
          part.type === "text"
            ? { ...part, text: tagReadOutput(part.text, fileLines, Math.max(1, offset ?? 1)) }
            : part,
        ),
      };
    },
  });
}

const editSchema = {
  type: "object",
  additionalProperties: false,
  required: ["path", "edits"],
  properties: {
    path: { type: "string", description: "Path to the file to edit (relative or absolute)" },
    edits: {
      type: "array",
      minItems: 1,
      description:
        "Edits applied together against the file as last read; all anchors refer to that snapshot.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["op", "start"],
        properties: {
          op: {
            type: "string",
            enum: ["replace", "insert_after", "insert_before"],
            description:
              "replace: swap lines start..end (inclusive) for `lines`; empty `lines` deletes them. insert_after / insert_before: add `lines` next to start. insert_after with start 0 inserts at the top of the file.",
          },
          start: { type: "string", description: "Anchor LINE#HASH from read, e.g. 12#ab." },
          end: {
            type: "string",
            description: "Last anchor of a replace range; omit to replace only start.",
          },
          lines: {
            type: "array",
            items: { type: "string" },
            description:
              "New file lines, verbatim with indentation and without LINE#HASH: prefixes.",
          },
        },
      },
    },
  },
} as const;

const result = (message: string, isError = false) => ({
  content: [{ type: "text" as const, text: message }],
  details: undefined,
  isError,
});

export function hashlineEditTool(sdk: PiReadSdk, cwd: string): PiTool {
  return {
    name: "edit",
    label: "edit",
    description:
      "Edit a file by line anchors. read shows each line as LINE#HASH:content; refer to lines by those LINE#HASH anchors instead of quoting text. Edits whose anchors no longer match the file are rejected with the current lines, so nothing is applied. All edits in one call use the same snapshot; never send overlapping ranges.",
    promptSnippet: "Edit files by LINE#HASH anchors from read",
    promptGuidelines: [
      "Use edit with LINE#HASH anchors from your latest read of that file; anchors change after each edit, so use the anchors edit returns or read again.",
      "Batch all changes to one file in a single edit call.",
    ],
    parameters: editSchema,
    execute: async (_toolCallId, params) => {
      const { path, edits } = Schema.decodeUnknownSync(EditParams)(params);
      const absolute = resolve(cwd, path);

      return sdk.withFileMutationQueue(absolute, () =>
        Effect.runPromise(
          Effect.gen(function* () {
            const raw = yield* Effect.tryPromise(() => readFile(absolute, "utf8")).pipe(
              Effect.mapError(
                () => new HashlineError(`Cannot read ${path}; use write to create a new file.`),
              ),
            );

            const file = splitFile(raw);
            const applied = yield* Effect.try({
              try: () => applyHashlineEdits(file.lines, edits),
              catch: (error) =>
                error instanceof HashlineError ? error : new HashlineError(String(error)),
            });

            yield* Effect.promise(() => writeFile(absolute, joinFile(file, applied.lines), "utf8"));

            return result(
              `${applied.summary} ${path}\n${changedContext(file.lines, applied.lines)}`,
            );
          }).pipe(Effect.catch((error) => Effect.succeed(result(error.message, true)))),
        ),
      );
    },
  };
}

// SAFETY: the changed region comes back with fresh anchors, so a follow-up edit needs no re-read.
function changedContext(before: readonly string[], after: readonly string[]): string {
  let head = 0;

  while (head < before.length && head < after.length && before[head] === after[head]) head++;
  let tail = 0;

  while (
    tail < before.length - head &&
    tail < after.length - head &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  )
    tail++;

  const from = Math.max(0, head - 2);
  const to = Math.min(after.length, after.length - tail + 2);

  if (to - from > 60) return "Read the file again for updated anchors.";
  const rows: string[] = [];

  for (let n = from; n < to; n++) rows.push(tagged(n + 1, after[n]!));
  return rows.length === 0 ? "The file is now empty." : rows.join("\n");
}
