#!/usr/bin/env node
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync, watch } from "node:fs";
import { access, appendFile, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import readline from "node:readline";

const args = process.argv.slice(2);

const flag = (name) => {
  const index = args.indexOf(`--${name}`);

  if (index !== -1) return args[index + 1] ?? null;

  return args.find((argument) => argument.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
};

const flagSettings = flag("settings");
// SAFETY: the SDK serializes inline settings objects as JSON; a settings file path is not inspected.
const launchSettings = flagSettings?.startsWith("{") ? JSON.parse(flagSettings) : {};

const launch = {
  model: flag("model"),
  effort: flag("effort"),
  fastMode: launchSettings.fastMode === true,
};

if (args.includes("--version")) {
  const claudeGate = process.env.CHEF_FIXTURE_CLAUDE_VERSION_GATE;

  if (
    path.basename(process.argv[1]) !== "codex" &&
    claudeGate &&
    existsSync(`${claudeGate}.armed`)
  ) {
    const released = new Promise((resolve, reject) => {
      const watcher = watch(path.dirname(claudeGate), () => {
        if (!existsSync(`${claudeGate}.released`)) return;
        watcher.close();
        resolve();
      });

      watcher.on("error", reject);

      if (existsSync(`${claudeGate}.released`)) {
        watcher.close();
        resolve();
      }
    });

    await writeFile(`${claudeGate}.waiting`, String(process.pid));
    await released;
  }

  if (path.basename(process.argv[1]) === "codex" && process.env.CHEF_FIXTURE_CODEX_GATE) {
    const gate = process.env.CHEF_FIXTURE_CODEX_GATE;
    const released = new Promise((resolve, reject) => {
      const watcher = watch(path.dirname(gate), () => {
        if (!existsSync(gate)) return;
        watcher.close();
        resolve();
      });

      watcher.on("error", reject);

      if (existsSync(gate)) {
        watcher.close();
        resolve();
      }
    });

    await writeFile(`${gate}.waiting`, String(process.pid));
    await released;
  }

  console.log(
    path.basename(process.argv[1]) === "codex"
      ? "codex-cli (controlled version fixture only)"
      : "2.1.228 (Claude Code controlled test fixture)",
  );

  process.exit(0);
}

const resume = args.find((argument) => argument.startsWith("--resume="))?.slice("--resume=".length);
const sessionId = resume ?? randomUUID();
const output = (value) => process.stdout.write(JSON.stringify(value) + "\n");
const pause = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function released(phase) {
  for (;;) {
    try {
      return await access(`${process.env.CHEF_FIXTURE_GATE}.${phase}`);
    } catch {
      await pause(20);
    }
  }
}

const record = async (value) => {
  if (process.env.CHEF_FIXTURE_LOG_FILE)
    await appendFile(process.env.CHEF_FIXTURE_LOG_FILE, JSON.stringify(value) + "\n");
};

const selectors = Object.fromEntries(
  ["CLAUDE_CONFIG_DIR", "ANTHROPIC_CONFIG_DIR", "CLAUDE_SECURESTORAGE_CONFIG_DIR"].map((key) => [
    key,
    process.env[key] ?? null,
  ]),
);

const lexicalFixtureRoot = path.resolve(path.dirname(path.dirname(process.argv[1])));
const fixtureRoot = await realpath(lexicalFixtureRoot);
const ownsPath = (candidate) => candidate.startsWith(`${fixtureRoot}${path.sep}`);

async function ownedSourceText(filename) {
  const candidate = path.resolve(filename);

  if (!ownsPath(candidate) && !candidate.startsWith(`${lexicalFixtureRoot}${path.sep}`))
    return null;

  try {
    const canonical = await realpath(candidate);

    if (!ownsPath(canonical)) return null;

    return await readFile(canonical, "utf8");
  } catch (cause) {
    if (cause.code === "ENOENT" || cause.code === "EACCES" || cause.code === "EPERM") return null;
    throw cause;
  }
}

const stateDirectory =
  process.env.CHEF_FIXTURE_NATIVE_STATE_DIR ??
  path.join(path.dirname(process.argv[1]), "native-state");

const profileDirectory = path.join(
  stateDirectory,
  createHash("sha256").update(JSON.stringify(selectors)).digest("hex"),
);

await mkdir(path.join(profileDirectory, "sessions"), { recursive: true, mode: 0o700 });

const connectionFile = path.join(profileDirectory, "connection.json");
let connection;

try {
  connection = JSON.parse(await readFile(connectionFile, "utf8"));
} catch (cause) {
  if (cause.code !== "ENOENT") throw cause;
  connection =
    process.env.CLAUDE_CONFIG_DIR &&
    existsSync(path.join(process.env.CLAUDE_CONFIG_DIR, "anthropic"))
      ? { loggedIn: false, authMethod: null }
      : { loggedIn: true, authMethod: "controlled-test-fixture" };
}

if (args[0] === "--fixture-disconnect") {
  await writeFile(connectionFile, JSON.stringify({ loggedIn: false, authMethod: null }), {
    mode: 0o600,
  });

  process.exit(0);
}

if (args[0] === "--fixture-connect-api") {
  await writeFile(connectionFile, JSON.stringify({ loggedIn: true, authMethod: "api_key" }), {
    mode: 0o600,
  });

  process.exit(0);
}

if (args[0] === "--fixture-connect-subscription") {
  if (!args[1]) throw new Error("Controlled subscription needs an explicit email");
  await writeFile(
    connectionFile,
    JSON.stringify({
      loggedIn: true,
      authMethod: "claude.ai",
      email: args[1],
      subscriptionType: args[2] ?? null,
    }),
    { mode: 0o600 },
  );

  process.exit(0);
}

const usageFile = path.join(profileDirectory, "usage.json");

if (args[0] === "--fixture-usage") {
  if (!ownsPath(await realpath(profileDirectory)))
    throw new Error("Quota fixture state must belong to this test");

  JSON.parse(args[1]);
  await writeFile(usageFile, args[1], { mode: 0o600 });
  process.exit(0);
}

const providerFile = path.join(profileDirectory, "provider.json");

if (args[0] === "--fixture-provider") {
  await writeFile(providerFile, JSON.stringify({ provider: args[1] }), { mode: 0o600 });
  process.exit(0);
}

if (args[0] === "--fixture-seed-session") {
  const [, id, cwd, marker] = args;

  if (!id || !cwd || !marker)
    throw new Error("Native fixture session seed needs identity, cwd and marker");

  await writeFile(
    path.join(
      profileDirectory,
      "sessions",
      createHash("sha256").update(id).digest("hex") + ".json",
    ),
    JSON.stringify({ sessionId: id, cwd: await realpath(cwd), marker }),
    { mode: 0o600 },
  );

  await writeFile(
    connectionFile,
    JSON.stringify({
      loggedIn: true,
      authMethod: "claude.ai",
      email: "fixture-native@example.invalid",
      subscriptionType: "max",
    }),
    { mode: 0o600 },
  );

  process.exit(0);
}

const federationDirectory =
  process.env.ANTHROPIC_CONFIG_DIR ?? path.join(stateDirectory, "default-anthropic");

let federation = null;

const federationSource = await ownedSourceText(
  path.join(federationDirectory, "fixture-federation.json"),
);

if (federationSource !== null) federation = JSON.parse(federationSource);

const nativeBoolean = (value) =>
  ["1", "true", "yes", "on"].includes(value?.trim().toLowerCase() ?? "");

const selectedProvider = [
  ["CLAUDE_CODE_USE_BEDROCK", "bedrock"],
  ["CLAUDE_CODE_USE_FOUNDRY", "foundry"],
  ["CLAUDE_CODE_USE_ANTHROPIC_AWS", "anthropicAws"],
  ["CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD", "anthropicGoogleCloud"],
  ["CLAUDE_CODE_USE_MANTLE", "mantle"],
  ["CLAUDE_CODE_USE_VERTEX", "vertex"],
].find(([key]) => nativeBoolean(process.env[key]))?.[1];

let profileProvider = "firstParty";

try {
  profileProvider = JSON.parse(await readFile(providerFile, "utf8")).provider;
} catch (cause) {
  if (cause.code !== "ENOENT") throw cause;
}

const effectiveProvider = selectedProvider ?? profileProvider;
const cloud = effectiveProvider !== "firstParty";

const headerPairs = (process.env.ANTHROPIC_CUSTOM_HEADERS ?? "").split(/\r?\n/).map((line) => {
  const colon = line.indexOf(":");

  return [line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim()];
});

const headers = Object.fromEntries(headerPairs);

const descriptorToken = (key) => {
  if (!process.env[key]) return null;
  if (
    process.env[key] !== "0" ||
    process.env.CHEF_FIXTURE_AUTH_FD !== "0" ||
    path.resolve(process.env.CHEF_FIXTURE_AUTH_SOURCE_ROOT ?? "") !== fixtureRoot
  )
    return "";

  try {
    return readFileSync(Number.parseInt(process.env[key], 10), "utf8").trim();
  } catch {
    return "";
  }
};

const fileToken = async (key) => {
  if (!process.env[key]) return null;

  try {
    const source = await ownedSourceText(process.env[key]);

    if (source === null) return "";

    const contents = source.trim();

    return contents.startsWith("{") ? (JSON.parse(contents).accessToken ?? "") : contents;
  } catch {
    return "";
  }
};

const apiDescriptor = descriptorToken("CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR");
const oauthDescriptor = descriptorToken("CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR");
const gatewayDescriptor = descriptorToken("CLAUDE_CODE_GATEWAY_TOKEN_FILE_DESCRIPTOR");

const oauthFile =
  (await fileToken("CCR_OAUTH_TOKEN_FILE")) ?? (await fileToken("CLAUDE_BG_AUTH_SNAPSHOT_PATH"));

const hostFile = await fileToken("CLAUDE_CODE_HOST_CREDS_FILE");

const hostToken = process.env.CLAUDE_CODE_HOST_AUTH_ENV_VAR
  ? process.env[process.env.CLAUDE_CODE_HOST_AUTH_ENV_VAR]
  : null;

const federationProfileName = process.env.ANTHROPIC_PROFILE ?? federation?.active_profile;

const federationProfile = federationProfileName
  ? federation?.profiles?.[federationProfileName]
  : undefined;

const federationRule = federationProfileName
  ? federationProfile?.authentication?.federation_rule_id
  : process.env.ANTHROPIC_FEDERATION_RULE_ID;

const federationOrganization = federationProfileName
  ? federationProfile?.organization_id
  : process.env.ANTHROPIC_ORGANIZATION_ID;

const federationIdentity = federationProfileName
  ? federationProfile?.authentication?.identity_token
  : (process.env.ANTHROPIC_IDENTITY_TOKEN ?? (await fileToken("ANTHROPIC_IDENTITY_TOKEN_FILE")));

const federationSelected = Boolean(
  federationProfileName || (federationRule && federationOrganization),
);

const federationReady =
  (!federationProfileName || federationProfile?.authentication?.type === "oidc_federation") &&
  federationRule === "fixture-rule" &&
  federationOrganization === "fixture-organization" &&
  federationIdentity === "fixture-federation-token";

const savedConnection = connection;

if (cloud) connection = { loggedIn: true, authMethod: "third_party" };
else if (process.env.ANTHROPIC_AUTH_TOKEN)
  connection = {
    loggedIn: process.env.ANTHROPIC_AUTH_TOKEN === "fixture-bearer-token",
    authMethod: "controlled-bearer",
  };
else if (process.env.ANTHROPIC_API_KEY)
  connection = {
    loggedIn: process.env.ANTHROPIC_API_KEY === "fixture-api-key",
    authMethod: "api_key",
  };
else if (apiDescriptor !== null)
  connection = { loggedIn: apiDescriptor === "fixture-api-key", authMethod: "api_key" };
else if (
  gatewayDescriptor !== null ||
  hostFile !== null ||
  hostToken !== null ||
  nativeBoolean(process.env.CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST)
)
  connection = {
    loggedIn: [gatewayDescriptor, hostFile, hostToken].includes("fixture-host-token"),
    authMethod: "third_party",
  };
else if (
  headers.authorization ||
  headers["x-api-key"] ||
  headers.host ||
  headers["anthropic-workspace-id"]
)
  connection = {
    loggedIn:
      headers.authorization === "Bearer fixture-header-token" ||
      headers["x-api-key"] === "fixture-api-key" ||
      Boolean(headers.host || headers["anthropic-workspace-id"]),
    authMethod: "third_party",
  };
else if (nativeBoolean(process.env.CLAUDE_CODE_SIMPLE))
  connection = { loggedIn: false, authMethod: null };
else if (process.env.CLAUDE_CODE_OAUTH_TOKEN)
  connection = {
    loggedIn: process.env.CLAUDE_CODE_OAUTH_TOKEN === "fixture-oauth-token",
    authMethod: "oauth_token",
  };
else if (oauthDescriptor !== null || oauthFile !== null)
  connection = {
    loggedIn: (oauthDescriptor ?? oauthFile) === "fixture-oauth-token",
    authMethod: "oauth_token",
  };
else if (federationSelected)
  connection = { loggedIn: federationReady, authMethod: "controlled-federation" };

if (args[0] === "auth" && args[1] === "status") {
  process.stdout.write(
    process.env.CHEF_FIXTURE_AUTH_FILE
      ? ((await ownedSourceText(process.env.CHEF_FIXTURE_AUTH_FILE)) ?? "unowned fixture source")
      : JSON.stringify({ ...connection, apiProvider: effectiveProvider }),
  );

  process.exit(0);
}

if (args[0] === "auth" && args[1] === "login") {
  process.stdout.write(
    "Opening browser to sign in…\nIf the browser didn't open, visit: https://claude.example.invalid/oauth/authorize?code=true&fixture=1\nPaste code here if prompted > ",
  );

  let code;

  for await (const line of readline.createInterface({ input: process.stdin })) {
    code = line.trim();

    break;
  }

  if (code !== "fixture-code") {
    console.log("\nLogin failed: Invalid fixture authorization code");
    process.exit(1);
  }

  await writeFile(
    connectionFile,
    JSON.stringify(
      connection !== savedConnection
        ? connection
        : {
            loggedIn: true,
            authMethod: "claude.ai",
            email: "fixture-native@example.invalid",
            subscriptionType: "max",
          },
    ),
  );

  console.log("Controlled fixture profile connected; no real authentication occurred.");
  process.exit(0);
}

if (!connection.loggedIn) {
  console.error("The selected controlled native profile has no usable authentication source.");
  process.exit(1);
}

if (process.env.ANTHROPIC_BASE_URL) {
  console.error("This controlled native transport cannot run through an inherited API route.");
  process.exit(1);
}

const nativeCwd = await realpath(process.cwd());

const sessionFile = path.join(
  profileDirectory,
  "sessions",
  createHash("sha256").update(sessionId).digest("hex") + ".json",
);

let nativeSession;

if (resume) {
  try {
    nativeSession = JSON.parse(await readFile(sessionFile, "utf8"));
  } catch (cause) {
    if (cause.code !== "ENOENT") throw cause;
    console.error("Controlled native session is unavailable in this profile.");
    process.exit(1);
  }

  if (nativeSession.sessionId !== sessionId || nativeSession.cwd !== nativeCwd) {
    console.error("Controlled native session does not belong to this working directory.");
    process.exit(1);
  }
} else {
  nativeSession = { sessionId, cwd: nativeCwd, marker: null };
}

if (!connection.loggedIn) {
  console.error("Controlled native profile requires authentication.");
  process.exit(1);
}

await record({
  kind: "spawn",
  executable: process.argv[1],
  arguments: args,
  pid: process.pid,
  sessionId,
  profile: profileDirectory,
  selectors,
  launch,
});

const pending = new Map();
const delegation = { pending: new Map(), remaining: 0, results: [] };
let currentMessage;
const primaryApprovals = new Map();

function toolStream(event) {
  output({
    type: "stream_event",
    uuid: randomUUID(),
    session_id: sessionId,
    parent_tool_use_id: null,
    event,
  });
}

function toolStart(id, name, index = 0) {
  toolStream({
    type: "content_block_start",
    index,
    content_block: { type: "tool_use", id, name, input: {} },
  });
}

function toolInput(id, name, input, index = 0) {
  const json = JSON.stringify(input);
  const boundary = Math.floor(json.length / 2);

  for (const partial_json of [json.slice(0, boundary), json.slice(boundary)])
    toolStream({
      type: "content_block_delta",
      index,
      delta: { type: "input_json_delta", partial_json },
    });

  toolStream({ type: "content_block_stop", index });
  output({
    type: "assistant",
    uuid: randomUUID(),
    session_id: sessionId,
    parent_tool_use_id: null,
    message: {
      id: currentMessage,
      type: "message",
      role: "assistant",
      model: "controlled-fixture",
      content: [{ type: "tool_use", id, name, input }],
      stop_reason: "tool_use",
      stop_sequence: null,
      usage: { input_tokens: 0, output_tokens: 0 },
    },
  });
}

function toolResult(id, is_error = false) {
  output({
    type: "user",
    uuid: randomUUID(),
    session_id: sessionId,
    parent_tool_use_id: null,
    message: {
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: id,
          content: "Private tool result must not be rendered",
          is_error,
        },
      ],
    },
  });
}

