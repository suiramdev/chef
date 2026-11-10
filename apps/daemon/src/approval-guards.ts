import { homedir } from "node:os";
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";

import type { AgentApprovalAction } from "./agents";

// SAFETY: a guard names an action that always waits for the developer, whatever the approval mode or remembered rule. The checks are deterministic and cheap; they catch the common catastrophic shapes, not every way a shell can cause damage.

export interface GuardContext {
  cwd: string;
  workspaces: readonly string[];
  protectedDirectories: readonly string[];
  home?: string;
  // SAFETY: YOLO keeps only the guards against removing a critical path, administrator privileges and running a downloaded script; the original checkout, sensitive files and destructive git stop asking.
  criticalOnly?: boolean;
}

export function inside(root: string, path: string): boolean {
  const offset = relative(root, path);

  return (
    offset === "" || (!isAbsolute(offset) && offset !== ".." && !offset.startsWith(`..${sep}`))
  );
}

// SAFETY: editing hook, editor, agent, shell or credential configuration can run code later or leak secrets, so these paths always ask.
export const sensitiveSegments: ReadonlySet<string> = new Set([
  ".aws",
  ".cargo",
  ".claude",
  ".codex",
  ".devcontainer",
  ".git",
  ".gnupg",
  ".husky",
  ".idea",
  ".kube",
  ".mvn",
  ".ssh",
  ".vscode",
  ".yarn",
]);

export const sensitiveNames: ReadonlySet<string> = new Set([
  ".bash_aliases",
  ".bash_login",
  ".bash_logout",
  ".bash_profile",
  ".bashrc",
  ".bazelrc",
  ".bunfig.toml",
  ".claude.json",
  ".devcontainer.json",
  ".envrc",
  ".gitconfig",
  ".gitmodules",
  ".lefthook.yaml",
  ".lefthook.yml",
  ".mcp.json",
  ".npmrc",
  ".pnp.cjs",
  ".pnp.loader.mjs",
  ".pnpmfile.cjs",
  ".pre-commit-config.yaml",
  ".profile",
  ".ripgreprc",
  ".yarnrc",
  ".yarnrc.yml",
  ".zlogin",
  ".zlogout",
  ".zprofile",
  ".zshenv",
  ".zshrc",
  "bunfig.toml",
  "gradle-wrapper.properties",
  "lefthook.yaml",
  "lefthook.yml",
  "maven-wrapper.properties",
]);

// SAFETY: segments are taken below the workspace (or home) that holds the path, so a workspace that itself lives under a dot folder is not sensitive as a whole.
export function sensitivePath(
  path: string,
  workspaces: readonly string[],
  home: string = homedir(),
): boolean {
  const root =
    workspaces.find((workspace) => inside(workspace, path)) ?? (inside(home, path) ? home : "/");

  const segments = relative(root, path).split(sep);

  return (
    segments.some(
      (segment, index) =>
        sensitiveSegments.has(segment) || (segment === ".config" && segments[index + 1] === "git"),
    ) || sensitiveNames.has(basename(path))
  );
}

// SAFETY: a workspace nested in a protected checkout (a worktree under the checkout's data folder) stays usable; a protected folder nested in a workspace stays protected.
function checkoutPath(context: GuardContext, path: string): boolean {
  return context.protectedDirectories.some((directory) => {
    const root = resolve(directory);

    return (
      inside(root, path) &&
      !context.workspaces.some(
        (workspace) => workspace !== root && inside(root, workspace) && inside(workspace, path),
      )
    );
  });
}

function fileEditGuard(context: GuardContext, path: string): string | null {
  const target = resolve(context.cwd, path);

  if (checkoutPath(context, target)) return "Edits the Repository's original checkout.";
  if (sensitivePath(target, context.workspaces, context.home))
    return `Edits a sensitive file: ${basename(target)}.`;

  return null;
}

type Part =
  | { kind: "text"; value: string }
  | { kind: "var"; name: string; guarded: boolean }
  | { kind: "subst"; script: Script };

interface Word {
  parts: Part[];
}

interface Command {
  words: Word[];
  outputs: Word[];
  pipeline: number;
  depth: number;
}

interface Script {
  commands: Command[];
}

class Unparsable extends Error {}

class ShellParser {
  private index = 0;
  private pipeline = 0;

  constructor(private readonly source: string) {}

  static parse(source: string): Script | null {
    try {
      const parser = new ShellParser(source);
      const script = parser.script(null);

      return parser.index >= source.length ? script : null;
    } catch (cause) {
      if (cause instanceof Unparsable) return null;
      throw cause;
    }
  }

