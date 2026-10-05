#!/usr/bin/env node
// Controlled CLI protocol fixture for tests only. Never evidence of real AI success.
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { access, appendFile } from "node:fs/promises";
import readline from "node:readline";

const args = process.argv.slice(2);

if (args.includes("--version")) {
  console.log("2.1.228 (Claude Code controlled test fixture)");
  process.exit(0);
}

if (args[0] === "auth" && args[1] === "status") {
  console.log(JSON.stringify({ loggedIn: true, authMethod: "controlled-test-fixture" }));
  process.exit(0);
}

const resume = args.find((argument) => argument.startsWith("--resume="))?.slice("--resume=".length);
const sessionId = resume ?? randomUUID();
const output = (value) => process.stdout.write(JSON.stringify(value) + "\n");
const pause = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

const record = async (value) => {
  if (process.env.CHEF_FIXTURE_LOG_FILE)
    await appendFile(process.env.CHEF_FIXTURE_LOG_FILE, JSON.stringify(value) + "\n");
};

await record({ kind: "spawn", arguments: args, pid: process.pid, sessionId });

const pending = new Map();
const delegation = { pending: new Map(), remaining: 0, results: [] };
let currentMessage;

function result(text, structured, error = false) {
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

async function complete(text) {
  delta(text);
  output({
    type: "stream_event",
    uuid: randomUUID(),
    session_id: sessionId,
    parent_tool_use_id: null,
    event: { type: "message_stop" },
  });

  // The complete carrier repeats streamed text, as the real CLI does.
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

  result(text);
}

async function user(message) {
  const content = message.message.content;
  const prompt = Array.isArray(content)
    ? content
        .filter((part) => part.type === "text")
        .map((part) => part.text)
        .join("\n")
    : content;

  // What a Bash tool would see from the harness's working directory, read by a real shell.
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
    sessionId,
    resumed: Boolean(resume),
    cwd: process.cwd(),
    pwd,
    gitRoot,
    pid: process.pid,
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

  if (prompt.includes("CHEF_METADATA_REQUEST\n")) {
    const context = JSON.parse(prompt.split("CHEF_METADATA_REQUEST\n")[1]);

    if (context.prompt.includes("fixture:metadata-failure")) {
      result("Controlled metadata failure", undefined, true);

      return;
    }

    if (context.prompt.includes("fixture:invalid-metadata")) {
      result("", { name: "", repositories: [{ repositoryId: randomUUID(), branch: "bad" }] });

      return;
    }

    let selected = context.selectedRepositoryIds;

    if (!selected.length && context.prompt.includes("fixture:implicit:")) {
      selected = context.project.repositories
        .filter((repository) => context.prompt.includes("fixture:implicit:" + repository.name))
        .map((repository) => repository.id);
    }

    if (context.prompt.includes("fixture:no-repositories")) selected = [];
    const repositories = selected.map((repositoryId, index) => ({
      repositoryId,
      branch:
        context.mode === "checkout"
          ? null
          : context.prompt.includes("fixture:invalid-branch")
            ? "bad..branch"
            : context.prompt.includes("fixture:duplicate-branch") ||
                (context.prompt.includes("fixture:partial-rollback") && index > 0)
              ? "main"
              : "fixture/" + randomUUID().slice(0, 8),
    }));

    result("", { name: "Fixture conversation", repositories });

    return;
  }

  startMessage();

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

  // A child run delegated by Chef: a short wait keeps it active for concurrency checks.
  if (prompt.includes("Delegated task:\n")) {
    // A working child that never finishes on its own: it streams, then holds a descendant in its
    // own process group that ignores SIGTERM and SIGHUP, as a stuck tool would.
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

    // A child whose CLI crashes (non-zero exit, no result) as soon as the test signals the stop.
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

    // A child that streams in phases, each released by the test's sentinel file
    // (`$CHEF_FIXTURE_GATE.<phase>`), never by elapsed time: it outlives a closed window.
    if (prompt.includes("fixture:child-gated")) {
      const released = async (phase) => {
        for (;;) {
          try {
            return await access(`${process.env.CHEF_FIXTURE_GATE}.${phase}`);
          } catch {
            await pause(20);
          }
        }
      };

      startMessage();
      delta("before-close ");
      await released("closed");
      delta("while-closed ");
      await released("reopened");
      delta("after-reopen ");
      await complete("gated-done");

      return;
    }

    if (prompt.includes("fixture:child-wait")) await pause(2500);
    await complete("Child result for " + prompt.split("Delegated task:\n")[1]);

    return;
  }

  // Delegations requested through Chef's MCP tool, each approved first like a real tool call.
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

  if (prompt.includes("fixture:approval") || prompt.includes("fixture:questions")) {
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
    output({
      type: "control_response",
      response: {
        subtype: "success",
        request_id: message.request_id,
        response: {
          commands: [],
          output_style: "default",
          available_output_styles: ["default"],
          models: [],
          account: {},
        },
      },
    });
  } else if (message.type === "user") await user(message);
  else if (message.type === "control_response") {
    const requestId = message.response.request_id;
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
