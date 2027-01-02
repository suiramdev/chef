import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { text } from "node:stream/consumers";
import { promisify } from "node:util";

import type { Response } from "@chef/protocol";
import { Effect, Schema } from "effect";

import { type DaemonClient, type Sent, withDaemon } from "./daemon-client";

const execute = promisify(execFile);
const shortPath = ["/usr/bin", "/bin", "/usr/sbin", "/sbin"];
const agentRequest = "report the tools you can run";
const agentPrompt = `@pantry ${agentRequest}.`;

const agentCommand =
  'printf "%s\\n" "$PATH" "$(command -v gh)" "$(command -v glab)" "$(command -v npm)"';

const Content = Schema.Union([
  Schema.String,
  Schema.Array(Schema.Struct({ text: Schema.optional(Schema.String) })),
]);

const decodeChat = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      messages: Schema.Array(
        Schema.Struct({
          role: Schema.String,
          content: Schema.optional(Schema.NullOr(Content)),
        }),
      ),
    }),
  ),
);

const Address = Schema.Struct({ port: Schema.Int });

const contentText = (content: typeof Content.Type | null | undefined): string =>
  Array.isArray(content) ? content.map((part) => part.text ?? "").join("") : String(content ?? "");

const script = (directory: string, name: string, body: string) =>
  writeFile(path.join(directory, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });

