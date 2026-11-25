import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, type Database } from "@chef/database";
import { Effect } from "effect";

import { botManager } from "../../src/agents/agent-manager";
import { Bots } from "../../src/agents/bots";
import { attempt, runPromise } from "../../src/shared/errors";

async function exercise(database: Database) {
  let changes = 0;
  const manager = botManager(new Bots(database), async () => {
    changes += 1;
  });

  const active = () => database.bots();

  assert.deepEqual(await manager.list(), { text: "Chef has no agents yet.", isError: false });

  const created = await manager.create({ name: " Sommelier ", title: "Wine pairing" });

  assert.equal(created.isError, false, created.text);
  assert.equal(changes, 1);

  const [sommelier] = await active();

  assert.ok(sommelier);
  assert.deepEqual(
    {
      name: sommelier.name,
      title: sommelier.title,
      description: sommelier.description,
      instructions: sommelier.instructions,
      harnessId: sommelier.harnessId,
      model: sommelier.model,
      effort: sommelier.effort,
      approvalMode: sommelier.approvalMode,
      availability: sommelier.availability,
      skills: sommelier.skills,
      mcpServers: sommelier.mcpServers,
    },
    {
      name: "Sommelier",
      title: "Wine pairing",
      description: "",
      instructions: "",
      harnessId: "pi",
      model: null,
      effort: null,
      approvalMode: "auto",
      availability: { type: "everywhere" },
      skills: { type: "all" },
      mcpServers: [],
    },
  );

  assert.deepEqual(await manager.create({ name: "sommelier", title: "Twin" }), {
    text: "Another agent already uses this name. Pick a different name.",
    isError: true,
  });

  assert.deepEqual(await manager.create({ name: "pi", title: "Impostor" }), {
    text: "Pi is Chef's default agent. Pick another name.",
    isError: true,
  });

  assert.equal((await manager.update("Pi", { title: "Boss" })).isError, true);
  assert.equal(changes, 1);

  assert.deepEqual(await manager.update("Ghost", { title: "Boo" }), {
    text: "There is no agent named Ghost. The agents are: Sommelier.",
    isError: true,
  });

  assert.deepEqual(
    await manager.update("SOMMELIER", {
      name: "Cellar",
      effort: "high",
      approvalMode: "ask",
      skills: { type: "selected", names: ["manage-agents"] },
    }),
    { text: "Updated Sommelier: name, effort, approvalMode, skills.", isError: false },
  );

  assert.equal(changes, 2);

  const [cellar] = await active();

  assert.ok(cellar);
  assert.equal(cellar.id, sommelier.id);
  assert.equal(cellar.name, "Cellar");
  assert.equal(cellar.effort, "high");
  assert.equal(cellar.approvalMode, "ask");
  assert.deepEqual(cellar.skills, { type: "selected", names: ["manage-agents"] });
  assert.equal(cellar.title, "Wine pairing");

  const listed = await manager.list();

  assert.equal(listed.isError, false);
  assert.deepEqual(JSON.parse(listed.text), [
    {
      name: "Cellar",
      title: "Wine pairing",
      description: "",
      instructions: "",
      model: null,
      effort: "high",
      approvalMode: "ask",
      availability: { type: "everywhere" },
      skills: { type: "selected", names: ["manage-agents"] },
      mcpServers: [],
    },
  ]);

  assert.deepEqual(await manager.remove("cellar"), { text: "Deleted Cellar.", isError: false });
  assert.equal(changes, 3);
  assert.deepEqual(await active(), []);
  assert.equal((await manager.remove("Cellar")).isError, true);

  // SAFETY: a deleted agent's name is free again, as it is in Settings.
  assert.equal((await manager.create({ name: "Cellar", title: "Wine cellar" })).isError, false);
}

await runPromise(
  Effect.acquireUseRelease(
    attempt(() => mkdtemp(path.join(tmpdir(), "chef-agent-manager-"))),
    (directory) =>
      Effect.acquireUseRelease(
        attempt(() => openDatabase(path.join(directory, "chef.sqlite"))),
        (database) => attempt(() => exercise(database)),
        (database) => attempt(() => database.close()).pipe(Effect.orDie),
      ),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);

process.stdout.write("Agents create, edit and delete agents through Bots.\n");
