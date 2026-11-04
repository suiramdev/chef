import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { delimiter } from "node:path";
import { promisify } from "node:util";

import { openDatabase, type Database } from "@chef/database";
import { type ThreadEvent, SealedSecret } from "@chef/domain";
import Sqlite from "better-sqlite3";
import { Effect, Schema } from "effect";

import { AgentAccountManager, snapshotAgentAccount } from "../../src/agent-accounts";
import { customAcpDriver } from "../../src/engines/acp/CustomAcpAgent";
import { attempt, runPromise } from "../../src/errors";
import { inspectRepository } from "../../src/projects";
import { ThreadManager } from "../../src/threads";

const execute = promisify(execFile);
const fakeAgent = process.argv[2]!;

const secret = "sk-live-custom-acp-0123456789";
// SAFETY: the agent above echoes its secret into a stored reply; the plaintext migration is checked on a value no run ever printed.
const legacySecret = "sk-legacy-custom-acp-9876543210";

type RunStatus = Extract<ThreadEvent, { type: "run-status" }>;

const terminal = ["completed", "failed", "cancelled", "interrupted"];

const StoredRows = Schema.Array(
  Schema.Struct({
    id: Schema.String,
    config: Schema.fromJsonString(
      Schema.Struct({ env: Schema.Record(Schema.String, Schema.String) }),
    ),
  }),
);

// SAFETY: reads what SQLite really keeps, past the database package's decoding.
function storedEnvironments(filename: string): Map<string, Record<string, string>> {
  const db = new Sqlite(filename, { readonly: true });
  const rows = Schema.decodeUnknownSync(StoredRows)(
    db
      .prepare(
        "SELECT id, engine_config AS config FROM agent_accounts WHERE harness_id = 'custom-acp'",
      )
      .all(),
  );

  db.close();

  return new Map(rows.map(({ id, config }) => [id, { ...config.env }]));
}

function writeEngineConfig(
  filename: string,
  id: string,
  config: { command: string; args: readonly string[]; env: Readonly<Record<string, string>> },
) {
  const db = new Sqlite(filename);

  db.prepare("UPDATE agent_accounts SET engine_config = ? WHERE id = ?").run(
    JSON.stringify(config),
    id,
  );

  db.close();
}

class Threads {
  readonly events: ThreadEvent[] = [];
  readonly errors: unknown[] = [];
  readonly manager: ThreadManager;
  private waiting: Array<() => void> = [];

  constructor(database: Database, dataDirectory: string, accounts: AgentAccountManager) {
    this.manager = new ThreadManager(database, dataDirectory, accounts, {
      publish: (event) => {
        this.events.push(event);

        for (const wake of this.waiting.splice(0)) wake();
      },
      snapshotChanged: async () => undefined,
      reportError: (cause) => this.errors.push(cause),
    });
  }

  async finished(missionId: string, runs: number): Promise<RunStatus> {
    for (;;) {
      const ended = this.events.filter(
        (event): event is RunStatus =>
          event.type === "run-status" &&
          event.missionId === missionId &&
          terminal.includes(event.status),
      );

      if (ended.length >= runs) return ended[runs - 1]!;
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }
  }

