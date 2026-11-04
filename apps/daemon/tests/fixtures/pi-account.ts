import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { access, mkdir, mkdtemp, readFile, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { openDatabase } from "@chef/database";
import type { ConversationEvent } from "@chef/domain";
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
  getSystemMessageText,
  type FauxResponseStep,
} from "@earendil-works/pi-ai";
import { Effect, Schema } from "effect";

import { AgentAccountManager } from "../../src/agent-accounts";
import { ConversationManager } from "../../src/conversations";
import { PiRuntime } from "../../src/engines/pi/PiRuntime";
import { attempt, runPromise } from "../../src/errors";
import { inspectRepository } from "../../src/projects";
import { SecretStore } from "../../src/secrets";

const execute = promisify(execFile);

// SAFETY: the bundle runs from a temp directory whose node_modules links the repository's, so this is the installed SDK's own manifest.
const { version: sdkVersion } = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ version: Schema.String })),
)(
  await readFile(
    new URL("./node_modules/@earendil-works/pi-coding-agent/package.json", import.meta.url),
    "utf8",
  ),
);

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-pi-account-")))),
    (directory) =>
      attempt(async () => {
        // SAFETY: provider keys in the developer's environment would give Pi real models; only the faux provider may answer here.
        for (const key of Object.keys(process.env))
          if (/^(ANTHROPIC_|GIT_|PI_|AWS_|GOOGLE_|AZURE_)|API_KEY|TOKEN/i.test(key))
            delete process.env[key];

        const gitExecutable = (await execute("which", ["git"])).stdout.trim();
        const bin = path.join(directory, "bin");

        await mkdir(bin);
        await symlink(gitExecutable, path.join(bin, "git"));

        Object.assign(process.env, {
          HOME: directory,
          PATH: bin,
          GIT_CONFIG_GLOBAL: path.join(directory, "gitconfig"),
          GIT_CONFIG_NOSYSTEM: "1",
        });

        await assert.rejects(execute("pi", ["--version"]), { code: "ENOENT" });

        const checkout = path.join(directory, "pantry");
        await mkdir(checkout);
        const git = (...args: string[]) => execute("git", ["-C", checkout, ...args]);

        await git("init", "--initial-branch=main");
        await git(
          "-c",
          "user.name=Chef",
          "-c",
          "user.email=chef@example.invalid",
          "commit",
          "--allow-empty",
          "-m",
          "Initial",
        );

        const repository = await inspectRepository(checkout);
        const dataDirectory = path.join(directory, "data");
        await mkdir(dataDirectory, { mode: 0o700 });
        const filename = path.join(directory, "chef.sqlite");

        const database = await openDatabase(filename);

        await runPromise(
          attempt(async () => {
            const faux = fauxProvider({
              provider: "faux",
              models: [{ id: "m1", name: "Faux One", reasoning: true }, { id: "m2" }],
            });

            const piRuntime = (nativeProviders: (typeof faux.provider)[]) =>
              new PiRuntime({
                dataDirectory,
                database,
                secrets: new SecretStore({
                  directory: dataDirectory,
                  backend: "file",
                  hasSealedSecrets: () => database.hasSealedSecrets(),
                }),
                nativeProviders,
              });

            const accounts = new AgentAccountManager(
              database,
              dataDirectory,
              piRuntime([faux.provider]),
            );

            const account = (await database.snapshot()).agentAccounts.find(
              (item) => item.harnessId === "pi",
            );

            assert.ok(account, "a fresh database holds the Pi account");
            const agentAccountId = account.id;

            const signal = new AbortController().signal;
            const status = await accounts.status(agentAccountId);

            assert.equal(status.available, true);
            assert.equal(status.authentication, "ready");
            assert.equal(status.authKind, "other");
            assert.equal(status.version, sdkVersion);
            assert.match(
              status.message ?? "",
              /^Pi can use faux\. Each provider bills its own usage\.$/i,
            );

            const unconfigured = await new AgentAccountManager(
              database,
              dataDirectory,
              piRuntime([]),
            ).status(agentAccountId);

            assert.equal(unconfigured.available, true);
            assert.equal(unconfigured.authentication, "required");
            assert.match(
              unconfigured.message ?? "",
              /^Pi has no model provider yet\. Add an API key or sign in to one in Settings › Provider\.$/,
            );

            const models = await accounts.models(agentAccountId, signal);

            assert.equal(models.status, "available");
            assert.deepEqual(
              models.models.map((model) => model.id),
              ["faux/m1", "faux/m2"],
            );

            const events: ConversationEvent[] = [];
            const failures: unknown[] = [];
            let wake: (() => void) | undefined;
            const conversations = new ConversationManager(database, dataDirectory, accounts, {
              publish: (event) => {
                events.push(event);
                wake?.();
              },
              snapshotChanged: async () => undefined,
              reportError: (cause) => failures.push(cause),
            });

            const projectId = await database.createProject("Pantry", [repository]);
            const command = {
              type: "start-conversation" as const,
              projectId,
              agentAccountId,
              model: "faux/m1",
              effort: null,
              approvalMode: "ask" as const,
              mode: "checkout" as const,
              prompt: "Say hi.",
              context: { mentions: [], attachmentIds: [] },
            };

            // SAFETY: the title request and the reply run concurrently, so each answer is chosen by what was asked, not by arrival order.
            const reply: FauxResponseStep = (context) =>
              context.messages.some(
                (message) =>
                  message.role === "system" &&
                  getSystemMessageText(message).includes("You name software conversations"),
              )
                ? fauxAssistantMessage(
                    [
                      fauxToolCall("submit_result", {
                        title: "Pantry greeting",
                        branch: "pantry-greeting",
                      }),
                    ],
                    { stopReason: "toolUse" },
                  )
                : fauxAssistantMessage("Hi from Pi.");

            faux.setResponses([reply, reply]);

            const thread = await conversations.start(command);

            for (;;) {
              const ended = events.find(
                (event) =>
                  event.type === "run-status" &&
                  event.threadId === thread.id &&
                  ["completed", "failed", "cancelled", "interrupted"].includes(event.status),
              );

              if (ended?.type === "run-status") {
                assert.equal(ended.status, "completed", ended.message ?? undefined);

                break;
              }

              await new Promise<void>((resolve) => {
                wake = resolve;
              });
            }

            assert.equal(
              events
                .flatMap((event) =>
                  event.type === "message-delta" && event.threadId === thread.id
                    ? [event.text]
                    : [],
                )
                .at(-1),
              "Hi from Pi.",
            );

            assert.deepEqual(failures, []);
            assert.equal(
              (await database.snapshot()).threads.find((item) => item.id === thread.id)?.name,
              "Pantry greeting",
            );

            // SAFETY: Pi keeps its sessions under Chef's data directory, never in the user's ~/.pi.
            await assert.rejects(access(path.join(directory, ".pi")), { code: "ENOENT" });

            await accounts.setEnabled(agentAccountId, false);
            const beforeDisabledStart = await database.snapshot();

            await assert.rejects(conversations.start(command), /disabled/i);
            assert.deepEqual(await database.snapshot(), beforeDisabledStart);

            console.log(
              JSON.stringify({
                status: status.authentication,
                version: status.version,
                models: models.models.length,
                reply: "Hi from Pi.",
              }),
            );
          }).pipe(Effect.ensuring(attempt(() => database.close()).pipe(Effect.orDie))),
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