function result(text, structured, error = false, usageReport) {
  output({
    type: "result",
    subtype: "success",
    is_error: error,
    result: text,
    structured_output: structured,
    session_id: sessionId,
    uuid: randomUUID(),
    duration_ms: 100,
    duration_api_ms: 0,
    num_turns: 1,
    stop_reason: "end_turn",
    total_cost_usd: 0,
    usage: { input_tokens: 0, output_tokens: 0 },
    modelUsage: {},
    ...usageReport,
    permission_denials: [],
  });
}

function delta(text, parentToolUseId = null) {
  output({
    type: "stream_event",
    uuid: randomUUID(),
    session_id: sessionId,
    parent_tool_use_id: parentToolUseId,
    event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
  });
}

function startMessage() {
  currentMessage = "msg_" + randomUUID();
  output({
    type: "stream_event",
    uuid: randomUUID(),
    session_id: sessionId,
    parent_tool_use_id: null,
    event: {
      type: "message_start",
      message: {
        id: currentMessage,
        type: "message",
        role: "assistant",
        model: "controlled-fixture",
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 0, output_tokens: 0 },
      },
    },
  });
}

async function complete(text, alreadyStreamed = false, usageReport) {
  if (!alreadyStreamed) delta(text);
  output({
    type: "stream_event",
    uuid: randomUUID(),
    session_id: sessionId,
    parent_tool_use_id: null,
    event: { type: "message_stop" },
  });

  output({
    type: "assistant",
    uuid: randomUUID(),
    session_id: sessionId,
    parent_tool_use_id: null,
    message: {
      id: currentMessage,
      type: "message",
      role: "assistant",
      model: "controlled-fixture",
      content: [{ type: "text", text }],
      stop_reason: "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 0, output_tokens: 0 },
    },
  });

  result(text, undefined, false, usageReport);
}

