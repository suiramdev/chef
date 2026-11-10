import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, type Database } from "@chef/database";
import { Effect } from "effect";

import { attempt, runPromise } from "../../src/shared/errors";

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

async function exercise(database: Database) {
  const projectId = await database.createProject("Kitchen", []);
  const draftId = await database.createDraft({
    projectId,
    title: "Pantry",
    body: "# Pantry\n\n- [ ] Restock salt",
  });

  assert.ok(draftId);

  const updatedAt = async () =>
    (await database.snapshot()).drafts.find((draft) => draft.id === draftId)?.updatedAt ?? "";

  const save = async (title: string, body: string) => {
    await tick();

    assert.equal(await database.updateDraft(draftId, { title, body }), true);

    return updatedAt();
  };

  const created = await updatedAt();

  assert.equal(await save("Pantry", "# Pantry\n\n- [ ] Restock salt"), created);
  assert.equal(await save("  Pantry ", "# Pantry\n\n- [ ] Restock salt"), created);

  const edited = await save("Pantry", "# Pantry\n\n- [x] Restock salt");

  assert.ok(edited > created);
  assert.ok((await save("Spice rack", "# Pantry\n\n- [x] Restock salt")) > edited);
  assert.equal(await database.updateDraft(randomUUID(), { title: "Gone", body: "" }), false);
}

await runPromise(
  Effect.acquireUseRelease(
    attempt(() => mkdtemp(path.join(tmpdir(), "chef-draft-storage-"))),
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

process.stdout.write("Saving an unchanged draft keeps its edit time.\n");
