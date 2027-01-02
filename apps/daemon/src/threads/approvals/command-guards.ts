import { homedir } from "node:os";
import { basename, dirname, isAbsolute, resolve } from "node:path";

import type { AgentApprovalAction } from "../../agents/request";
import {
  type GuardContext,
  inside,
  checkoutPath,
  sensitivePath,
  fileEditGuard,
} from "./path-guards";
import { type Word, type Script, type Command, ShellParser } from "./shell-parser";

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
  const home = expandHome(shell, path);

  const expanded =
    process.platform === "win32"
      ? home.replace(/^\/([a-z])(?=\/|$)/i, (_, drive: string) => `${drive.toUpperCase()}:/`)
      : home;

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

const GIT_VALUE_OPTIONS = new Set([
  "-C",
  "-c",
  "--git-dir",
  "--work-tree",
  "--namespace",
  "--super-prefix",
  "--config-env",
]);

function isWorktreeRootPath(value: string): boolean {
  return value === "." || value === "./" || value === ":/";
}

function gitGuard(shell: Shell, args: readonly Word[]): string | null {
  const values = args.map((word) => evaluate(shell, word));
  let index = 0;

  while (index < values.length && values[index]!.startsWith("-"))
    index += GIT_VALUE_OPTIONS.has(values[index]!) ? 2 : 1;

  const subcommand = values[index];
  const rest = values.slice(index + 1);

  switch (subcommand) {
    case "push":
      return rest.some(
        (value) =>
          value === "--force" ||
          value.startsWith("--force-with-lease") ||
          value === "--force-if-includes" ||
          value === "--delete" ||
          value === "-d" ||
          value === "--mirror" ||
          /^-[a-zA-Z]*f/.test(value) ||
          (value.startsWith("+") && value.length > 1),
      )
        ? "Force-pushes, deletes a remote ref, or mirrors the remote (git push)."
        : null;
    case "branch":
      return rest.some((value) => /^-[a-zA-Z]*D/.test(value))
        ? "Force-deletes a branch (git branch -D)."
        : null;
    case "reset":
      return rest.includes("--hard") ? "Discards uncommitted changes (git reset --hard)." : null;
    case "clean": {
      const isDryRun = rest.some((value) => value === "--dry-run" || /^-[a-zA-Z]*n/.test(value));
      if (isDryRun) return null;
      return rest.some((value) => value === "--force" || /^-[a-zA-Z]*f/.test(value))
        ? "Deletes untracked files (git clean)."
        : null;
    }
    case "checkout":
      return rest.some(
        (value) => isWorktreeRootPath(value) || value === "--force" || /^-[a-zA-Z]*f/.test(value),
      )
        ? "Discards uncommitted changes (git checkout)."
        : null;
    case "restore":
      return rest.some(isWorktreeRootPath) &&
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

  // SAFETY: a command may read or name the original checkout freely, like any path on disk; only a redirect that writes into it asks. Edit and Write tools into the checkout still ask through fileEditGuard.
  for (const output of command.outputs) {
    const path = located(shell, evaluate(shell, output));

    if (path !== null && checkoutPath(shell.context, path))
      return "Writes to the Repository's original checkout.";
  }

  for (const output of command.outputs) {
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
  if (program === "git") return gitGuard(shell, args);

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

  return fileEditGuard(context, action.path);
}
