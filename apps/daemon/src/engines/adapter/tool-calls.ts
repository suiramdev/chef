import { homedir } from "node:os";
import { join, resolve } from "node:path";

import type { ToolOperation } from "@chef/domain";
import { Option, Predicate, Schema } from "effect";

import type { AgentApprovalAction } from "../../agents/request";
import { inside } from "../../threads/approvals/path-guards";
import type { ToolKind } from "../engine";

export const chefServer = "chef";

const chefPrefixes = [
  `mcp__${chefServer}__`,
  `mcp_${chefServer}_`,
  `mcp_${chefServer}.`,
  `@${chefServer}/`,
  `${chefServer}___`,
  `${chefServer}__`,
  `${chefServer}_`,
  `${chefServer}-`,
];

const chefSuffix = `_${chefServer}`;

const ToolInput = Schema.Struct({
  command: Schema.optional(Schema.Union([Schema.String, Schema.Array(Schema.String)])),
  commands: Schema.optional(Schema.Array(Schema.String)),
  input: Schema.optional(Schema.Json),
  path: Schema.optional(Schema.NullOr(Schema.String)),
  file_path: Schema.optional(Schema.String),
  filePath: Schema.optional(Schema.String),
  notebook_path: Schema.optional(Schema.String),
  pattern: Schema.optional(Schema.NullOr(Schema.String)),
  CommandLine: Schema.optional(Schema.String),
  AbsolutePath: Schema.optional(Schema.String),
  TargetFile: Schema.optional(Schema.String),
  DirectoryPath: Schema.optional(Schema.String),
  SearchPath: Schema.optional(Schema.String),
  SearchDirectory: Schema.optional(Schema.String),
  Path: Schema.optional(Schema.String),
  Pattern: Schema.optional(Schema.String),
  Query: Schema.optional(Schema.String),
});

const decodeInput = Schema.decodeUnknownOption(ToolInput);

const names: ReadonlyMap<string, string> = new Map([
  ["Bash", "Bash"],
  ["PowerShell", "Bash"],
  ["bash", "Bash"],
  ["shell", "Bash"],
  ["exec_command", "Bash"],
  ["run_command", "Bash"],
  ["Edit", "Edit"],
  ["MultiEdit", "Edit"],
  ["NotebookEdit", "Edit"],
  ["edit", "Edit"],
  ["patch", "Edit"],
  ["apply_patch", "Edit"],
  ["Write", "Write"],
  ["write", "Write"],
  ["Read", "Read"],
  ["read", "Read"],
  ["view_image", "Read"],
  ["Grep", "Grep"],
  ["grep", "Grep"],
  ["Glob", "Glob"],
  ["glob", "Glob"],
  ["list", "Glob"],
  ["view_file", "Read"],
  ["read_file", "Read"],
  ["write_to_file", "Write"],
  ["write_file", "Write"],
  ["edit_file", "Edit"],
  ["replace_file_content", "Edit"],
  ["multi_replace_file_content", "Edit"],
  ["sed_file", "Edit"],
  ["grep_search", "Grep"],
  ["find_by_name", "Glob"],
  ["list_dir", "Glob"],
  ["run_terminal_command", "Bash"],
  ["run_shell_command", "Bash"],
  ["run_commands", "Bash"],
  ["launch-process", "Bash"],
  ["Shell", "Bash"],
  ["Execute", "Bash"],
  ["powershell", "Bash"],
  ["create", "Write"],
  ["Create", "Write"],
  ["save-file", "Write"],
  ["search_replace", "Edit"],
  ["replace", "Edit"],
  ["str-replace-editor", "Edit"],
  ["editor", "Edit"],
  ["ApplyPatch", "Edit"],
  ["view", "Read"],
  ["read_files", "Read"],
  ["search_codebase", "Grep"],
  ["grep_files", "Grep"],
  ["find", "Glob"],
  ["ls", "Glob"],
  ["tree", "Glob"],
  ["LS", "Glob"],
  ["glob_files", "Glob"],
  ["list_directory", "Glob"],
]);

const internalTools: ReadonlySet<string> = new Set([
  "Agent",
  "Task",
  "TaskCreate",
  "TaskGet",
  "TaskList",
  "TaskOutput",
  "TaskUpdate",
  "TodoWrite",
  "ToolSearch",
  "Skill",
  "list_agent_models",
  "tool_search",
  "update_plan",
  "spawn_agent",
  "wait_agent",
  "close_agent",
  "todowrite",
  "todoread",
  "task",
  "subagent",
  "skill",
  "agent",
  "invoke_agent",
  "delegate",
  "report_intent",
  "todo",
  "todo_write",
  "update_topic",
  "activate_skill",
  "load_skill",
]);

const turnTools: ReadonlySet<string> = new Set(["submit", "answer", "enable_mcp"]);

export const controlsTurn = (toolName: string): boolean => turnTools.has(toolName);

const kinds: Readonly<Record<string, ToolKind>> = {
  Bash: "execute",
  Edit: "edit",
  Write: "edit",
  Read: "read",
  Grep: "search",
  Glob: "search",
};

export function chefToolOf(toolName: string): string | undefined {
  const prefix = chefPrefixes.find((start) => toolName.startsWith(start));

  if (prefix !== undefined) return toolName.slice(prefix.length);

  return toolName.endsWith(chefSuffix) ? toolName.slice(0, -chefSuffix.length) : undefined;
}

