/// <reference types="bun-types" />

import { expect, test } from "bun:test";
import { homedir } from "node:os";
import path from "node:path";

import {
  chefToolOf,
  describeCall,
  gateOf,
  operationOf,
  toolKindOf,
  toolNameOf,
} from "../src/engines/adapter/tool-calls";

type ToolInput = Readonly<Record<string, string | ReadonlyArray<string>>>;

const cwd = path.resolve("/kitchen/pantry");
const secrets = path.resolve("/kitchen/secrets");
const workspace = { cwd, protectedDirectories: [secrets] };

const described = (name: string, input: ToolInput) => {
  const { paths, ...call } = describeCall(name, input, cwd);

  return { ...call, paths: paths.map((file) => path.relative(cwd, file)) };
};

const gate = (name: string, input: ToolInput) =>
  gateOf(name, describeCall(name, input, cwd), workspace);

const unnamed = { type: "ask", actions: [undefined] } as const;

test("Every agent's shell tool reads as one command", () => {
  for (const [name, input] of [
    ["Bash", { command: "rm -rf soup" }],
    ["bash", { command: "rm -rf soup" }],
    ["exec_command", { command: ["rm", "-rf", "soup"] }],
    ["run_command", { CommandLine: "rm -rf soup" }],
  ] as const) {
    expect(described(name, input)).toEqual({
      name: "Bash",
      command: "rm -rf soup",
      paths: [],
      pattern: undefined,
    });

    expect(gate(name, input)).toEqual({
      type: "ask",
      actions: [{ kind: "command", command: "rm -rf soup" }],
    });
  }

  expect(gate("Bash", {})).toEqual(unnamed);
});

test("Every agent's edit asks for each file it changes", () => {
  for (const [name, input] of [
    ["Edit", { file_path: "soup.md" }],
    ["NotebookEdit", { notebook_path: "soup.md" }],
    ["edit", { filePath: "soup.md" }],
    ["write_to_file", { TargetFile: "soup.md" }],
    ["replace_file_content", { TargetFile: path.join(cwd, "soup.md") }],
  ] as const)
    expect(gate(name, input)).toEqual({
      type: "ask",
      actions: [{ kind: "file-edit", path: path.join(cwd, "soup.md") }],
    });

  const patch = [
    "*** Begin Patch",
    "*** Update File: soup.md",
    "*** Move to: ../secrets/soup.md",
    "@@",
    "-salt",
    "+pepper",
    "*** Add File: bread.md",
    "+flour",
    "*** Delete File: old.md",
    "*** End Patch",
  ].join("\n");

  expect(described("apply_patch", { command: patch })).toEqual({
    name: "Edit",
    command: undefined,
    paths: ["soup.md", path.join("..", "secrets", "soup.md"), "bread.md", "old.md"],
    pattern: undefined,
  });

  expect(gate("apply_patch", { command: "nothing readable" })).toEqual(unnamed);
});

test("Reads and searches are free outside protected directories", () => {
  for (const [name, input] of [
    ["Read", { file_path: "soup.md" }],
    ["read", { filePath: "soup.md" }],
    ["view_file", { AbsolutePath: path.join(cwd, "soup.md") }],
    ["Grep", { pattern: "salt" }],
    ["grep_search", { SearchPath: cwd, Query: "salt" }],
    ["list_dir", { DirectoryPath: cwd }],
    ["Read", { file_path: `${secrets}-public/menu.md` }],
  ] as const)
    expect(gate(name, input)).toEqual({ type: "allow" });

  for (const [name, input] of [
    ["Read", { file_path: path.join(secrets, "key.pem") }],
    ["Read", { file_path: "../secrets/key.pem" }],
    ["view_file", { AbsolutePath: path.join(secrets, "key.pem") }],
    ["grep_search", { SearchPath: secrets, Query: "key" }],
    ["Grep", { path: "..", pattern: "key" }],
    ["list", { path: path.dirname(secrets) }],
  ] as const)
    expect(gate(name, input)).toEqual(unnamed);
});

