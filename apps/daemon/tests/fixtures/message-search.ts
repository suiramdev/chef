import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, type Database, type ThreadRunContext } from "@chef/database";
import type { Mission } from "@chef/domain";
import Sqlite from "better-sqlite3";
import { Effect } from "effect";

import { attempt, runPromise } from "../../src/shared/errors";

const noContext: ThreadRunContext = { mentions: [], attachmentIds: [] };

const newMission = (agentAccountId: string, name: string, projectId: string | null): Mission => {
  const now = new Date().toISOString();

  return {
    id: randomUUID(),
    projectId,
    harnessId: "chef",
    agentAccountId,
    model: null,
    effort: null,
    effortAuto: false,
    approvalMode: "ask",
    name,
    mode: "checkout",
    workspaces: [],
    lastActivityAt: now,
    lastReadAt: now,
    archivedAt: null,
    parentMissionId: null,
    ownerBotId: null,
    startedFrom: null,
  };
};

const status = (
  database: Database,
  missionId: string | null,
  runId: string,
  state: "running" | "completed",
) =>
  database.appendThreadEvent({
    missionId,
    runId,
    type: "run-status",
    status: state,
    message: null,
  });

async function say(
  database: Database,
  missionId: string | null,
  runId: string,
  pieces: ReadonlyArray<string>,
) {
  const messageId = randomUUID();
  const common = { missionId, runId, messageId };

  await database.appendThreadEvent({ ...common, type: "message-start", role: "assistant" });

  for (const text of pieces)
    await database.appendThreadEvent({ ...common, type: "message-delta", text });

  return {
    messageId,
    end: () => database.appendThreadEvent({ ...common, type: "message-end" }),
  };
}

async function turn(
  database: Database,
  mission: Mission,
  prompt: string,
  answer: ReadonlyArray<string>,
  create = false,
) {
  const runId = randomUUID();
  const events = await database.beginThreadRun(mission, runId, prompt, create, noContext);
  const start = events.find((event) => event.type === "message-start");

  assert.ok(start?.type === "message-start");
  await status(database, mission.id, runId, "running");
  const reply = await say(database, mission.id, runId, answer);
  await reply.end();
  await status(database, mission.id, runId, "completed");

  return { prompt: start.messageId, reply: reply.messageId };
}

const found = async (database: Database, query: string) =>
  (await database.searchMessages(query)).messages.map((message) => message.messageId);