export const toolNameOf = (toolName: string): string =>
  chefToolOf(toolName) ?? names.get(toolName.replace(/^file_system\./, "")) ?? toolName;

export const toolKindOf = (toolName: string): ToolKind =>
  Object.hasOwn(kinds, toolName) ? kinds[toolName]! : "other";

const patchedFile = /^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/gm;

const patchedFiles = (patch: string): string[] =>
  [...patch.matchAll(patchedFile)].flatMap(([, path]) => (path ? [path.trim()] : []));

const expanded = (cwd: string, path: string): string =>
  resolve(
    cwd,
    path === "~" ? homedir() : path.startsWith("~/") ? join(homedir(), path.slice(2)) : path,
  );

const decodeFields = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Json));

const pathsIn = (value: Schema.Json, named = false): string[] => {
  if (Predicate.isString(value)) return named ? [value] : [];
  if (Array.isArray(value)) return value.flatMap((item) => pathsIn(item, named));

  return Object.entries(Option.getOrElse(decodeFields(value), () => ({}))).flatMap(([key, item]) =>
    pathsIn(item, /path|file|dir|folder/i.test(key) && !/pattern|glob/i.test(key)),
  );
};

export interface DescribedCall {
  readonly name: string;
  readonly command: string | undefined;
  readonly paths: readonly string[];
  readonly pattern: string | undefined;
}

export function describeCall(
  toolName: string,
  input: Schema.Json | undefined,
  cwd: string,
  touched: readonly string[] = [],
): DescribedCall {
  const name = toolNameOf(toolName);
  const fields = Option.getOrUndefined(decodeInput(input));
  const given = fields?.command ?? fields?.commands?.join("\n") ?? fields?.CommandLine;
  const command = given === undefined || Predicate.isString(given) ? given : given.join(" ");
  const named =
    fields?.file_path ??
    fields?.filePath ??
    fields?.notebook_path ??
    fields?.path ??
    fields?.AbsolutePath ??
    fields?.TargetFile ??
    fields?.DirectoryPath ??
    fields?.SearchPath ??
    fields?.SearchDirectory ??
    fields?.Path ??
    undefined;

  const patch = Predicate.isString(fields?.input) ? fields.input : command;
  const patched = name === "Edit" && patch !== undefined ? patchedFiles(patch) : [];
  const kind = toolKindOf(name);
  const looked = kind === "read" || kind === "search" ? pathsIn(input ?? null) : [];

  return {
    name,
    command: name === "Bash" ? command : undefined,
    paths: [
      ...new Set(
        [
          ...(patched.length > 0 ? patched : named === undefined ? [] : [named]),
          ...touched,
          ...looked,
        ].map((path) => expanded(cwd, path)),
      ),
    ],
    pattern: fields?.pattern ?? fields?.Pattern ?? fields?.Query,
  };
}

const clip = (text: string, limit: number): string => {
  const end = Math.min(text.length, limit);

  return text.slice(
    0,
    end < text.length && /[\uD800-\uDBFF]/.test(text.charAt(end - 1)) ? end - 1 : end,
  );
};

export const clipped = clip;

export function operationOf({ name, command, paths, pattern }: DescribedCall): ToolOperation {
  const operation: { command?: string; path?: string; pattern?: string } = {};

  if (command !== undefined) operation.command = clip(command, 1024);
  if (toolKindOf(name) !== "execute" && paths[0]) operation.path = clip(paths[0], 1024);
  if (toolKindOf(name) === "search" && pattern !== undefined)
    operation.pattern = clip(pattern, 512);

  return operation;
}

export type Gate =
  | { readonly type: "allow" }
  | { readonly type: "ask"; readonly actions: ReadonlyArray<AgentApprovalAction | undefined> };

const allow: Gate = { type: "allow" };

export function gateOf(
  toolName: string,
  call: DescribedCall,
  workspace: { readonly cwd: string; readonly protectedDirectories: readonly string[] },
): Gate {
  if (internalTools.has(toolName)) return allow;
  if (chefToolOf(toolName) !== undefined) return { type: "ask", actions: [undefined] };

  const kind = toolKindOf(call.name);

  if (kind === "execute")
    return {
      type: "ask",
      actions: [
        call.command === undefined ? undefined : { kind: "command", command: call.command },
      ],
    };

  if (kind === "edit")
    return {
      type: "ask",
      actions:
        call.paths.length === 0
          ? [undefined]
          : call.paths.map((path) => ({ kind: "file-edit", path })),
    };

  if (kind === "read" || kind === "search") {
    const searched =
      call.name === "Glob" && call.pattern !== undefined
        ? [
            expanded(
              call.paths[0] ?? workspace.cwd,
              call.pattern.replace(/[^/]*[*?[{].*$/s, "") || ".",
            ),
          ]
        : [];

    const targets = [...(call.paths.length === 0 ? [workspace.cwd] : call.paths), ...searched];

    const guarded = workspace.protectedDirectories.some((directory) => {
      const root = resolve(directory);

      return targets.some(
        (path) => inside(root, path) || (kind === "search" && inside(path, root)),
      );
    });

    return guarded ? { type: "ask", actions: [undefined] } : allow;
  }

  return { type: "ask", actions: [undefined] };
}
