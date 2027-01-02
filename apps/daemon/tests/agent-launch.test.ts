/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import { Schema } from "effect";

import {
  cliAgent,
  type LaunchOptions,
  profiledEnvironment,
  profileDirectory,
} from "../src/engines/adapter/agents";

const shell = {
  PATH: "/bin",
  HOME: "/home/cook",
  ANTHROPIC_API_KEY: "shell-anthropic",
  CLAUDE_CODE_OAUTH_TOKEN: "shell-token",
  OPENAI_API_KEY: "shell-openai",
  CODEX_API_KEY: "shell-codex",
  CLAUDECODE: "1",
  CODEX_THREAD_ID: "outer",
};

const agentNamed = (id: string) => {
  const agent = cliAgent(id);

  if (!agent) throw new Error(`There is no agent named ${id}.`);

  return agent;
};

const launch = (id: string, options: Partial<LaunchOptions> = {}) =>
  agentNamed(id).launch({
    binary: `/opt/${id}`,
    environment: shell,
    profile: { directory: null, variables: {} },
    hook: "chef-hook",
    hooksDirectory: "/chef/hooks",
    gateway: "http://127.0.0.1:1/secret",
    readOnly: false,
    runsCommands: true,
    compactAt: null,
    trusted: true,
    directory: "/chef/launches/agent",
    session: "/chef/launches/agent/sessions/one",
    gateId: "gate",
    servers: [],
    ...options,
  });

const decodeJson = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Json));

const decodePermissions = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.String)),
);

test("An account's own profile replaces the credentials of the shell", () => {
  const profile = { directory: "/chef/profiles/one", variables: { ANTHROPIC_API_KEY: "own-key" } };

  const claude = launch("claude", { profile }).environment;

  expect(claude["CLAUDE_CONFIG_DIR"]).toBe("/chef/profiles/one");
  expect(claude["ANTHROPIC_API_KEY"]).toBe("own-key");
  expect(claude["CLAUDE_CODE_OAUTH_TOKEN"]).toBeUndefined();
  expect(claude["OPENAI_API_KEY"]).toBe("shell-openai");

  const codex = launch("codex", {
    profile: { directory: "/chef/profiles/two", variables: {} },
  }).environment;

  expect(codex["CODEX_HOME"]).toBe("/chef/profiles/two");
  expect(codex["OPENAI_API_KEY"]).toBeUndefined();
  expect(codex["CODEX_API_KEY"]).toBeUndefined();
  expect(codex["ANTHROPIC_API_KEY"]).toBe("shell-anthropic");
});

test("The CLI's own sign-in keeps the user's shell, without a surrounding agent session", () => {
  for (const id of ["claude", "codex", "opencode", "antigravity"]) {
    const { environment } = launch(id);

    expect(environment["ANTHROPIC_API_KEY"]).toBe("shell-anthropic");
    expect(environment["OPENAI_API_KEY"]).toBe("shell-openai");
    expect(environment["CLAUDE_CONFIG_DIR"]).toBeUndefined();
    expect(environment["CLAUDECODE"]).toBeUndefined();
    expect(environment["CODEX_THREAD_ID"]).toBeUndefined();
    expect(environment["CHEF_GATEWAY"]).toBe("http://127.0.0.1:1/secret");
  }

  expect(
    profiledEnvironment(agentNamed("opencode"), shell, {
      directory: null,
      variables: { OPENAI_API_KEY: "own-key" },
    })["OPENAI_API_KEY"],
  ).toBe("own-key");
});

test("Claude Code and Codex compact where Chef asks", () => {
  const codexConfig = (compactAt: number | null) =>
    decodeJson(launch("codex", { compactAt }).environment["CODEX_CONFIG"]);

  expect(launch("claude").environment["CLAUDE_CODE_AUTO_COMPACT_WINDOW"]).toBeUndefined();
  expect(
    launch("claude", { compactAt: 120_000 }).environment["CLAUDE_CODE_AUTO_COMPACT_WINDOW"],
  ).toBe("120000");

  expect(codexConfig(null)).not.toHaveProperty("model_auto_compact_token_limit");
  expect(codexConfig(120_000)).toMatchObject({ model_auto_compact_token_limit: 120_000 });
});

test("Claude Code and Codex block a tool when Chef's hook fails", () => {
  const { command, environment } = launch("codex", { readOnly: true });

  expect(command).toBe(process.execPath);
  expect(environment["INITIAL_AGENT_MODE"]).toBe("read-only");
  expect(launch("codex").environment["INITIAL_AGENT_MODE"]).toBe("agent-full-access");
  expect(decodeJson(environment["CODEX_CONFIG"])).toMatchObject({
    hooks: {
      PreToolUse: [{ matcher: "*", hooks: [{ command: "chef-hook", onFailure: "block" }] }],
    },
  });

  expect(
    agentNamed("claude").sessionMeta({ hook: "chef-hook", tools: undefined, untrusted: false }),
  ).toMatchObject({
    claudeCode: {
      options: {
        settings: {
          disableAllHooks: false,
          hooks: {
            PreToolUse: [
              {
                matcher: "*",
                hooks: [
                  { command: process.platform === "win32" ? "chef-hook" : "chef-hook || exit 2" },
                ],
              },
            ],
          },
        },
      },
    },
  });
});