async function user(message) {
  if (!resume) await writeFile(sessionFile, JSON.stringify(nativeSession), { mode: 0o600 });
  const content = message.message.content;
  const blocks = Array.isArray(content) ? content : [{ type: "text", text: content }];
  const prompt = blocks
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("\n");

  const images = blocks
    .filter((part) => part.type === "image")
    .map((part) => ({ mediaType: part.source.media_type, data: part.source.data }));

  const [pwd, gitRoot] = execFileSync(
    "/bin/sh",
    ["-c", "pwd -P; git rev-parse --show-toplevel 2>/dev/null || echo none"],
    { encoding: "utf8" },
  )
    .trim()
    .split("\n");

  await record({
    kind: "prompt",
    prompt,
    images,
    sessionId,
    resumed: Boolean(resume),
    cwd: process.cwd(),
    pwd,
    gitRoot,
    pid: process.pid,
    profile: profileDirectory,
    selectors,
  });

  output({
    type: "system",
    subtype: "init",
    uuid: randomUUID(),
    session_id: sessionId,
    cwd: process.cwd(),
    tools: [],
    mcp_servers: [],
    model: "controlled-fixture",
    permissionMode: "default",
    slash_commands: [],
    apiKeySource: "none",
    claude_code_version: "controlled-fixture",
    output_style: "default",
    agents: [],
    skills: [],
    plugins: [],
  });

  await pause(100);

  if (prompt.includes("CHEF_TITLE_REQUEST\n")) {
    const context = JSON.parse(prompt.split("CHEF_TITLE_REQUEST\n")[1]);

    if (process.env.CHEF_FIXTURE_TITLE_GATE === "1") await released("title");

    if (context.prompt.includes("fixture:title-failure")) {
      result("Controlled title failure", undefined, true);

      return;
    }

    result(
      "",
      { title: "Fixture thread", branch: "fixture-change" },
      false,
      context.prompt.includes("fixture:usage-gated")
        ? {
            total_cost_usd: 0.25,
            duration_ms: 200,
            duration_api_ms: 100,
            modelUsage: {
              "claude-haiku-4-5-20251001": {
                costUSD: 0.25,
                inputTokens: 10,
                outputTokens: 2,
                cacheReadInputTokens: 3,
                cacheCreationInputTokens: 4,
              },
            },
          }
        : undefined,
    );

    return;
  }

  if (prompt.includes("\n<changes>\n")) {
    const between = (tag) => prompt.split(`\n<${tag}>\n`)[1]?.split(`\n</${tag}>`)[0];
    const [status, ...path] = between("files").split("\n")[0].split(" ");
    const draft = between("draft");

    await record({ kind: "commit-message", prompt });

    if (draft === "hold") await released("commit");

    result("", {
      subject: `${draft ? `${draft}: ` : ""}${status === "untracked" ? "Add" : "Update"} ${path.join(" ")}`,
      body: `Follows ${between("recent-commits")?.split("\n")[0] ?? "no history"}`,
    });

    return;
  }

  if (prompt.includes("\n<draft>\n")) {
    const between = (tag) => prompt.split(`\n<${tag}>\n`)[1]?.split(`\n</${tag}>`)[0];
    const instruction = between("instruction");
    const selection = between("selection");

    await record({
      kind: "draft",
      cwd: process.cwd(),
      arguments: process.argv.slice(2),
      configDirectory: selectors.CLAUDE_CONFIG_DIR,
      images: images.length,
    });

    if (process.env.CHEF_FIXTURE_DRAFT_GATE === "1") await released("draft");

    const rename = /^Rename to (.+)$/.exec(instruction ?? "")?.[1];

    result("", {
      markdown: rename
        ? (selection ?? between("draft"))
        : selection
          ? `${selection.toUpperCase()} (${instruction})`
          : `${between("draft")}\n\n## Acceptance criteria\n\n- [ ] ${instruction}`,
      title: rename === "blank" ? "   " : rename === "long" ? "T".repeat(121) : (rename ?? null),
    });

    return;
  }

  if (prompt.includes("\n<prompt>\n")) {
    const original = prompt.split("\n<prompt>\n")[1].split("\n</prompt>")[0];

    if (process.env.CHEF_FIXTURE_REPHRASE_GATE === "1") await released("rephrase");

    result(
      "",
      {
        prompt: `Rephrased with ${images.length} image(s): ${original.replace("tidy", "clean up")}`,
      },
      false,
      {
        total_cost_usd: 0.02,
        modelUsage: {
          "claude-haiku-4-5-20251001": {
            costUSD: 0.02,
            inputTokens: 30,
            outputTokens: 12,
            cacheReadInputTokens: 0,
            cacheCreationInputTokens: 0,
          },
        },
      },
    );

    return;
  }

  startMessage();

  const requestPrompt = prompt.split("\n\nUser prompt:\n").at(-1);

  if (requestPrompt === "Repeat marker") {
    if (!nativeSession.marker) {
      result("This native session has no stored marker.", undefined, true);

      return;
    }

    await complete(`Native stored marker: ${nativeSession.marker}`);

    return;
  }

  if (requestPrompt.startsWith("Remember marker: ")) {
    nativeSession.marker = requestPrompt.slice("Remember marker: ".length);
    await writeFile(sessionFile, JSON.stringify(nativeSession), { mode: 0o600 });
    const markerGate = process.env.CHEF_FIXTURE_MARKER_GATE;

    if (markerGate) {
      const released = new Promise((resolve, reject) => {
        const watcher = watch(path.dirname(markerGate), () => {
          if (!existsSync(`${markerGate}.released`)) return;
          watcher.close();
          resolve();
        });

        watcher.on("error", reject);

        if (existsSync(`${markerGate}.released`)) {
          watcher.close();
          resolve();
        }
      });

      await writeFile(`${markerGate}.${sessionId}.waiting`, String(process.pid));
      await released;
    }

    await complete(`Native stored marker: ${nativeSession.marker}`);

    return;
  }

  if (
    process.env.CHEF_FIXTURE_FAILURE &&
    prompt.endsWith(`\nUser prompt:\n${process.env.CHEF_FIXTURE_FAILURE_PROMPT}`)
  ) {
    await released("failure");
    result(process.env.CHEF_FIXTURE_FAILURE, undefined, true);

    return;
  }

  if (prompt.includes("fixture:usage-gated")) {
    delta("Usage report pending.");
    await released(resume ? "usage-resumed" : "usage-initial");
    await complete("Usage report complete.", false, {
      total_cost_usd: resume ? 1.75 : 0.75,
      duration_ms: resume ? 600 : 400,
      duration_api_ms: resume ? 450 : 250,
      modelUsage: {
        "claude-sonnet-4-5-20250929": {
          costUSD: resume ? 1.75 : 0.75,
          inputTokens: resume ? 100 : 60,
          outputTokens: resume ? 40 : 20,
          cacheReadInputTokens: resume ? 20 : 10,
          cacheCreationInputTokens: resume ? 9 : 7,
        },
        "controlled-model-with-an-unreported-cost-and-a-long-native-name": {
          inputTokens: 5,
          outputTokens: 3,
          cacheReadInputTokens: 1,
          cacheCreationInputTokens: 0,
        },
      },
    });

    return;
  }

  if (prompt.includes("fixture:screenshot")) {
    const screenshot = process.env.CHEF_FIXTURE_SCREENSHOT;

    await complete(
      [
        "Here is the capture:",
        "",
        `![Settings preview](<${screenshot}>)`,
        "",
        "![Missing capture](/chef-fixture-missing/capture.png)",
        "",
        `Quoted as code: \`![Quoted capture](<${screenshot}>)\``,
      ].join("\n"),
    );

    return;
  }

  if (prompt.includes("fixture:failure")) {
    delta("Fixture partial answer. ");
    result("Controlled execution failure", undefined, true);

    return;
  }

  if (prompt.includes("fixture:wait")) {
    delta("Fixture waiting for cancellation.");
    const child = spawn("/bin/sh", ["-c", "sleep 3600 & wait"], {
      detached: true,
      stdio: "ignore",
    });

    if (process.env.CHEF_FIXTURE_PID_FILE)
      await appendFile(
        process.env.CHEF_FIXTURE_PID_FILE,
        JSON.stringify({ root: process.pid, child: child.pid }) + "\n",
      );

    return;
  }

  if (prompt.includes("fixture:primary-tools")) {
    await released("primary-start");
    toolStart("primary-read", "Read");
    await released("primary-input");
    toolInput("primary-read", "Read", {
      file_path: "/workspace/src/main.ts",
      private_token: "private-argument-not-for-activity",
    });

    await released("primary-result");
    toolResult("primary-read");
    const calls = [
      ["primary-grep", "Grep", { pattern: "projectThread", path: "/workspace/src" }],
      [
        "primary-bash",
        "Bash",
        { command: "bun run typecheck", description: "Check the desktop types" },
      ],
      [
        "primary-edit",
        "Edit",
        {
          file_path: "/workspace/src/main.ts",
          old_string: "private-source-not-for-activity",
          new_string: "updated",
        },
      ],
      [
        "primary-unknown",
        "custom_workspace_probe",
        { private_token: "private-argument-not-for-activity" },
      ],
    ];

    for (const [index, [id, name, input]] of calls.entries()) {
      toolStart(id, name, index + 1);
      toolInput(id, name, input, index + 1);
    }

    output({
      type: "assistant",
      uuid: randomUUID(),
      session_id: sessionId,
      parent_tool_use_id: "native-child",
      message: {
        id: "child-message",
        role: "assistant",
        content: [
          {
            type: "tool_use",
            id: "child-read",
            name: "Read",
            input: { file_path: "/private/child-only.ts" },
          },
        ],
      },
    });

    await released("primary-rest");

    for (const [id] of calls) toolResult(id, id === "primary-edit");
    await released("primary-answer");
    startMessage();
    await complete("The primary response arrived after the tool results.");

    return;
  }

  if (prompt.includes("fixture:interleaved")) {
    startMessage();
    delta("I read the entry point first.");
    toolStart("interleaved-read", "Read", 1);
    toolInput("interleaved-read", "Read", { file_path: "/workspace/src/main.ts" }, 1);
    toolResult("interleaved-read");
    startMessage();
    delta("Then I search for its callers.");
    toolStart("interleaved-grep", "Grep", 1);
    toolInput("interleaved-grep", "Grep", { pattern: "bootstrap", path: "/workspace/src" }, 1);
    toolResult("interleaved-grep");
    startMessage();
    await complete("The entry point has one caller.");

    return;
  }

  if (prompt.includes("fixture:primary-cancel")) {
    toolStart("primary-cancel", "Bash");
    toolInput("primary-cancel", "Bash", { command: "sleep 3600" });
    const child = spawn("/bin/sh", ["-c", "sleep 3600 & wait"], {
      detached: true,
      stdio: "ignore",
    });

    if (process.env.CHEF_FIXTURE_PID_FILE)
      await appendFile(
        process.env.CHEF_FIXTURE_PID_FILE,
        JSON.stringify({ root: process.pid, child: child.pid }) + "\n",
      );

    return;
  }

  if (prompt.includes("fixture:primary-approval")) {
    const id = "primary-approval";
    const input = { command: "printf approval-check", private_token: "private-approval-argument" };
    toolStart(id, "Bash");
    toolInput(id, "Bash", input);
    const requestId = randomUUID();
    primaryApprovals.set(requestId, id);
    output({
      type: "control_request",
      request_id: requestId,
      request: {
        subtype: "can_use_tool",
        tool_name: "Bash",
        tool_use_id: id,
        input,
        permission_suggestions: [],
      },
    });

    return;
  }

  if (prompt.includes("Delegated mission:\n")) {
    if (prompt.includes("fixture:child-error-gated")) {
      delta("Child partial answer before failure.");
      await released("child-error");
      result("Controlled delegated execution failure", undefined, true);

      return;
    }

    if (prompt.includes("fixture:child-hang")) {
      startMessage();
      delta("Child working until stopped.");
      const stubborn = spawn("/bin/sh", ["-c", "trap '' TERM HUP; sleep 3600 & wait"], {
        detached: true,
        stdio: "ignore",
      });

      if (process.env.CHEF_FIXTURE_PID_FILE)
        await appendFile(
          process.env.CHEF_FIXTURE_PID_FILE,
          JSON.stringify({ root: process.pid, child: stubborn.pid, delegated: true }) + "\n",
        );

      return;
    }

    if (prompt.includes("fixture:child-fail-on-stop=")) {
      const trigger = prompt.split("fixture:child-fail-on-stop=")[1].split(/\s/)[0];
      startMessage();
      delta("Child working until the stop.");

      if (process.env.CHEF_FIXTURE_PID_FILE)
        await appendFile(
          process.env.CHEF_FIXTURE_PID_FILE,
          JSON.stringify({ root: process.pid, failing: true }) + "\n",
        );

      for (;;) {
        if (
          await access(trigger).then(
            () => true,
            () => false,
          )
        ) {
          process.stderr.write("Controlled child crash during the stop.\n");
          process.exit(3);
        }

        await pause(10);
      }
    }

    if (prompt.includes("fixture:child-gated")) {
      startMessage();
      delta("before-close ");
      await released("closed");
      delta("while-closed ");
      await released("reopened");
      delta("after-reopen ");
      await complete("gated-done");

      return;
    }

    if (prompt.includes("fixture:child-approval-gated")) {
      await released("child-approval");
      const requestId = randomUUID();
      pending.set(requestId, false);
      output({
        type: "control_request",
        request_id: requestId,
        request: {
          subtype: "can_use_tool",
          tool_name: "Bash",
          tool_use_id: randomUUID(),
          input: {
            command: "printf controlled-child-fixture",
            description: "Controlled delegated fixture approval only",
          },
          permission_suggestions: [],
        },
      });

      return;
    }

    if (prompt.includes("fixture:child-wait")) await pause(2500);
    await complete("Child result for " + prompt.split("Delegated mission:\n")[1]);

    return;
  }

  if (prompt.includes("fixture:delegate=")) {
    const requests = JSON.parse(prompt.split("fixture:delegate=")[1].split("\n")[0]);
    delegation.remaining = requests.length;
    delegation.results = [];

    for (const [index, input] of requests.entries()) {
      const requestId = randomUUID();
      delegation.pending.set(requestId, { kind: "approval", index, input });
      output({
        type: "control_request",
        request_id: requestId,
        request: {
          subtype: "can_use_tool",
          tool_name: "mcp__chef__delegate",
          tool_use_id: randomUUID(),
          input,
          permission_suggestions: [],
        },
      });
    }

    return;
  }

  if (prompt.includes("fixture:reveal-gated")) {
    await released("reveal-start");
    const opening =
      "## A response in progress\n\n[Read the guide](https://example.invalid/guide)\n\n" +
      "The first paragraph stays readable while the next part arrives.\n\nA second **stream";

    delta(opening);
    await released("reveal-next");
    const next =
      "ed paragraph** arrives.\n\nEntities &amp; escapes \\*literal\\* and café \u{1f469}\u{1f3fd}\u200d\u{1f4bb} remain intact.\n\n" +
      '```ts\nconst answer = "ready";\n';

    delta(next);
    await released("reveal-finish");
    const ending = "return answer;\n```\n\nThe final received sentence must remain readable.";
    delta(ending);

    if (prompt.includes("fixture:reveal-error")) {
      result("Controlled reveal failure", undefined, true);
    } else if (!prompt.includes("fixture:reveal-cancel")) {
      await complete(opening + next + ending, true);
    }

    return;
  }

  if (prompt.includes("fixture:markdown-gated")) {
    const opening = [
      "# Release checklist",
      "",
      "A **reviewed** answer with `inlineCode`.",
      "",
      "- Preserve the draft",
      "- Review the approval",
      "",
      "1. Read the response",
      "2. Send a follow-up",
      "",
      "```ts",
      'const release = "safe";',
      "",
    ].join("\n");

    delta(opening);
    await released("markdown");
    const ending = [
      "return release;",
      `// ${"long-code-boundary-".repeat(24)}`,
      "```",
      "",
      "| Check | Result |",
      "| --- | --- |",
      "| Markdown | Passed |",
      "| Replay | Durable |",
      "",
      "[HTTPS guide](https://chef-markdown.invalid/guide)",
      "[HTTP guide](http://chef-markdown.invalid/guide)",
      "[Email reviewer](mailto:reviewer@example.invalid)",
      "",
      "[Unsafe script](javascript:alert%281%29)",
      "[Unsafe data](data:text/html,unsafe)",
      "[Local file](file:///etc/passwd)",
      "[Relative path](/private)",
      "",
      "![Remote diagram](https://chef-markdown.invalid/remote.png)",
      "",
      '<div><button>Injected HTML control</button><img src="https://chef-markdown.invalid/raw.png"></div>',
      "",
      "<script>globalThis.chefMarkdownInjected = true</script>",
      "",
      "Formatted answer complete.",
    ].join("\n");

    delta(ending);
    await complete(opening + ending, true);

    return;
  }

  if (prompt.includes("fixture:live-edge-gated")) {
    const paragraphs = (prefix, count) =>
      Array.from(
        { length: count },
        (_, index) => `${prefix} paragraph ${index}: durable streamed content for the reader.\n\n`,
      ).join("");

    let text = "## Reading position\n\n" + paragraphs("Initial", 36);
    delta(text);

    for (const phase of [
      "keyboard",
      "following",
      "scroll",
      "hidden-reader",
      "resize",
      "hidden-follow",
    ]) {
      await released(phase);
      const next = paragraphs(phase, 12) + `Latest ${phase} boundary.\n\n`;
      text += next;
      delta(next);
    }

    await released("done");
    text += "Live edge complete.";
    delta("Live edge complete.");
    await complete(text, true);

    return;
  }

  if (prompt.includes("fixture:plan")) {
    const requestId = randomUUID();
    pending.set(requestId, false);
    output({
      type: "control_request",
      request_id: requestId,
      request: {
        subtype: "can_use_tool",
        tool_name: "ExitPlanMode",
        tool_use_id: randomUUID(),
        input: {
          plan: "## Fixture plan\n\n1. Read the pantry inventory.\n2. Restock the flour.",
          planFilePath: "/fixture/plans/pantry.md",
        },
        permission_suggestions: [],
      },
    });

    return;
  }

  if (prompt.includes("fixture:approval") || prompt.includes("fixture:questions")) {
    if (prompt.includes("fixture:approval-gated")) await released("approval");
    const requestId = randomUUID();
    const questions = prompt.includes("fixture:questions");
    pending.set(requestId, questions);
    output({
      type: "control_request",
      request_id: requestId,
      request: {
        subtype: "can_use_tool",
        tool_name: questions ? "AskUserQuestion" : "Bash",
        tool_use_id: randomUUID(),
        input: questions
          ? {
              questions: [
                {
                  question: "Which fixture option?",
                  header: "Option",
                  multiSelect: false,
                  options: [
                    { label: "Alpha", description: "First option" },
                    { label: "Beta", description: "Second option" },
                  ],
                },
              ],
            }
          : {
              command: "printf controlled-fixture",
              description: "Controlled fixture approval only",
            },
        permission_suggestions: [],
      },
    });

    return;
  }

  if (prompt.includes("fixture:many-events")) {
    delta(
      "Controlled private subagent text must not become the root reply. ",
      "controlled-subagent",
    );

    for (let index = 0; index < 150; index += 1) {
      delta("chunk-" + index + " ");
      toolStart("many-events-" + index, "Read");
      toolInput("many-events-" + index, "Read", { file_path: "/workspace/src/main.ts" });
      toolResult("many-events-" + index);
    }

    result("Fixture long event stream");

    return;
  }

  if (prompt.includes("fixture:many-deltas")) {
    delta(
      "Controlled private subagent text must not become the root reply. ",
      "controlled-subagent",
    );

    for (let index = 0; index < 300; index += 1) {
      delta("chunk-" + index + " ");
      await pause(1);
    }

    result("Fixture long streamed reply");

    return;
  }

  delta(resume ? "Fixture resumed " : "Fixture streamed ");
  await pause(75);
  await complete("reply.");
}