  private script(terminator: ")" | null): Script {
    const commands: Command[] = [];
    const heredocs: string[] = [];
    let depth = 0;
    let command: Command = this.command(0);
    let word: Word | null = null;
    let redirect: "in" | "out" | null = null;

    const endWord = () => {
      if (word === null) return;
      if (redirect === "out") command.outputs.push(word);
      else if (redirect === null) command.words.push(word);

      redirect = null;
      word = null;
    };

    const endCommand = (sameStage: boolean) => {
      endWord();

      if (command.words.length || command.outputs.length) commands.push(command);
      if (!sameStage) this.pipeline++;
      command = this.command(depth);
    };

    const text = (value: string) => {
      word ??= { parts: [] };
      word.parts.push({ kind: "text", value });
    };

    const source = this.source;

    while (this.index < source.length) {
      const character = source[this.index]!;
      const next = source[this.index + 1];

      if (character === " " || character === "\t") {
        endWord();
        this.index++;
      } else if (character === "\n" || character === ";") {
        endCommand(false);
        this.index++;

        if (character === "\n") this.skipHeredocs(heredocs);
      } else if (character === "&") {
        if (next === ">") {
          endWord();
          redirect = "out";
          this.index += source[this.index + 2] === ">" ? 3 : 2;
        } else {
          endCommand(false);
          this.index += next === "&" ? 2 : 1;
        }
      } else if (character === "|") {
        endCommand(next !== "|");
        this.index += next === "|" || next === "&" ? 2 : 1;
      } else if (character === "(") {
        endCommand(false);
        depth++;
        this.index++;
      } else if (character === ")") {
        if (depth === 0) {
          if (terminator !== ")") throw new Unparsable();
          endCommand(false);
          this.index++;

          return { commands };
        }

        endCommand(false);
        depth--;
        this.index++;
      } else if ((character === "{" || character === "}") && word === null && this.separated()) {
        endCommand(false);
        this.index++;
      } else if (character === "#" && word === null) {
        while (this.index < source.length && source[this.index] !== "\n") this.index++;
      } else if (character === "'") {
        const end = source.indexOf("'", this.index + 1);

        if (end === -1) throw new Unparsable();
        text(source.slice(this.index + 1, end));
        this.index = end + 1;
      } else if (character === '"') {
        word ??= { parts: [] };
        this.doubleQuoted(word);
      } else if (character === "\\") {
        if (next === undefined) throw new Unparsable();
        if (next !== "\n") text(next);
        this.index += 2;
      } else if (character === "$") {
        word ??= { parts: [] };
        this.dollar(word);
      } else if (character === "`") {
        word ??= { parts: [] };
        word.parts.push({ kind: "subst", script: this.backtick() });
      } else if ((character === "<" || character === ">") && next === "(") {
        endWord();
        this.index += 2;
        command.words.push({ parts: [{ kind: "subst", script: this.script(")") }] });
      } else if (character === "<" || character === ">") {
        const descriptor: Word | null = word;

        if (
          descriptor !== null &&
          descriptor.parts.every((part) => part.kind === "text" && /^\d*$/.test(part.value))
        )
          word = null;

        endWord();

        if (character === "<" && next === "<" && source[this.index + 2] !== "<") {
          this.index += source[this.index + 2] === "-" ? 3 : 2;
          heredocs.push(this.heredocDelimiter());

          continue;
        }

        redirect = character === ">" ? "out" : "in";
        this.index++;

        while (this.index < source.length && /[<>&|]/.test(source[this.index]!)) this.index++;
      } else {
        text(character);
        this.index++;
      }
    }

    if (terminator !== null || heredocs.length) throw new Unparsable();
    endCommand(false);

    return { commands };
  }

  private command(depth: number): Command {
    return { words: [], outputs: [], pipeline: this.pipeline, depth };
  }

  private separated(): boolean {
    const after = this.source[this.index + 1];

    return after === undefined || /[\s;]/.test(after);
  }

  private heredocDelimiter(): string {
    while (this.source[this.index] === " " || this.source[this.index] === "\t") this.index++;
    let delimiter = "";

    while (this.index < this.source.length && !/[\s;&|<>()]/.test(this.source[this.index]!)) {
      const character = this.source[this.index]!;

      if (character === "'" || character === '"') {
        const end = this.source.indexOf(character, this.index + 1);

        if (end === -1) throw new Unparsable();
        delimiter += this.source.slice(this.index + 1, end);
        this.index = end + 1;
      } else {
        if (character !== "\\") delimiter += character;
        this.index++;
      }
    }

    if (!delimiter) throw new Unparsable();

    return delimiter;
  }