  replies(missionId: string): string[] {
    const assistant = new Set(
      this.events.flatMap((event) =>
        event.type === "message-start" &&
        event.missionId === missionId &&
        event.role === "assistant"
          ? [event.messageId]
          : [],
      ),
    );

    return this.events.flatMap((event) =>
      event.type === "message-delta" && assistant.has(event.messageId) ? [event.text] : [],
    );
  }
}

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-custom-acp-accounts-")))),
    (directory) =>
      attempt(async () => {
        for (const key of Object.keys(process.env))
          if (/^(ANTHROPIC_|CLAUDE_|GIT_|FAKE_ACP_)/i.test(key)) delete process.env[key];

        const bin = path.join(directory, "agents");
        await mkdir(bin);
        const gemini = path.join(bin, "gemini-acp");
        await copyFile(fakeAgent, gemini);
        await chmod(gemini, 0o700);

        Object.assign(process.env, {
          HOME: directory,
          PATH: [path.dirname(process.execPath), process.env.PATH].join(delimiter),
          GIT_CONFIG_GLOBAL: path.join(directory, "gitconfig"),
          GIT_CONFIG_NOSYSTEM: "1",
        });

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
            const accounts = new AgentAccountManager(database, dataDirectory);
            const projectId = await database.createProject("Pantry", [repository]);
            const definition = {
              command: gemini,
              args: ["acp"],
              env: {
                FAKE_ACP_NO_VERSION: "1",
                FAKE_ACP_SECRET: secret,
                FAKE_ACP_REPLY_ENV: "FAKE_ACP_SECRET",
              },
            };

            await assert.rejects(
              accounts.createCustom("Gemini", { ...definition, command: "  " }),
              /Enter the command/,
            );

            await assert.rejects(
              accounts.createCustom("Gemini", { ...definition, env: { "2FA": secret } }),
              (cause: Error) =>
                !cause.message.includes(secret) && /isn't a valid/.test(cause.message),
            );

            await assert.rejects(accounts.create("custom-acp", "Gemini"), /with its command/);

            const id = await accounts.createCustom("  Gemini ", definition);
            const broken = await accounts.createCustom("Broken", {
              ...definition,
              args: ["serve"],
            });

            await assert.rejects(accounts.createCustom("Gemini", definition), /already exists/);

            const customAgents = await database.customAcpAgents();
            const listed = (await database.snapshot()).agentAccounts
              .filter((account) => account.harnessId === "custom-acp")
              .map((account) => snapshotAgentAccount(account, customAgents));

            // SAFETY: the renderer gets the command, arguments and env names, never env values.
            assert.deepEqual(listed, [
              {
                id: broken,
                harnessId: "custom-acp",
                name: "Broken",
                enabled: true,
                configDirectory: null,
                capabilities: customAcpDriver.capabilities,
                customAgent: {
                  command: gemini,
                  args: ["serve"],
                  envKeys: ["FAKE_ACP_NO_VERSION", "FAKE_ACP_REPLY_ENV", "FAKE_ACP_SECRET"],
                },
              },
              {
                id,
                harnessId: "custom-acp",
                name: "Gemini",
                enabled: true,
                configDirectory: null,
                capabilities: customAcpDriver.capabilities,
                customAgent: {
                  command: gemini,
                  args: ["acp"],
                  envKeys: ["FAKE_ACP_NO_VERSION", "FAKE_ACP_REPLY_ENV", "FAKE_ACP_SECRET"],
                },
              },
            ]);

            assert.doesNotMatch(JSON.stringify(listed), new RegExp(secret));

            // SAFETY: SQLite keeps only sealed env values, never the secret itself.
            const sealedAtCreation = storedEnvironments(filename);

            assert.doesNotMatch(JSON.stringify([...sealedAtCreation]), new RegExp(secret));

            for (const env of sealedAtCreation.values())
              for (const value of Object.values(env))
                assert.ok(Schema.is(SealedSecret)(value), "every stored env value is sealed");

            const status = await accounts.status(id);

            assert.equal(status.available, true, status.message ?? undefined);
            assert.equal(status.version, "fake-acp 1.0.0");
            // SAFETY: this fake agent publishes no model list, so the session probe reports the sign-in as unverified, naming the agent by its own name.
            assert.equal(status.authentication, "unknown");
            assert.match(status.message ?? "", /^Gemini lists no models/);

            const brokenStatus = await accounts.status(broken);

            assert.equal(brokenStatus.available, false);
            assert.match(brokenStatus.message ?? "", /Broken didn't answer the ACP handshake/);

            const resolved = await accounts.resolve(id);

            assert.equal(resolved.executable, gemini);
            assert.deepEqual(resolved.launchArguments, ["acp"]);
            assert.equal(resolved.environment.FAKE_ACP_SECRET, secret);
            await assert.rejects(accounts.resolve(broken), /Broken didn't answer/);

            const threads = new Threads(database, dataDirectory, accounts);
            const request = {
              type: "start-mission",
              projectId,
              agentAccountId: id,
              model: null,
              effort: null,
              fastMode: false,
              approvalMode: "ask",
              mode: "checkout",
              context: { mentions: [], attachmentIds: [] },
            } as const;

            const mission = await threads.manager.start({
              ...request,
              prompt: "Who are you?",
            });

            const first = await threads.finished(mission.id, 1);

            assert.equal(first.status, "completed", first.message ?? undefined);
            // SAFETY: the agent deliberately prints its env var here, which proves Chef passed it.
            assert.deepEqual(threads.replies(mission.id), [`FAKE_ACP_SECRET=${secret}`]);
            assert.equal(
              (await database.snapshot()).missions.find((item) => item.id === mission.id)
                ?.harnessId,
              "custom-acp",
            );

            await assert.rejects(
              accounts.updateCustom(id, "Gemini", { ...definition, env: { NEW_KEY: null } }),
              /Enter a value for NEW_KEY/,
            );

            // SAFETY: null keeps a saved value the renderer never saw.
            await accounts.updateCustom(id, "Gemini CLI", {
              command: gemini,
              args: ["acp"],
              env: {
                FAKE_ACP_NO_VERSION: null,
                FAKE_ACP_SECRET: null,
                FAKE_ACP_LEAK_ON_PROMPT: "1",
              },
            });

            const sealedAfterUpdate = storedEnvironments(filename).get(id)!;

            assert.deepEqual(Object.keys(sealedAfterUpdate).toSorted(), [
              "FAKE_ACP_LEAK_ON_PROMPT",
              "FAKE_ACP_NO_VERSION",
              "FAKE_ACP_SECRET",
            ]);

            assert.equal(
              sealedAfterUpdate.FAKE_ACP_SECRET,
              sealedAtCreation.get(id)!.FAKE_ACP_SECRET,
              "a kept value stays sealed as saved",
            );

            assert.doesNotMatch(JSON.stringify(sealedAfterUpdate), new RegExp(secret));

            const updated = await accounts.resolve(id);

            assert.equal(updated.account.name, "Gemini CLI");
            assert.equal(updated.environment.FAKE_ACP_SECRET, secret);
            assert.equal(updated.environment.FAKE_ACP_NO_VERSION, "1");
            assert.equal(updated.environment.FAKE_ACP_LEAK_ON_PROMPT, "1");

            const leaking = await threads.manager.start({ ...request, prompt: "Crash" });
            const failed = await threads.finished(leaking.id, 1);

            assert.equal(failed.status, "failed");
            assert.match(failed.message ?? "", /dumping \[redacted\]/);

            const published = JSON.stringify(
              threads.events.filter((event) => event.missionId === leaking.id),
            );

            assert.doesNotMatch(published, new RegExp(secret));
            assert.doesNotMatch(String(threads.errors), new RegExp(secret));

            const stored = JSON.stringify((await database.threadReplay(leaking.id, 0)).events);

            assert.doesNotMatch(stored, new RegExp(secret));

            // SAFETY: a definition saved before encryption is sealed at the next start and keeps working.
            const legacy = await accounts.createCustom("Legacy", {
              command: gemini,
              args: ["acp"],
              env: {},
            });

            const legacyDefinition = {
              command: gemini,
              args: ["acp"],
              env: {
                FAKE_ACP_NO_VERSION: "1",
                FAKE_ACP_SECRET: legacySecret,
                FAKE_ACP_REPLY_ENV: "FAKE_ACP_SECRET",
              },
            };

            writeEngineConfig(filename, legacy, legacyDefinition);
            assert.equal((await database.customAcpAgents()).has(legacy), false);
            assert.match((await accounts.status(legacy)).message ?? "", /can't be read/);

            const restarted = new AgentAccountManager(database, dataDirectory);

            assert.equal(await restarted.sealPlaintextCustomAgents(), 1);
            assert.equal(await restarted.sealPlaintextCustomAgents(), 0);
            assert.doesNotMatch(
              JSON.stringify([...storedEnvironments(filename)]),
              new RegExp(legacySecret),
            );

            for (const file of [filename, `${filename}-wal`])
              assert.equal(
                (await readFile(file).catch(() => Buffer.alloc(0))).includes(legacySecret),
                false,
                `${path.basename(file)} keeps no plaintext secret after sealing`,
              );

            assert.equal((await restarted.status(legacy)).available, true);
            assert.equal(
              (await restarted.resolve(legacy)).environment.FAKE_ACP_SECRET,
              legacySecret,
            );

            // SAFETY: a sealed value is bound to its agent; copied into another agent it doesn't open, and the daemon reports it instead of failing.
            const legacySealed = storedEnvironments(filename).get(legacy)!;
            writeEngineConfig(filename, legacy, {
              ...legacyDefinition,
              env: { ...legacySealed, FAKE_ACP_SECRET: sealedAtCreation.get(id)!.FAKE_ACP_SECRET },
            });

            const swapped = await restarted.status(legacy);

            assert.equal(swapped.available, false);
            assert.match(swapped.message ?? "", /can't decrypt the saved value of FAKE_ACP_SECRET/);
            await assert.rejects(restarted.resolve(legacy), /can't decrypt/);

            await restarted.updateCustom(legacy, "Legacy", {
              command: gemini,
              args: ["acp"],
              env: {
                FAKE_ACP_NO_VERSION: null,
                FAKE_ACP_SECRET: legacySecret,
                FAKE_ACP_REPLY_ENV: null,
              },
            });

            assert.equal(
              (await restarted.resolve(legacy)).environment.FAKE_ACP_SECRET,
              legacySecret,
            );

            // SAFETY: without its key Chef reports the agent unavailable and generates no new key over the sealed values.
            const keyFile = path.join(dataDirectory, "secret.key");
            await rename(keyFile, `${keyFile}.away`);

            const keyless = new AgentAccountManager(database, dataDirectory);
            const locked = await keyless.status(id);

            assert.equal(locked.available, false);
            assert.match(locked.message ?? "", /can't reach the key/);
            await assert.rejects(
              keyless.createCustom("Another", { ...definition, args: ["serve"] }),
              /can't reach the key/,
            );

            assert.deepEqual(
              (await readdir(dataDirectory)).filter((name) => name.startsWith("secret.key")),
              ["secret.key.away"],
            );

            await rename(`${keyFile}.away`, keyFile);
            assert.equal((await keyless.status(id)).available, true);

            await accounts.remove(legacy);
            await assert.rejects(accounts.remove(id), /cannot be removed/);
            await accounts.remove(broken);
            assert.deepEqual([...(await database.customAcpAgents()).keys()], [id]);

            console.log(
              "Custom ACP agents validated, created, listed without env values, stored sealed, detected, run with their env, updated with kept secrets, migrated from plaintext, redacted on failure and removed.",
            );
          }).pipe(Effect.ensuring(Effect.promise(() => database.close()))),
        );
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);
