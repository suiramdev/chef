import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import type { createBashToolDefinition } from "@earendil-works/pi-coding-agent";
import { Option, Schema } from "effect";

type PiBash = ReturnType<typeof createBashToolDefinition>;

type PiBashResult = Awaited<ReturnType<PiBash["execute"]>>;

interface Collapse {
  readonly match: RegExp;
  readonly keep: number;
  readonly label: string;
}

interface Family {
  readonly name: string;
  readonly drop: readonly RegExp[];
  readonly collapse: readonly Collapse[];
  readonly emptyHeader?: RegExp;
}

export interface ShortenedOutput {
  readonly family: string;
  readonly text: string;
  readonly lines: number;
  readonly keptLines: number;
}

// SAFETY: below this size the output already costs little, and replacing it with a pointer to a file would cost the agent a read more often than it saves.
const minimumCharacters = 1000;

// SAFETY: a shortened result has to save at least a fifth of the output, or the indirection is not worth it.
const worthwhileRatio = 0.8;

// SAFETY: matches Pi's own 50 KB cap on what the model sees, so a shortened result never outgrows the result Pi would have sent.
const maximumShortenedBytes = 50 * 1024;

const successLines = { head: 40, tail: 40 };

const failureLines = { head: 100, tail: 60 };

const tests: Family = {
  name: "test runner",
  drop: [
    /^\s*\(pass\)\s/,
    /^\s*[\u2713\u2714\u221a]\s/,
    /^\s*PASS\s+\S/,
    /^\s*test \S.* \.\.\. ok$/,
    /^=== (RUN|PAUSE|CONT|NAME)\s/,
    /^\s*--- PASS: /,
  ],
  collapse: [],
  emptyHeader: /^\S.*\.(test|spec)\.[cm]?[jt]sx?:$/,
};

const installs: Family = {
  name: "package install",
  drop: [
    /^Progress: resolved \d+/,
    /^[+-]{3,}$/,
    /^\s*Downloading\s/,
    /^\[\d+\/\d+\] /,
    /^npm (http|timing|sill|verb) /,
    /^Resolving dependencies$/,
    /^Resolved, downloaded and extracted/,
  ],
  collapse: [
    {
      match: /^(npm warn|\s*warn|warning)\b.*\bdeprecated\b/i,
      keep: 3,
      label: "deprecation warnings",
    },
    { match: /^(npm warn|\s*warn|warning)\b.*\bpeer\b/i, keep: 3, label: "peer warnings" },
    { match: /^\s*[+-] @?[\w./-]+(@|\s)\S/, keep: 10, label: "package lines" },
  ],
};

const pip: Family = {
  name: "pip install",
  drop: [
    /^\s*(Collecting|Downloading|Using cached|Obtaining|Preparing metadata|Building wheels? for|Created wheel for|Stored in directory|Installing build dependencies|Getting requirements to build|Installing backend dependencies)\b/,
    /^\s*[━╸╺─]+\s+[\d.]+\/[\d.]+ [kMG]?B/,
  ],
  collapse: [
    { match: /^Requirement already satisfied:/, keep: 0, label: "already satisfied requirements" },
  ],
};

const cargo: Family = {
  name: "cargo",
  drop: [
    /^\s*(Compiling|Checking|Downloaded|Downloading|Fresh|Blocking|Documenting|Unpacking) /,
    /^\s*test \S.* \.\.\. ok$/,
  ],
  collapse: [{ match: /^\s*Adding \S+ v\d/, keep: 10, label: "added crates" }],
};

const go: Family = {
  name: "go",
  drop: [
    /^=== (RUN|PAUSE|CONT|NAME)\s/,
    /^\s*--- PASS: /,
    /^go: (downloading|finding|extracting) /,
  ],
  collapse: [],
};