  // SAFETY: heredoc bodies are data; skipping them keeps commit messages and file contents from reading as commands.
  private skipHeredocs(heredocs: string[]) {
    while (heredocs.length) {
      const delimiter = heredocs.shift()!;

      for (;;) {
        if (this.index >= this.source.length) throw new Unparsable();
        const end = this.source.indexOf("\n", this.index);
        const line = this.source.slice(this.index, end === -1 ? undefined : end);
        this.index = end === -1 ? this.source.length : end + 1;

        if (line.replace(/^\t+/, "") === delimiter) break;
      }
    }
  }

  private doubleQuoted(word: Word) {
    const source = this.source;
    this.index++;

    while (this.index < source.length) {
      const character = source[this.index]!;

      if (character === '"') {
        this.index++;
        word.parts.push({ kind: "text", value: "" });

        return;
      }

      if (character === "\\") {
        const next = source[this.index + 1];

        if (next === undefined) throw new Unparsable();
        word.parts.push({ kind: "text", value: /[$`"\\]/.test(next) ? next : `\\${next}` });
        this.index += 2;
      } else if (character === "$") this.dollar(word);
      else if (character === "`") word.parts.push({ kind: "subst", script: this.backtick() });
      else {
        word.parts.push({ kind: "text", value: character });
        this.index++;
      }
    }

    throw new Unparsable();
  }

  private dollar(word: Word) {
    const source = this.source;
    const next = source[this.index + 1];

    if (next === "(") {
      this.index += 2;
      word.parts.push({ kind: "subst", script: this.script(")") });
    } else if (next === "{") {
      const end = source.indexOf("}", this.index + 2);

      if (end === -1) throw new Unparsable();
      const body = source.slice(this.index + 2, end);
      const name = /^[#!]?(\w+|[@*#?$!-])/.exec(body)?.[1] ?? "";

      word.parts.push({ kind: "var", name, guarded: /^\w+:?[?]/.test(body) });
      this.index = end + 1;
    } else if (next !== undefined && /[A-Za-z_]/.test(next)) {
      const name = /^\w+/.exec(source.slice(this.index + 1))![0];

      word.parts.push({ kind: "var", name, guarded: false });
      this.index += name.length + 1;
    } else if (next !== undefined && /[@*#?$!0-9-]/.test(next)) {
      word.parts.push({ kind: "var", name: next, guarded: false });
      this.index += 2;
    } else {
      word.parts.push({ kind: "text", value: "$" });
      this.index++;
    }
  }

  private backtick(): Script {
    let end = this.index + 1;

    while (end < this.source.length && this.source[end] !== "`")
      end += this.source[end] === "\\" ? 2 : 1;

    if (end >= this.source.length) throw new Unparsable();
    const inner = ShellParser.parse(this.source.slice(this.index + 1, end).replace(/\\`/g, "`"));

    if (!inner) throw new Unparsable();
    this.index = end + 1;

    return inner;
  }
}

const shells: ReadonlySet<string> = new Set(["ash", "bash", "dash", "fish", "ksh", "sh", "zsh"]);

const interpreters: ReadonlySet<string> = new Set([
  ...shells,
  ".",
  "node",
  "perl",
  "php",
  "python",
  "python3",
  "ruby",
  "source",
]);

const downloaders: ReadonlySet<string> = new Set(["curl", "wget"]);

// SAFETY: these options name the program inline, as a module or as a file, which leaves piped input as plain data. Each pattern only accepts value-less flags before the letter, so an option's value never reads as one.
const inlineProgram: Readonly<Record<string, RegExp>> = {
  node: /^(-e|-p|-pe|--eval|--print)(=|$)/,
  perl: /^-[0-9acflnpsStTuUwWX]*[eE]/,
  php: /^-[BEFRfr]$/,
  python: /^-[bBdEiIOPqRsSuvx]*[cm]/,
  python3: /^-[bBdEiIOPqRsSuvx]*[cm]/,
  ruby: /^-[0-9adlnpsSvwWy]*e/,
};

const stdinOperands: ReadonlySet<string> = new Set([
  "-",
  "--",
  "/dev/fd/0",
  "/dev/stdin",
  "/proc/self/fd/0",
]);

const elevators: ReadonlySet<string> = new Set(["doas", "su", "sudo"]);

const keywords: ReadonlySet<string> = new Set([
  "!",
  "do",
  "elif",
  "else",
  "if",
  "then",
  "until",
  "while",
]);

const compound: ReadonlySet<string> = new Set(["case", "for", "function", "select"]);
const removal = /(^|[\s;&|(`$])(rm|rmdir)(\s|$)/;

// SAFETY: unknown variables evaluate to "" so `"$DIR"/*` reads as `/*`; a guarded `${DIR:?}` and opaque substitutions read as a placeholder that can never name a critical path.
const opaque = "\u0001";

interface Shell {
  context: GuardContext;
  home: string;
  cwd: string | null;
  variables: Map<string, string>;
}

function evaluate(shell: Shell, word: Word): string {
  return word.parts
    .map((part) => {
      if (part.kind === "text") return part.value;
      if (part.kind === "subst") return "";
      if (part.guarded) return opaque;
      if (part.name === "HOME") return shell.home;
      if (part.name === "PWD") return shell.cwd ?? opaque;

      return shell.variables.get(part.name) ?? "";
    })
    .join("");
}

const isStatic = (word: Word) => word.parts.every((part) => part.kind === "text");
const hasSubstitution = (word: Word) => word.parts.some((part) => part.kind === "subst");

function expandHome(shell: Shell, path: string): string {
  return path === "~" || path.startsWith("~/") ? shell.home + path.slice(1) : path;
}

function located(shell: Shell, path: string): string | null {
  const expanded = expandHome(shell, path);

  if (isAbsolute(expanded)) return resolve(expanded);

  return shell.cwd === null ? null : resolve(shell.cwd, expanded);
}

function critical(shell: Shell, path: string): boolean {
  const { context, home } = shell;

  return (
    path === "/" ||
    dirname(path) === "/" ||
    inside(path, home) ||
    inside(path, context.cwd) ||
    (shell.cwd !== null && inside(path, shell.cwd)) ||
    context.workspaces.some((workspace) => inside(path, workspace)) ||
    checkoutPath(context, path)
  );
}

function removalGuard(shell: Shell, args: readonly Word[], recursive: boolean): string | null {
  let options = true;

  for (const word of args) {
    const value = evaluate(shell, word);

    if (options && value === "--") {
      options = false;

      continue;
    }

    if (options && isStatic(word) && value.startsWith("-")) continue;

    if (value === "") {
      if (recursive && hasSubstitution(word))
        return "Removes a path Chef can't see before the command runs.";

      continue;
    }

    const base = value === "*" || value === "*/" ? "." : value.replace(/\/\*\/?$/, "") || "/";
    const path = located(shell, base);

    if (path === null) {
      if (recursive) return "Removes a path relative to a directory Chef can't follow.";
      continue;
    }

    if (critical(shell, path))
      return `Removes a critical path: ${path === shell.home ? "~" : path}.`;
  }

  return null;
}

function gitGuard(shell: Shell, args: readonly Word[]): string | null {
  const values = args.map((word) => evaluate(shell, word));
  let index = 0;

  while (index < values.length && values[index]!.startsWith("-"))
    index += values[index] === "-C" || values[index] === "-c" ? 2 : 1;

  const subcommand = values[index];
  const rest = values.slice(index + 1);

  switch (subcommand) {
    case "push":
      return rest.some(
        (value) =>
          value === "--force" ||
          value.startsWith("--force-with-lease") ||
          value === "--force-if-includes" ||
          /^-[a-zA-Z]*f/.test(value) ||
          (value.startsWith("+") && value.length > 1),
      )
        ? "Force-pushes, which can overwrite the remote branch."
        : null;
    case "reset":
      return rest.includes("--hard") ? "Discards uncommitted changes (git reset --hard)." : null;
    case "clean":
      return rest.some((value) => value === "--force" || /^-[a-zA-Z]*f/.test(value))
        ? "Deletes untracked files (git clean)."
        : null;
    case "checkout":
      return rest.some((value) => value === "." || value === ":/")
        ? "Discards uncommitted changes (git checkout .)."
        : null;
    case "restore":
      return rest.some((value) => value === "." || value === ":/") &&
        (!rest.some((value) => value === "--staged" || value === "-S") ||
          rest.some((value) => value === "--worktree" || value === "-W"))
        ? "Discards uncommitted changes (git restore .)."
        : null;
    case "stash": {
      const action = rest.find((value) => !value.startsWith("-"));

      return action === "drop" || action === "clear" ? "Deletes stashed changes." : null;
    }
    default:
      return null;
  }
}

const optionArguments: Readonly<Record<string, ReadonlySet<string>>> = {
  sudo: new Set(["-C", "-D", "-g", "-h", "-p", "-r", "-t", "-T", "-u", "-U"]),
  doas: new Set(["-C", "-u"]),
  su: new Set(["-c", "-g", "-G", "-s"]),
  env: new Set(["-C", "-S", "-u"]),
  nice: new Set(["-n"]),
  timeout: new Set(["-k", "-s"]),
  xargs: new Set(["-a", "-d", "-E", "-I", "-L", "-n", "-P", "-s"]),
};

const wrappers: ReadonlySet<string> = new Set([
  ...elevators,
  "builtin",
  "command",
  "env",
  "exec",
  "nice",
  "nohup",
  "time",
  "timeout",
  "xargs",
]);

// SAFETY: an interpreter runs its piped input unless inline code or a script file names the program. A word right after an option may be that option's value, so it never counts as the script; when in doubt the input counts as the program.
function runsPipedInput(shell: Shell, program: string, args: readonly Word[]): boolean {
  const shellProgram = shells.has(program);
  const inline = shellProgram ? /^-[a-zA-Z]*c/ : inlineProgram[program];
  let optionValue = false;

  for (const word of args) {
    const value = evaluate(shell, word);

    if (stdinOperands.has(value)) return true;

    if (/^[-+]/.test(value)) {
      if (inline?.test(value)) return false;
      if (shellProgram && /^-[a-zA-Z]*s/.test(value)) return true;

      optionValue = true;
    } else if (value !== "") {
      if (!optionValue) return false;

      optionValue = false;
    }
  }

  return true;
}

function scriptsIn(words: readonly Word[]): Script[] {
  return words.flatMap((word) =>
    word.parts.flatMap((part) => (part.kind === "subst" ? [part.script] : [])),
  );
}

function names(script: Script): string[] {
  return script.commands.flatMap((command) => {
    const first = command.words.find((word) => !evaluate(blank, word).includes("="));

    return [
      ...(first ? [basename(evaluate(blank, first))] : []),
      ...scriptsIn(command.words).flatMap(names),
    ];
  });
}

const blank: Shell = {
  context: { cwd: "/", workspaces: [], protectedDirectories: [] },
  home: "/",
  cwd: "/",
  variables: new Map(),
};

function analyzeScript(shell: Shell, script: Script): string | null {
  for (const command of script.commands) {
    const reason = analyzeCommand(shell, script, command);

    if (reason) return reason;
  }

  return null;
}

function analyzeCommand(shell: Shell, script: Script, command: Command): string | null {
  // SAFETY: a substitution runs in its own subshell, so its `cd` or assignments never move the outer command.
  for (const nested of scriptsIn([...command.words, ...command.outputs])) {
    const reason = analyzeScript({ ...shell, variables: new Map(shell.variables) }, nested);

    if (reason) return reason;
  }

  const { criticalOnly = false } = shell.context;

  // SAFETY: a command may read or name the original checkout freely, like any path on disk; only a redirect that writes into it asks. Edit and Write tools into the checkout still ask through fileEditGuard.
  for (const output of criticalOnly ? [] : command.outputs) {
    const path = located(shell, evaluate(shell, output));

    if (path !== null && checkoutPath(shell.context, path))
      return "Writes to the Repository's original checkout.";
  }

  for (const output of criticalOnly ? [] : command.outputs) {
    const path = located(shell, evaluate(shell, output));

    if (path !== null && sensitivePath(path, shell.context.workspaces, shell.home))
      return `Writes to a sensitive file: ${basename(path)}.`;
  }

  let words = command.words;

  while (words.length && isStatic(words[0]!) && keywords.has(evaluate(shell, words[0]!)))
    words = words.slice(1);

  if (words.length && isStatic(words[0]!) && compound.has(evaluate(shell, words[0]!))) {
    // SAFETY: a loop variable holds one of the listed words, never an empty string, so it reads as opaque.
    if (words[1] && /^(for|select)$/.test(evaluate(shell, words[0]!)))
      shell.variables.set(evaluate(shell, words[1]), opaque);

    return null;
  }

  if (words.length && isStatic(words[0]!) && evaluate(shell, words[0]!) === "read")
    for (const word of words.slice(1))
      if (/^\w+$/.test(evaluate(shell, word))) shell.variables.set(evaluate(shell, word), opaque);

  while (words.length && /^\w+=/.test(evaluate(shell, words[0]!))) {
    const word = words[0]!;
    const [name] = evaluate(shell, word).split("=", 1);
    const substitutions = scriptsIn([word]);
    const printsDirectory = substitutions.some((nested) =>
      nested.commands.some((inner) => {
        const values = inner.words.map((item) => evaluate(shell, item));

        return values[0] === "pwd" || (values[0] === "git" && values.includes("--show-toplevel"));
      }),
    );

    shell.variables.set(
      name!,
      printsDirectory
        ? (shell.cwd ?? opaque)
        : substitutions.length
          ? opaque
          : evaluate(shell, word).slice(name!.length + 1),
    );

    words = words.slice(1);
  }

  let elevated = false;
  let spreadsInput = false;

  for (;;) {
    const first = words[0];

    if (!first || !isStatic(first)) break;
    const program = basename(evaluate(shell, first));

    if (!wrappers.has(program)) break;
    if (elevators.has(program)) elevated = true;
    if (program === "xargs") spreadsInput = true;
    const takesArgument = optionArguments[program] ?? new Set<string>();
    let index = 1;

    while (index < words.length) {
      const value = evaluate(shell, words[index]!);

      if (value === "--") {
        index++;

        break;
      }

      if (program === "env" && /^\w+=/.test(value)) index++;
      else if (value.startsWith("-")) index += takesArgument.has(value) ? 2 : 1;
      else if (program === "timeout" || (program === "nice" && /^\d+$/.test(value))) {
        index++;

        if (program === "timeout") break;
      } else break;
    }

    words = words.slice(index);
  }

  if (elevated) return "Runs with administrator privileges.";

  const first = words[0];

  if (!first || !isStatic(first)) return null;
  const program = basename(evaluate(shell, first));
  const args = words.slice(1);

  if (program === "rm") {
    const recursive = args.some((word) => {
      const value = evaluate(shell, word);

      return value === "--recursive" || /^-[a-zA-Z]*[rR]/.test(value);
    });

    return removalGuard(shell, args, recursive);
  }

  if (program === "rmdir") return removalGuard(shell, args, false);
  if (program === "git") return criticalOnly ? null : gitGuard(shell, args);

  if (program === "cd") {
    const target = args[0];
    const path = target && shell.cwd !== null ? located(shell, evaluate(shell, target)) : null;

    shell.cwd =
      command.depth === 0 &&
      (target === undefined || (isStatic(target) && evaluate(shell, target) !== "-"))
        ? target === undefined
          ? shell.home
          : path
        : null;

    return null;
  }

  if (interpreters.has(program)) {
    // SAFETY: `xargs` turns piped input into arguments, any of which can be the program.
    const stage =
      spreadsInput || runsPipedInput(shell, program, args)
        ? script.commands.filter((item) => item.pipeline === command.pipeline && item !== command)
        : [];

    const feeds = [
      ...stage.flatMap((item) => names({ commands: [item] })),
      ...scriptsIn(args).flatMap(names),
    ];

    if (feeds.some((name) => downloaders.has(name)))
      return "Runs a script downloaded from the network.";
  }

  if (shells.has(program) || program === "eval") {
    const flag = args.findIndex((word) => /^-[a-zA-Z]*c[a-zA-Z]*$/.test(evaluate(shell, word)));
    const source =
      program === "eval"
        ? args.map((word) => evaluate(shell, word)).join(" ")
        : flag === -1
          ? undefined
          : args[flag + 1] && evaluate(shell, args[flag + 1]!);

    if (source !== undefined) return commandGuardIn(shell, source);
  }

  return null;
}

function commandGuardIn(shell: Shell, source: string): string | null {
  const script = ShellParser.parse(source);

  if (script === null)
    return removal.test(source) ? "Chef couldn't check this command for dangerous removals." : null;

  return analyzeScript(shell, script);
}

export function commandGuard(context: GuardContext, command: string): string | null {
  const home = context.home ?? homedir();

  return commandGuardIn({ context, home, cwd: context.cwd, variables: new Map() }, command);
}

export function actionGuard(
  context: GuardContext,
  action: AgentApprovalAction | undefined,
): string | null {
  if (!action) return null;
  if (action.kind === "command") return commandGuard(context, action.command);

  return context.criticalOnly ? null : fileEditGuard(context, action.path);
}