const input = readline.createInterface({ input: process.stdin });

for await (const line of input) {
  if (!line.trim()) continue;
  const message = JSON.parse(line);

  if (message.type === "control_request") {
    await record({
      kind: "control",
      subtype: message.request.subtype,
      pid: process.pid,
      profile: profileDirectory,
      selectors,
    });

    if (message.request.subtype === "get_usage") {
      await record({
        kind: "usage",
        pid: process.pid,
        profile: profileDirectory,
        selectors,
        skipBehaviors: message.request.skip_behaviors,
      });

      const source = await ownedSourceText(usageFile);
      const quota =
        source === null ? { error: "No owned native quota response" } : JSON.parse(source);

      if (quota.gate) {
        const gate = path.resolve(quota.gate);

        const gateDirectory = await realpath(path.dirname(gate));

        if (gateDirectory !== fixtureRoot && !ownsPath(gateDirectory))
          throw new Error("Quota gate must belong to this test");

        const release = new Promise((resolve, reject) => {
          const watcher = watch(path.dirname(gate), () => {
            if (!existsSync(`${gate}.released`)) return;
            watcher.close();
            resolve();
          });

          watcher.on("error", reject);

          if (existsSync(`${gate}.released`)) {
            watcher.close();
            resolve();
          }
        });

        await writeFile(`${gate}.waiting`, String(process.pid));
        await release;
      }

      output({
        type: "control_response",
        response: quota.error
          ? { subtype: "error", request_id: message.request_id, error: quota.error }
          : { subtype: "success", request_id: message.request_id, response: quota.response },
      });

      continue;
    }

    output({
      type: "control_response",
      response: {
        subtype: "success",
        request_id: message.request_id,
        response: {
          commands: [],
          output_style: "default",
          available_output_styles: ["default"],
          models: [
            {
              value: "default",
              resolvedModel: "fixture-opus",
              displayName: "Default (recommended)",
              description: "Fixture Opus · Most capable fixture model",
              supportsEffort: true,
              supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"],
            },
            {
              value: "fixture-opus",
              resolvedModel: "fixture-opus",
              displayName: "Fixture Opus",
              description: "Most capable fixture model",
              supportsFastMode: true,
              supportsEffort: true,
              supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"],
            },
            {
              value: "fixture-haiku",
              displayName: "Fixture Haiku",
              description: "Fast fixture model",
            },
          ],
          account: {},
        },
      },
    });
  } else if (message.type === "user") await user(message);
  else if (message.type === "control_response") {
    const requestId = message.response.request_id;
    const primaryCall = primaryApprovals.get(requestId);

    if (primaryCall) {
      primaryApprovals.delete(requestId);
      const denied = message.response.response?.behavior !== "allow";
      toolResult(primaryCall, denied);
      startMessage();
      await complete(denied ? "The requested tool was denied." : "The requested tool was allowed.");

      continue;
    }

    const step = delegation.pending.get(requestId);

    if (step) {
      delegation.pending.delete(requestId);

      if (step.kind === "approval") {
        if (message.response.response?.behavior !== "allow") {
          await delegated(step.index, "denied");

          continue;
        }

        const callId = randomUUID();
        delegation.pending.set(callId, { kind: "call", index: step.index });
        output({
          type: "control_request",
          request_id: callId,
          request: {
            subtype: "mcp_message",
            server_name: "chef",
            message: {
              jsonrpc: "2.0",
              id: step.index + 1,
              method: "tools/call",
              params: { name: "delegate", arguments: step.input },
            },
          },
        });
      } else {
        const reply = message.response.response?.mcp_response;
        await delegated(
          step.index,
          (reply?.result?.isError ? "refused: " : "") +
            (reply?.result?.content?.map((part) => part.text).join("") ??
              "error: " + JSON.stringify(reply?.error ?? message.response)),
        );
      }

      continue;
    }

    if (!pending.has(requestId)) continue;
    const questions = pending.get(requestId);
    pending.delete(requestId);
    const answer = message.response.response;
    await record({ kind: "approval", requestId, answer, sessionId });
    await complete(
      answer?.behavior === "allow"
        ? questions
          ? "Fixture answer: " + answer.updatedInput.answers["Which fixture option?"]
          : "Fixture approval allowed."
        : "Fixture approval denied.",
    );
  }
}

async function delegated(index, text) {
  delegation.results[index] = text;
  await record({ kind: "delegation-result", index, text, sessionId });
  delegation.remaining -= 1;

  if (delegation.remaining === 0)
    await complete(
      "Delegations: " + delegation.results.map((item, at) => at + "=" + item).join(" | "),
    );
}