test("Claude Code ignores a project's settings when the project isn't trusted", () => {
  const meta = (tools: readonly string[] | undefined, untrusted: boolean) =>
    agentNamed("claude").sessionMeta({ hook: "chef-hook", tools, untrusted });

  expect(meta(undefined, false)).not.toHaveProperty("claudeCode.options.settingSources");
  expect(meta(undefined, true)).toHaveProperty("claudeCode.options.settingSources", ["user"]);
  expect(meta(["Read"], false)).toMatchObject({
    claudeCode: { options: { settingSources: ["user"], tools: ["Read"] } },
  });
});

test("OpenCode is refused what a run can't do and asks for the rest", () => {
  const permissions = (options: Partial<LaunchOptions>) =>
    decodePermissions(launch("opencode", options).environment["OPENCODE_PERMISSION"]);

  const full = permissions({});

  expect(Object.entries(full).filter(([, rule]) => rule !== "ask")).toEqual([
    ["task", "deny"],
    ["question", "deny"],
    ["chef_*", "allow"],
  ]);

  expect(permissions({ readOnly: true, runsCommands: false })).toMatchObject({
    "*": "deny",
    bash: "deny",
    edit: "deny",
    external_directory: "deny",
    read: "ask",
    grep: "ask",
    "chef_*": "allow",
  });

  expect(permissions({ readOnly: true })).toMatchObject({ bash: "ask", edit: "deny" });
  expect(permissions({ runsCommands: false })).toMatchObject({ bash: "deny", edit: "ask" });

  const permission = permissions({ readOnly: true });

  expect(
    decodeJson(launch("opencode", { readOnly: true }).environment["OPENCODE_CONFIG_CONTENT"]),
  ).toMatchObject({ permission, agent: { build: { permission }, explore: { permission } } });
});

test("A profile lives in its own folder, the chosen one, then the CLI's home", () => {
  const claude = agentNamed("claude");
  const native = { directory: null, variables: {} };

  expect(profileDirectory(claude, { ...native, directory: "/own" }, shell)).toBe("/own");
  expect(profileDirectory(claude, native, { ...shell, CLAUDE_CONFIG_DIR: "/chosen" })).toBe(
    "/chosen",
  );

  expect(profileDirectory(claude, native, shell)).toBe("/home/cook/.claude");
});

test("Codex needs Chef's tools only when Chef serves them, so its models can be listed without", () => {
  const serversOf = (gateway: string | null) =>
    Schema.decodeUnknownSync(
      Schema.fromJsonString(Schema.Struct({ mcp_servers: Schema.optional(Schema.Json) })),
    )(launch("codex", { gateway }).environment["CODEX_CONFIG"]).mcp_servers;

  expect(serversOf("http://127.0.0.1:1/secret")).toBeDefined();
  expect(serversOf(null)).toBeUndefined();
});

test("OpenCode asks Chef before every tool, in both of its major versions", () => {
  const content = (options: Partial<LaunchOptions> = {}) =>
    decodeJson(launch("opencode", options).environment["OPENCODE_CONFIG_CONTENT"]);

  expect(content()).toMatchObject({
    permission: { "*": "ask", bash: "ask", shell: "ask", execute: "ask", subagent: "ask" },
    policies: [
      { action: "experimental.tool.auto", effect: "deny", resource: "*" },
      { action: "experimental.tool.auto", effect: "allow", resource: "chef_*" },
    ],
    mcp: { chef: { url: "http://127.0.0.1:1/secret/mcp", codemode: false } },
  });

  expect(content()).toHaveProperty("permission.task", "deny");
  expect(content({ readOnly: true, runsCommands: false })).toMatchObject({
    permission: { shell: "deny", execute: "deny", write: "deny", subagent: "deny", read: "ask" },
  });

  expect(content({ gateway: null })).not.toHaveProperty("mcp");
});

test("A best-effort agent never gets the guarantee of an enforced one", () => {
  for (const id of ["cursor", "droid", "devin", "amp", "qoder"])
    expect(agentNamed(id).approvals).toBe("best-effort");

  for (const id of ["claude", "codex", "opencode", "copilot", "grok", "pi", "fx"])
    expect(agentNamed(id).approvals).toBe("enforced");
});

test("The shell can't switch off an agent's questions", () => {
  const environment = { ...shell, COPILOT_ALLOW_ALL: "true", QWEN_CODE_SAFE_MODE: "1" };

  expect(launch("copilot", { environment }).environment["COPILOT_ALLOW_ALL"]).toBeUndefined();
  expect(launch("qwen", { environment }).environment["QWEN_CODE_SAFE_MODE"]).toBeUndefined();
  expect(launch("goose").environment["GOOSE_MODE"]).toBe("approve");
});