const exercise = (file: string) =>
  attempt(async () => {
    const database = await openDatabase(file);
    const account = (await database.snapshot()).agentAccounts.find(
      ({ harnessId }) => harnessId === "chef",
    )?.id;

    assert.ok(account);
    const projectId = await database.createProject("Pantry", []);
    const soup = newMission(account, "Soup", projectId);
    const first = await turn(
      database,
      soup,
      "Compare the Résumé of each saffron supplier",
      ["Pick the **carda", "mom** one,\nit keeps bet", "ter."],
      true,
    );

    assert.deepEqual(await found(database, "saffron"), [first.prompt]);
    assert.deepEqual(await found(database, "cardamom"), [first.reply], "a split word is whole");
    assert.deepEqual(await found(database, "BETTER cardam"), [first.reply]);
    assert.deepEqual(await found(database, "cardam better"), [], "only the last word is partial");
    assert.deepEqual(await found(database, "cardamom saffron"), [], "one message has every word");
    assert.deepEqual(await found(database, "resume"), [first.prompt]);
    assert.deepEqual(await found(database, "re\u0301sume\u0301"), [first.prompt]);
    assert.deepEqual(await found(database, "one, it"), [first.reply]);

    for (const query of ['"', "***", "-:^()", 'saffron" OR "', "NEAR(", "text:saffron", "\0", ""])
      await found(database, query);

    assert.deepEqual(await found(database, "(saffron)*"), [first.prompt]);
    assert.deepEqual(await found(database, "saffron OR nothing"), []);

    const [match] = (await database.searchMessages("cardamom")).messages;

    assert.ok(match);
    assert.equal(match.missionId, soup.id);
    assert.equal(match.name, "Soup");
    assert.equal(match.projectName, "Pantry");
    assert.equal(match.archived, false);
    assert.equal(match.author.type, "assistant");
    assert.deepEqual(match.excerpt, [
      { text: "Pick the **", match: false },
      { text: "cardamom", match: true },
      { text: "** one, it keeps better.", match: false },
    ]);

    const runId = randomUUID();
    await database.beginThreadRun(soup, runId, "Taste it", false, noContext);
    await status(database, soup.id, runId, "running");
    await database.appendThreadEvent({
      missionId: soup.id,
      runId,
      type: "thinking-delta",
      text: "turmeric",
    });

    await database.appendThreadEvent({
      missionId: soup.id,
      runId,
      type: "tool-activity",
      callId: "call",
      toolName: "read",
      status: "completed",
      operation: {},
      input: "turmeric",
      output: "turmeric",
    });

    const childRun = async (kind: "reply" | "subagent", text: string) => {
      const child = randomUUID();

      await database.beginChildRun(soup.id, runId, child, "Help", [], { kind });
      const said = await say(database, soup.id, child, [text]);
      await said.end();
      await status(database, soup.id, child, "completed");

      return said.messageId;
    };

    await childRun("subagent", "turmeric");
    const colleague = await childRun("reply", "fennel");
    const open = await say(database, soup.id, runId, ["juni", "per"]);

    assert.deepEqual(await found(database, "turmeric"), []);
    assert.deepEqual(await found(database, "fennel"), [colleague]);
    assert.deepEqual(await found(database, "juniper"), [], "an unfinished message waits");

    await database.interruptThreadRuns();

    assert.deepEqual(await found(database, "juniper"), [open.messageId]);

    const second = await turn(database, soup, "Add nutmeg", ["Nutmeg added."]);

    assert.equal((await found(database, "nutmeg")).length, 2);

    await database.rewindThread(soup.id, second.prompt);
    assert.deepEqual(await found(database, "nutmeg"), []);

    const stew = newMission(account, "Stew", null);
    const old = await turn(database, stew, "Use paprika", ["Paprika it is."], true);

    await database.setMissionArchived(stew.id, true);
    const archived = (await database.searchMessages("paprika")).messages;

    assert.deepEqual(
      new Set(archived.map((message) => message.messageId)),
      new Set(Object.values(old)),
    );

    assert.ok(archived.every((message) => message.archived && message.projectName === null));

    const chef = await database.createBot({
      id: randomUUID(),
      name: "Sous",
      title: "Sous-chef",
      description: "",
      instructions: "",
      image: null,
      avatar: null,
      harnessId: "chef",
      agentAccountId: account,
      model: null,
      effort: null,
      approvalMode: "auto",
      skills: { type: "all" },
      mcpServers: [],
      availability: { type: "everywhere" },
      createdAt: new Date().toISOString(),
      archivedAt: null,
    });

    const chat = await database.openAgentChat(chef.id);

    assert.ok(chat);

    await database.beginChatRun(chat, randomUUID(), "Order vanilla", noContext);
    const [vanilla] = (await database.searchMessages("vanilla")).messages;

    assert.deepEqual([vanilla?.missionId, vanilla?.botId, vanilla?.name], [null, chef.id, "Sous"]);
    assert.deepEqual((await database.searchMessages("vanilla", true)).messages, []);

    const queries = [
      "saffron",
      "cardamom",
      "fennel",
      "juniper",
      "turmeric",
      "nutmeg",
      "paprika",
      "vanilla",
    ];

    const results = async (from: Database) =>
      Promise.all(queries.map(async (query) => new Set(await found(from, query))));

    const before = await results(database);

    await database.close();

    const direct = new Sqlite(file);

    direct.exec("DROP TABLE message_search; DROP TABLE message_texts; DROP TABLE message_backlog;");
    direct.close();

    const updated = await openDatabase(file);

    assert.equal((await updated.searchMessages("saffron")).indexing, true);

    while (await updated.indexStoredMessages());

    assert.equal((await updated.searchMessages("saffron")).indexing, false);
    assert.deepEqual(await results(updated), before, "an update finds the same messages");

    await updated.deleteMissions([stew.id], "any");
    assert.deepEqual(await found(updated, "paprika"), []);

    await updated.deleteBot(chef.id);
    assert.deepEqual(await found(updated, "vanilla"), []);

    await updated.close();

    const stored = new Sqlite(file, { readonly: true });

    assert.equal(
      stored.prepare("SELECT 1 FROM message_texts WHERE text LIKE '%aprika%'").get(),
      undefined,
      "a deleted mission leaves no text behind",
    );

    stored.close();
  });

await runPromise(
  Effect.acquireUseRelease(
    attempt(() => mkdtemp(path.join(tmpdir(), "chef-message-search-"))),
    (directory) => exercise(path.join(directory, "chef.sqlite")),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);

console.log("message search: ok");
