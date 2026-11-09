import { realpath } from "node:fs/promises";
import { dirname, relative, resolve, sep } from "node:path";

import type { ApprovalRule } from "@chef/domain";

import type { AgentApprovalAction } from "./agents";
import { inside, sensitiveNames, sensitiveSegments } from "./approval-guards";

export { inside };

export interface ApprovalWorkspace {
  repositoryId: string;
  repositoryName: string;
  workspacePath: string;
}

export interface ApprovalScope {
  cwd: string;
  workspaces: readonly ApprovalWorkspace[];
}

export interface RememberableApproval {
  repositoryId: string;
  rule: ApprovalRule;
  label: string;
  allowedBy(rule: ApprovalRule): boolean;
}

// SAFETY: these run arbitrary nested programs, so only their exact command is remembered.
const executors: ReadonlySet<string> = new Set([
  "bash",
  "builtin",
  "command",
  "dash",
  "deno",
  "doas",
  "env",
  "eval",
  "exec",
  "fish",
  "ksh",
  "node",
  "nice",
  "nohup",
  "osascript",
  "perl",
  "php",
  "pwsh",
  "python",
  "python3",
  "ruby",
  "sh",
  "source",
  "ssh",
  "su",
  "sudo",
  "time",
  "timeout",
  "watch",
  "xargs",
  "zsh",
]);

// SAFETY: read-only commands whose flags cannot run other programs; their first word alone is a safe prefix.
const readers: ReadonlySet<string> = new Set([
  "cat",
  "diff",
  "du",
  "echo",
  "file",
  "head",
  "ls",
  "pwd",
  "stat",
  "tail",
  "tree",
  "wc",
  "which",
]);

const plainCharacter = /[A-Za-z0-9_@%+=:,./*?-]/;
const subcommand = /^[a-z][a-z0-9:-]*$/;
const labelCommandLimit = 60;

// SAFETY: anything beyond one plain command (operators, redirects, expansions, substitutions, escapes, comments, line breaks) yields null and always asks.
function shellWords(command: string): string[] | null {
  const words: string[] = [];
  let word: string | null = null;
  let index = 0;

  while (index < command.length) {
    const character = command[index]!;

    if (character === " " || character === "\t") {
      if (word !== null) words.push(word);
      word = null;
      index++;
    } else if (character === "'" || character === '"') {
      const end = command.indexOf(character, index + 1);

      if (end === -1) return null;
      const quoted = command.slice(index + 1, end);

      if (character === '"' && /[$`\\!]/.test(quoted)) return null;
      word = (word ?? "") + quoted;
      index = end + 1;
    } else if (plainCharacter.test(character)) {
      word = (word ?? "") + character;
      index++;
    } else return null;
  }

  if (word !== null) words.push(word);

  return words.length ? words : null;
}

function leavesWorkspace(word: string): boolean {
  return (
    word.includes("~") ||
    /(^|[=:,])\//.test(word) ||
    /^-+[A-Za-z0-9]*\//.test(word) ||
    word.split(/[/=:,]/).includes("..")
  );
}

function commandApproval(
  workspace: ApprovalWorkspace,
  command: string,
): RememberableApproval | null {
  const trimmed = command.trim();
  const words = shellWords(trimmed);
  const [first, second] = words ?? [];

  if (!words || first === undefined || first.includes("=") || words.some(leavesWorkspace))
    return null;

  const prefix: [string, ...string[]] | null = executors.has(first)
    ? null
    : readers.has(first)
      ? [first]
      : second !== undefined && subcommand.test(second)
        ? [first, second]
        : null;

  const rule: ApprovalRule = prefix
    ? { kind: "command-prefix", words: prefix }
    : { kind: "command", command: trimmed };

  return {
    repositoryId: workspace.repositoryId,
    rule,
    label: prefix
      ? `\`${prefix.join(" ")}\` commands in ${workspace.repositoryName}`
      : trimmed.length <= labelCommandLimit
        ? `\`${trimmed}\` in ${workspace.repositoryName}`
        : `This exact command in ${workspace.repositoryName}`,
    allowedBy: (stored) =>
      stored.kind === "command-prefix"
        ? stored.words.length <= words.length &&
          stored.words.every((word, index) => word === words[index])
        : stored.kind === "command" && stored.command === trimmed,
  };
}

// SAFETY: resolve the deepest existing ancestor so a symlink cannot carry an edit outside the workspace.
async function existingRealpath(path: string): Promise<string | null> {
  for (let current = path; ; current = dirname(current)) {
    const resolved = await realpath(current).catch(() => null);

    if (resolved) return resolve(resolved, relative(current, path));
    if (dirname(current) === current) return null;
  }
}

async function fileEditApproval(
  scope: ApprovalScope,
  path: string,
): Promise<RememberableApproval | null> {
  const target = resolve(scope.cwd, path);
  const workspace = scope.workspaces.find((item) => inside(item.workspacePath, target));

  if (!workspace) return null;
  const segments = relative(workspace.workspacePath, target).split(sep);

  if (
    segments.some((segment) => sensitiveSegments.has(segment)) ||
    sensitiveNames.has(segments.at(-1)!)
  )
    return null;

  const [root, real] = await Promise.all([
    realpath(workspace.workspacePath).catch(() => null),
    existingRealpath(target),
  ]);

  if (!root || !real || !inside(root, real)) return null;

  return {
    repositoryId: workspace.repositoryId,
    rule: { kind: "file-edit" },
    label: `File edits in ${workspace.repositoryName}`,
    allowedBy: (stored) => stored.kind === "file-edit",
  };
}

export async function rememberableApproval(
  scope: ApprovalScope,
  action: AgentApprovalAction,
): Promise<RememberableApproval | null> {
  if (action.kind === "file-edit") return fileEditApproval(scope, action.path);
  const workspace = scope.workspaces.find((item) => item.workspacePath === scope.cwd);

  return workspace ? commandApproval(workspace, action.command) : null;
}