test("A search over the whole workspace asks when it holds a protected directory", () => {
  const input = { pattern: "key" };

  expect(
    gateOf("Grep", describeCall("Grep", input, cwd), {
      cwd,
      protectedDirectories: [path.join(cwd, "secrets")],
    }),
  ).toEqual(unnamed);
});

test("A path that starts with ~ is the user's home", () => {
  expect(describeCall("Read", { file_path: "~/notes.md" }, cwd).paths).toEqual([
    path.join(homedir(), "notes.md"),
  ]);
});

test("Chef's own tools are recognized behind each agent's prefix", () => {
  expect(chefToolOf("mcp__chef__ask_user")).toBe("ask_user");
  expect(chefToolOf("chef_ask_user")).toBe("ask_user");
  expect(toolNameOf("mcp__chef__ask_user")).toBe("ask_user");
  expect(chefToolOf("mcp__chefs__ask_user")).toBeUndefined();
  expect(chefToolOf("mcp__other__chef_ask_user")).toBeUndefined();
});

test("A tool that only looks like a known one still asks", () => {
  for (const name of [
    "mcp__chef__Read",
    "chef_Read",
    "mcp__chef__Grep",
    "mcp__chef__TodoWrite",
    "mcp__pantry__Read",
    "mcp__pantry__TodoWrite",
    "READ",
    "Reader",
    "constructor",
    "toString",
    "WebFetch",
  ])
    expect(gate(name, { file_path: "soup.md" })).toEqual(unnamed);

  expect(toolKindOf("constructor")).toBe("other");
  expect(gate("mcp__chef__Bash", { command: "ls" })).toEqual(unnamed);
  expect(gate("TodoWrite", {})).toEqual({ type: "allow" });
});

test("A tool call is shown by its command, its file or its pattern", () => {
  const shown = (name: string, input: ToolInput) => operationOf(describeCall(name, input, cwd));

  expect(shown("run_command", { CommandLine: "ls" })).toEqual({ command: "ls" });
  expect(shown("Edit", { file_path: "soup.md" })).toEqual({ path: path.join(cwd, "soup.md") });
  expect(shown("grep_search", { SearchPath: "menus", Query: "salt" })).toEqual({
    path: path.join(cwd, "menus"),
    pattern: "salt",
  });

  expect(shown("Bash", { command: `${"x".repeat(1023)}\u{1F372}` })).toEqual({
    command: "x".repeat(1023),
  });
});

test("An edit asks for every file the agent says it touches", () => {
  const call = describeCall("patch", { path: "soup.md" }, cwd, ["soup.md", "/etc/hosts"]);

  expect(gateOf("patch", call, { cwd, protectedDirectories: [] })).toEqual({
    type: "ask",
    actions: [
      { kind: "file-edit", path: path.join(cwd, "soup.md") },
      { kind: "file-edit", path: "/etc/hosts" },
    ],
  });
});

test("Chef recognises its own tools under each agent's naming", () => {
  for (const name of [
    "mcp__chef__send_message",
    "mcp_chef_send_message",
    "mcp_chef.send_message",
    "chef__send_message",
    "chef___send_message",
    "chef_send_message",
    "chef-send_message",
    "@chef/send_message",
    "send_message_chef",
  ])
    expect(chefToolOf(name)).toBe("send_message");

  expect(chefToolOf("mcp__kitchen__send_message")).toBeUndefined();
});

test("A read asks when any path it names is protected", () => {
  const call = (input: Parameters<typeof describeCall>[1]) =>
    gateOf("read_files", describeCall("read_files", input, cwd), workspace).type;

  expect(call({ files: [{ path: "menu.txt" }] })).toBe("allow");
  expect(call({ files: [{ path: "menu.txt" }, { path: path.join(secrets, "key") }] })).toBe("ask");
  expect(call({ operations: [{ mode: "Line", path: path.join(secrets, "key") }] })).toBe("ask");
});