const gitStatus: Family = {
  name: "git status",
  drop: [/^\s*\((use "git |commit or discard |create\/copy files and use )/],
  collapse: [{ match: /^\t/, keep: 40, label: "files" }],
};

const gitTransfer: Family = {
  name: "git",
  drop: [
    /^(remote: )?(Enumerating objects|Counting objects|Compressing objects|Receiving objects|Resolving deltas|Writing objects|Total \d+|Delta compression|Unpacking objects|Updating files|Checking out files|Filtering content)\b/,
    /^remote:\s*$/,
  ],
  collapse: [
    { match: /^ \S.*\s\|\s+(\d+ ?[+-]*|Bin .*)$/, keep: 20, label: "changed files" },
    { match: /^ (create|delete) mode \d+ /, keep: 10, label: "created or deleted files" },
    { match: /^ (rename|copy|mode change) /, keep: 10, label: "renamed files" },
  ],
};

const jsManagers: ReadonlySet<string> = new Set(["npm", "pnpm", "yarn", "bun"]);

const jsRunners: ReadonlySet<string> = new Set(["npx", "bunx"]);

const installCommands: ReadonlySet<string> = new Set([
  "install",
  "i",
  "ci",
  "add",
  "update",
  "up",
  "upgrade",
  "remove",
  "rm",
  "uninstall",
  "un",
]);

const runnerCommands: ReadonlySet<string> = new Set(["dlx", "exec", "x"]);

const cargoCommands: ReadonlySet<string> = new Set([
  "build",
  "b",
  "check",
  "c",
  "test",
  "t",
  "run",
  "r",
  "clippy",
  "install",
  "add",
  "update",
]);

const gitTransfers: ReadonlySet<string> = new Set([
  "clone",
  "fetch",
  "pull",
  "push",
  "merge",
  "rebase",
  "checkout",
  "switch",
  "cherry-pick",
  "stash",
  "am",
  "submodule",
]);

const gitValueOptions: ReadonlySet<string> = new Set([
  "-C",
  "-c",
  "--git-dir",
  "--work-tree",
  "--namespace",
]);

const testScript = /^test(:|$)/;

const unsafeShell = /[|;&<>`()\n\\]/;

const leadingCd = /^cd\s+[^\s;&|<>`$()'"\\]+\s*&&\s*/;

const assignment = /^[A-Za-z_]\w*=/;

const ansi = new RegExp(
  String.raw`\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(\u0007|\u001b\\)`,
  "g",
);

const after = (words: readonly string[], index: number): readonly string[] => {
  const rest = words.slice(index + 1);
  const start = rest.findIndex((word) => !word.startsWith("-"));

  return start === -1 ? [] : rest.slice(start);
};

// SAFETY: only one plain command is recognized, optionally after `cd <dir> &&`, leading variable assignments or a trailing `2>&1` (Pi already merges stderr). Pipes, chains, redirections, subshells and substitutions are left alone: their output may be several commands interleaved, or already shaped by the agent for a parser.
function commandWords(command: string): readonly string[] {
  const trimmed = command.trim().replace(/\s+2>&1$/, "");
  const rest = trimmed.replace(leadingCd, "");

  if (unsafeShell.test(rest)) return [];

  const words = rest.split(/\s+/).filter(Boolean);
  const start = words.findIndex((word) => !assignment.test(word));

  return start === -1 ? [] : words.slice(start);
}

function gitFamily(args: readonly string[]): Family | undefined {
  let index = 0;

  while (index < args.length && args[index]!.startsWith("-"))
    index += gitValueOptions.has(args[index]!) ? 2 : 1;

  const subcommand = args[index];

  if (subcommand === "status") return gitStatus;

  return subcommand !== undefined && gitTransfers.has(subcommand) ? gitTransfer : undefined;
}

function jsFamily(name: string, args: readonly string[]): Family | undefined {
  const index = args.findIndex((word) => !word.startsWith("-"));
  const subcommand = index === -1 ? undefined : args[index]!;

  if (subcommand === undefined) return name === "yarn" ? installs : undefined;
  if (installCommands.has(subcommand)) return installs;
  if (runnerCommands.has(subcommand)) return family(after(args, index));
  if (subcommand === "t" || testScript.test(subcommand)) return tests;
  if (subcommand === "run") return testScript.test(after(args, index)[0] ?? "") ? tests : undefined;

  return undefined;
}

function family(words: readonly string[]): Family | undefined {
  const [program, ...args] = words;

  if (program === undefined) return undefined;

  const name = basename(program).toLowerCase();
  const index = args.findIndex((word) => !word.startsWith("-"));
  const subcommand = index === -1 ? undefined : args[index];

  if (name === "git") return gitFamily(args);
  if (jsRunners.has(name)) return family(after(words, 0));
  if (jsManagers.has(name)) return jsFamily(name, args);
  if (name === "vitest" || name === "jest") return tests;
  if (name === "playwright") return subcommand === "test" ? tests : undefined;
  if (name === "pip" || name === "pip3") return subcommand === "install" ? pip : undefined;
  if ((name === "python" || name === "python3") && args[0] === "-m") return family(args.slice(1));
  if (name === "uv" && subcommand === "pip") return family(["pip", ...after(args, index)]);
  if (name === "cargo") return subcommand && cargoCommands.has(subcommand) ? cargo : undefined;
  if (name === "go") return subcommand === "test" || subcommand === "build" ? go : undefined;

  return undefined;
}

// SAFETY: a progress bar redraws its line with carriage returns; only what the terminal would finally show is kept.
const shownLine = (line: string): string =>
  (
    line
      .replace(ansi, "")
      .split("\r")
      .filter((part) => part.length > 0)
      .at(-1) ?? ""
  ).trimEnd();

function collapseRuns(lines: readonly string[], rules: readonly Collapse[]): string[] {
  const out: string[] = [];
  let rule: Collapse | undefined;
  let run = 0;

  const close = () => {
    if (rule && run > rule.keep) out.push(`[… ${run - rule.keep} more ${rule.label}]`);
    rule = undefined;
    run = 0;
  };

  for (const line of lines) {
    const matched = rules.find((candidate) => candidate.match.test(line));

    if (matched !== rule) close();

    if (matched === undefined) {
      out.push(line);

      continue;
    }

    rule = matched;
    run += 1;

    if (run <= matched.keep) out.push(line);
  }

  close();

  return out;
}

function withoutEmptyHeaders(lines: readonly string[], header: RegExp | undefined): string[] {
  if (header === undefined) return [...lines];

  return lines.filter((line, index) => {
    if (!header.test(line)) return true;

    const next = lines[index + 1];

    return next !== undefined && next.trim() !== "" && !header.test(next);
  });
}

function squeezed(lines: readonly string[]): string[] {
  const out: string[] = [];
  let previous: string | undefined;
  let repeats = 0;

  const flush = () => {
    if (previous !== undefined) out.push(repeats > 1 ? `${previous} (×${repeats})` : previous);
  };

  for (const line of lines) {
    if (line === previous && line.trim() !== "") {
      repeats += 1;

      continue;
    }

    if (line.trim() === "" && (previous === undefined || previous.trim() === "")) continue;

    flush();
    previous = line;
    repeats = 1;
  }

  flush();

  while (out.length > 0 && out.at(-1)!.trim() === "") out.pop();

  return out;
}

function capped(lines: readonly string[], exitCode: number): string[] {
  const { head, tail } = exitCode === 0 ? successLines : failureLines;

  if (lines.length <= head + tail) return [...lines];

  return [
    ...lines.slice(0, head),
    `[… ${lines.length - head - tail} lines omitted …]`,
    ...lines.slice(-tail),
  ];
}

// SAFETY: filters only remove lines they recognize as progress, passing checks or repeated notices, collapse long runs of alike lines and cap the line count; they never rewrite what is left, so any error or summary line the agent needs either stays or is still in the full output file.
export function shortenOutput(
  command: string,
  output: string,
  exitCode: number,
): ShortenedOutput | undefined {
  if (output.length < minimumCharacters) return undefined;

  const matched = family(commandWords(command));

  if (matched === undefined) return undefined;

  const lines = output.replace(/\n$/, "").split("\n");
  const shown = lines
    .map(shownLine)
    .filter((line) => !matched.drop.some((rule) => rule.test(line)));

  const kept = capped(
    squeezed(collapseRuns(withoutEmptyHeaders(shown, matched.emptyHeader), matched.collapse)),
    exitCode,
  );

  if (kept.length === 0 && exitCode !== 0) return undefined;

  const text = kept.length === 0 ? "(nothing left after removing progress lines)" : kept.join("\n");

  if (text.length > output.length * worthwhileRatio) return undefined;
  if (Buffer.byteLength(text) > maximumShortenedBytes) return undefined;

  return { family: matched.name, text, lines: lines.length, keptLines: kept.length };
}

const BashOutput = Schema.Struct({
  output: Schema.String,
  truncated: Schema.Boolean,
  exit_code: Schema.Number,
});

const decodeBashOutput = Schema.decodeUnknownOption(BashOutput);

// SAFETY: the full output is kept where Pi keeps its own, in a new file only the user can read; `wx` never follows a link someone else placed at the path.
async function savedOutput(output: string): Promise<string | undefined> {
  const path = join(tmpdir(), `chef-bash-${randomBytes(8).toString("hex")}.log`);

  return writeFile(path, output, { mode: 0o600, flag: "wx" }).then(
    () => path,
    () => undefined,
  );
}

async function shortenedResult(
  command: string,
  result: PiBashResult,
): Promise<PiBashResult | undefined> {
  const bash = Option.getOrUndefined(decodeBashOutput(result.structuredContent));

  // SAFETY: past Pi's 1 MB structured limit only Pi's own tail and full output file are complete, so its result stands.
  if (bash === undefined || bash.truncated) return undefined;

  const shortened = shortenOutput(command, bash.output, bash.exit_code);

  if (shortened === undefined) return undefined;

  const path = result.details?.fullOutputPath ?? (await savedOutput(bash.output));

  if (path === undefined) return undefined;

  const status = bash.exit_code === 0 ? "" : `\n\nCommand exited with code ${bash.exit_code}`;
  const note = `[Chef shortened this ${shortened.family} output from ${shortened.lines} lines to ${shortened.keptLines}. Full output: ${path}]`;

  return {
    ...result,
    content: [{ type: "text", text: `${shortened.text}\n\n${note}${status}` }],
    details: { fullOutputPath: path },
  };
}

// SAFETY: wraps Pi's bash definition without touching how the command runs: the spawn hook's environment, Chef's tool_call approval (keyed on the unchanged name) and the abort signal that kills the process group all stay Pi's. Only the model-facing text of a finished command changes; structuredContent, which codemode scripts receive, keeps the raw output.
export const shorteningBash = (bash: PiBash): PiBash => ({
  ...bash,
  description: `${bash.description} When a single installer, test runner or git command prints a lot, progress and passing-test lines are removed and the full output is saved to a file named at the end.`,
  execute: async (toolCallId, params, signal, onUpdate, ctx) => {
    const result = await bash.execute(toolCallId, params, signal, onUpdate, ctx);

    return (await shortenedResult(params.command, result)) ?? result;
  },
});