async function startModel() {
  let report = Promise.withResolvers<ReadonlyArray<string>>();

  const server = createServer(async (incoming, response) => {
    const { messages } = decodeChat(await text(incoming));
    const last = messages.at(-1);
    const asked = contentText(last?.content);

    if (last?.role === "tool") report.resolve(asked.split("\n"));

    const runsTools =
      last?.role === "user" &&
      asked.includes(agentRequest) &&
      !messages.some((message) => contentText(message.content).includes("CHEF_TITLE_REQUEST"));

    const delta = runsTools
      ? {
          tool_calls: [
            {
              index: 0,
              id: "report",
              type: "function",
              function: { name: "bash", arguments: JSON.stringify({ command: agentCommand }) },
            },
          ],
        }
      : { content: "Done." };

    const chunks = [
      { delta: { role: "assistant", ...delta }, finish_reason: null },
      { delta: {}, finish_reason: runsTools ? "tool_calls" : "stop" },
    ].map((choice) =>
      JSON.stringify({
        id: "reply",
        object: "chat.completion.chunk",
        created: 0,
        model: "m1",
        choices: [{ index: 0, ...choice }],
      }),
    );

    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end([...chunks, "[DONE]"].map((data) => `data: ${data}\n\n`).join(""));
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = Schema.decodeUnknownSync(Address)(server.address());

  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    nextReport: () => {
      report = Promise.withResolvers<ReadonlyArray<string>>();

      return report.promise;
    },
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

const send = <Type extends Response["type"]>(client: DaemonClient, command: Sent, type: Type) =>
  client.request(command).pipe(
    Effect.map((response) => {
      const isExpected = (candidate: Response): candidate is Extract<Response, { type: Type }> =>
        candidate.type === type;

      assert.ok(isExpected(response), JSON.stringify(response));

      return response;
    }),
  );

const probe = (
  directory: string,
  name: string,
  model: Awaited<ReturnType<typeof startModel>>,
  environment: NodeJS.ProcessEnv,
) =>
  Effect.gen(function* () {
    const dataDirectory = path.join(directory, name);
    const pi = path.join(dataDirectory, "pi");

    yield* Effect.promise(() => mkdir(pi, { recursive: true, mode: 0o700 }));
    yield* Effect.promise(() =>
      writeFile(
        path.join(pi, "models.json"),
        JSON.stringify({
          providers: {
            fixture: {
              name: "Fixture",
              baseUrl: model.baseUrl,
              api: "openai-completions",
              apiKey: "sk-fixture",
              models: [{ id: "m1", name: "M1", reasoning: false, input: ["text"] }],
            },
          },
        }),
      ),
    );

    return yield* withDaemon(
      dataDirectory,
      {
        HOME: path.join(directory, "home"),
        TMPDIR: directory,
        PATH: shortPath.join(path.delimiter),
        SHELL: "/bin/sh",
        CHEF_SECRET_STORE: "file",
        PI_OFFLINE: "1",
        ...environment,
      },
      (daemon) =>
        Effect.gen(function* () {
          const client = yield* daemon.unix();
          const { tools } = yield* send(client, { type: "tools" }, "tools");
          const cliState = (provider: "github" | "gitlab") =>
            send(client, { type: "forge-status", provider }, "forge-status").pipe(
              Effect.map(({ status }) => status.cli),
            );

          const github = yield* cliState("github");
          const gitlab = yield* cliState("gitlab");
          const install = yield* client.request({
            type: "install-pi-package",
            source: "npm:pi-shelf-kit",
          });

          const { projectId, snapshot } = yield* send(
            client,
            {
              type: "create-project",
              name: "Pantry",
              sources: [{ type: "local", path: path.join(directory, "pantry") }],
            },
            "project-created",
          );

          const agentAccountId = snapshot.agentAccounts[0]?.id;
          const repository = snapshot.projects[0]?.repositories[0];
          assert.ok(agentAccountId !== undefined && repository !== undefined);
          const report = model.nextReport();

          const { missionId } = yield* send(
            client,
            {
              type: "start-mission",
              projectId,
              agentAccountId,
              model: "fixture/m1",
              effort: null,
              approvalMode: "auto",
              mode: "checkout",
              prompt: agentPrompt,
              context: {
                mentions: [
                  { start: 0, end: 7, target: { type: "repository", repositoryId: repository.id } },
                ],
                attachmentIds: [],
              },
            },
            "mission-started",
          );

          const agent = yield* Effect.promise(() => report).pipe(Effect.timeout("30 seconds"));
          const { pullRequests } = yield* send(
            client,
            { type: "mission-pull-requests", missionId },
            "mission-pull-requests",
          );

          client.close();

          const [agentPath = "", ...agentTools] = agent;

          return {
            tools: new Map(tools.map((tool) => [tool.id, tool.status])),
            github,
            gitlab,
            install: install.type === "error" ? install.message : install.type,
            agentPath: agentPath.split(path.delimiter).slice(1),
            agentTools,
            pullRequest: pullRequests[0]?.result,
          };
        }),
    );
  });

await Effect.runPromise(
  Effect.acquireUseRelease(
    Effect.promise(async () => ({
      directory: await realpath(await mkdtemp(path.join(tmpdir(), "chef-short-path-"))),
      model: await startModel(),
    })),
    ({ directory, model }) =>
      Effect.gen(function* () {
        const installed = path.join(directory, "home", ".local", "bin");
        const npmLog = path.join(directory, "npm.log");
        const glabLog = path.join(directory, "glab.log");
        const checkout = path.join(directory, "pantry");

        yield* Effect.promise(async () => {
          await mkdir(installed, { recursive: true });
          await script(installed, "gh", `echo '{"hosts":{}}'`);
          await script(
            installed,
            "glab",
            `echo "$@" >> '${glabLog}'\ncase "$1" in api) echo '[]';; *) echo 'no GitLab instances have been authenticated';; esac`,
          );

          await script(installed, "npm", `echo "$@" >> '${npmLog}'`);

          await execute("git", ["init", "--initial-branch=main", checkout]);
          const git = (...args: string[]) => execute("git", ["-C", checkout, ...args]);
          await git("remote", "add", "origin", "https://gitlab.com/chef/pantry.git");
          await git(
            "-c",
            "user.name=Chef",
            "-c",
            "user.email=chef@example.invalid",
            "-c",
            "commit.gpgsign=false",
            "commit",
            "--allow-empty",
            "-m",
            "Initial",
          );
        });

        const completed = yield* probe(directory, "completed", model, {
          SHELL: "/usr/bin/false",
        });

        assert.equal(completed.tools.get("gh"), "installed");
        assert.equal(completed.tools.get("glab"), "installed");
        assert.equal(completed.github, "installed", "the GitHub sign-in agrees with Settings");
        assert.equal(completed.gitlab, "installed", "the GitLab sign-in agrees with Settings");
        assert.doesNotMatch(completed.install, /isn't available on the PATH/);
        assert.match(yield* Effect.promise(() => readFile(npmLog, "utf8")), /pi-shelf-kit/);
        assert.match(yield* Effect.promise(() => readFile(glabLog, "utf8")), /^api .*pantry/m);
        assert.ok(
          completed.pullRequest?.status !== "unavailable" ||
            completed.pullRequest.reason !== "missing-cli",
          JSON.stringify(completed.pullRequest),
        );

        assert.deepEqual(completed.agentPath.slice(0, shortPath.length), shortPath);
        assert.ok(completed.agentPath.includes("/opt/homebrew/bin"));
        assert.notEqual(completed.agentTools[0], "", "an agent's command finds gh");
        assert.equal(completed.agentTools[1], path.join(installed, "glab"));
        assert.equal(completed.agentTools[2], path.join(installed, "npm"));

        const managed = path.join(directory, "managed");
        const node = path.join(managed, "node-versions", "v24", "bin");
        const link = path.join(managed, "fnm_multishells", "1_1");

        yield* Effect.promise(async () => {
          await mkdir(node, { recursive: true });
          await mkdir(path.dirname(link), { recursive: true });
          await symlink(path.dirname(node), link);
          await script(node, "npm", `echo managed "$@" >> '${npmLog}'`);
          await writeFile(
            path.join(managed, ".profile"),
            `echo Welcome back\ncase $- in *i*) export PATH="${link}/bin:$PATH";; esac\n`,
          );
        });

        const versioned = yield* probe(directory, "versioned", model, { HOME: managed });

        assert.doesNotMatch(versioned.install, /isn't available on the PATH/);
        assert.match(
          yield* Effect.promise(() => readFile(npmLog, "utf8")),
          /^managed .*pi-shelf-kit/m,
        );

        assert.deepEqual(versioned.agentPath.slice(0, shortPath.length), shortPath);
        assert.equal(versioned.agentTools[2], path.join(node, "npm"));

        const limited = yield* probe(directory, "limited", model, { CHEF_TOOLS_PATH_ONLY: "1" });

        assert.equal(limited.tools.get("glab"), "missing");
        assert.equal(limited.gitlab, "missing");
        assert.ok(
          limited.pullRequest?.status === "unavailable" &&
            limited.pullRequest.reason === "missing-cli",
          JSON.stringify(limited.pullRequest),
        );

        assert.deepEqual(limited.agentPath, shortPath);
        assert.equal(limited.agentTools[1], "");
      }),
    ({ directory, model }) =>
      Effect.promise(async () => {
        model.close();
        await rm(directory, { recursive: true, force: true });
      }),
  ),
);
