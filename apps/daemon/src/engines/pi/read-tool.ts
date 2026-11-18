import { readFile, stat } from "node:fs/promises";
import { extname, isAbsolute } from "node:path";

import type * as PiSdkModule from "@earendil-works/pi-coding-agent";

type PiSdk = typeof PiSdkModule;

type ReadDefinition = ReturnType<PiSdk["createReadToolDefinition"]>;

// SAFETY: a read result stays in the context and is sent again with every later request, so a read without a limit returns one page, not Pi's 2000 lines.
export const readPageLines = 300;

// SAFETY: the outline unfolds blocks, outermost first, until it shows this many lines, and never unfolds one that would take it past the ceiling.
const outlineTarget = 50;
const outlineCeiling = 100;
const minimumFoldLines = 4;
const outlineMaxBytes = 2 * 1024 * 1024;
const outlineMaxLines = 20_000;

// SAFETY: prose and data files keep the plain page; folding hides the values a reader of those wants.
const codeExtensions: ReadonlySet<string> = new Set(
  (
    "ts tsx mts cts js jsx mjs cjs py pyi go rs java kt kts scala swift m mm c h cc cpp cxx hpp hh cs fs " +
    "rb php lua dart ex exs erl hs ml zig nim jl r sh bash zsh fish ps1 sql proto graphql gql " +
    "css scss sass less html vue svelte astro"
  )
    .split(" ")
    .map((extension) => `.${extension}`),
);

interface Fold {
  // SAFETY: 0-based indexes of the first and last body lines; the header line above and a closing line below stay visible.
  readonly start: number;
  readonly end: number;
  readonly children: Fold[];
}

const size = (fold: Fold) => fold.end - fold.start + 1;

const blank = (line: string) => line.trim() === "";

function indentation(line: string): number {
  let width = 0;

  for (const character of line) {
    if (character === " ") width += 1;
    else if (character === "\t") width += 4 - (width % 4);
    else break;
  }

  return width;
}

// SAFETY: language-agnostic: a block is a line followed by lines indented deeper than it (blank lines included, trailing blank lines left out), so every folded range is exactly the lines it names.
function blocks(lines: readonly string[]): Fold[] {
  const found: { start: number; end: number }[] = [];
  const open: { line: number; indent: number }[] = [];
  let lastText = -1;

  const close = (header: number) => {
    if (lastText - header >= minimumFoldLines) found.push({ start: header + 1, end: lastText });
  };

  lines.forEach((line, index) => {
    if (blank(line)) return;

    const indent = indentation(line);

    while (open.length > 0 && open[open.length - 1]!.indent >= indent) close(open.pop()!.line);

    open.push({ line: index, indent });
    lastText = index;
  });

  while (open.length > 0) close(open.pop()!.line);

  found.sort((left, right) => left.start - right.start || right.end - left.end);

  const roots: Fold[] = [];
  const parents: Fold[] = [];

  for (const { start, end } of found) {
    while (parents.length > 0 && parents[parents.length - 1]!.end < start) parents.pop();

    const fold: Fold = { start, end, children: [] };

    (parents[parents.length - 1]?.children ?? roots).push(fold);
    parents.push(fold);
  }

  return roots;
}

export interface Outline {
  readonly text: string;
  readonly lines: number;
}

// SAFETY: returns undefined when folding saves nothing or still leaves more than a page, so the caller falls back to the plain first page.
export function outline(source: string): Outline | undefined {
  const lines = source.split("\n");
  const roots = blocks(lines);

  if (roots.length === 0) return undefined;

  const folded = new Set<Fold>(roots);
  const queue = [...roots];
  let visible = lines.length - roots.reduce((total, fold) => total + size(fold) - 1, 0);

  while (visible < outlineTarget && queue.length > 0) {
    const fold = queue.shift()!;
    const revealed =
      size(fold) - fold.children.reduce((total, child) => total + size(child) - 1, 0) - 1;

    if (visible + revealed > outlineCeiling) continue;

    folded.delete(fold);
    visible += revealed;

    for (const child of fold.children) folded.add(child);

    queue.push(...fold.children);
  }

  if (visible > readPageLines) return undefined;

  const starts = new Map([...folded].map((fold) => [fold.start, fold]));
  const shown: string[] = [];
  const hidden = [...folded].sort((left, right) => left.start - right.start);

  for (let index = 0; index < lines.length; index += 1) {
    const fold = starts.get(index);

    if (fold === undefined) {
      shown.push(lines[index]!);

      continue;
    }

    const body = lines.slice(fold.start, fold.end + 1).find((line) => !blank(line)) ?? "";

    shown.push(
      `${body.slice(0, body.length - body.trimStart().length)}[… lines ${fold.start + 1}-${fold.end + 1} folded]`,
    );

    index = fold.end;
  }

  const first = hidden[0]!;
  const hiddenLines = hidden.reduce((total, fold) => total + size(fold), 0);

  return {
    text: `${shown.join("\n")}\n\n[Outline of a ${lines.length}-line file: ${hidden.length} ${hidden.length === 1 ? "block" : "blocks"} folded (${hiddenLines} lines). To open a folded block, read it with offset and limit, e.g. offset=${first.start + 1} limit=${size(first)}. Any read with offset returns the text itself.]`,
    lines: shown.length,
  };
}

async function outlineFile(path: string, signal: AbortSignal | undefined, maxBytes: number) {
  if (!isAbsolute(path) || !codeExtensions.has(extname(path).toLowerCase())) return undefined;

  try {
    const info = await stat(path);

    if (!info.isFile() || info.size > outlineMaxBytes) return undefined;

    const source = await readFile(path, { encoding: "utf8", signal });
    const count = source.split("\n").length;

    if (count <= readPageLines || count > outlineMaxLines || source.includes("\u0000"))
      return undefined;

    const result = outline(source);

    return result && Buffer.byteLength(result.text, "utf8") <= maxBytes ? result : undefined;
  } catch {
    // SAFETY: any failure (missing file, permissions, abort) falls through to Pi's own read, which reports it.
    return undefined;
  }
}

// SAFETY: wraps Pi's own read definition under the same name, so Chef's tool_call hook still resolves, gates and approves its path before execute runs; only the default page shrinks, and a whole read of a long code file returns an outline instead.
export function chefReadTool(
  sdk: Pick<PiSdk, "createReadToolDefinition" | "DEFAULT_MAX_BYTES" | "DEFAULT_MAX_LINES">,
  cwd: string,
): ReadDefinition {
  const base = sdk.createReadToolDefinition(cwd);

  return {
    ...base,
    description: `Read the contents of a file. Supports text files and images (jpg, png, gif, webp, bmp). Images are sent as attachments. Without a limit, a text read returns at most ${readPageLines} lines; output is always capped at ${sdk.DEFAULT_MAX_LINES} lines or ${sdk.DEFAULT_MAX_BYTES / 1024}KB. Reading a whole code file longer than ${readPageLines} lines (no offset, no limit) returns an outline with long blocks folded and their line ranges. Use offset/limit to read the lines you need, and continue with offset rather than rereading the whole file.`,
    async execute(toolCallId, params, signal, onUpdate, ctx) {
      if (params.offset === undefined && params.limit === undefined) {
        const summary = await outlineFile(params.path, signal, sdk.DEFAULT_MAX_BYTES);

        if (summary !== undefined)
          return {
            content: [{ type: "text", text: summary.text }],
            details: undefined,
            structuredContent: summary.text,
          };
      }

      return base.execute(
        toolCallId,
        { ...params, limit: params.limit ?? readPageLines },
        signal,
        onUpdate,
        ctx,
      );
    },
  };
}
