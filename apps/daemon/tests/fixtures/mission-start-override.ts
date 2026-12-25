import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import {
  contentText,
  fauxToolCall,
  type Context,
  type FauxResponseStep,
} from "@earendil-works/pi-ai";
import { Effect } from "effect";

import { DaemonParts } from "../../src/plugins/daemon-parts";
import { attempt, runPromise } from "../../src/shared/errors";
import { SecretStore } from "../../src/shared/secrets";
import {
  act,
  createPantry,
  fauxModel,
  isolate,
  piAccounts,
  reply,
  said,
  scriptedPi,
  Threads,
} from "../controlled-pi";

const seasoning = `
import { definePlugin } from "@chef/plugin-sdk/daemon";

export default definePlugin((chef) => {
  chef.operation("mission.start", (next, mission) => {
    if (mission.prompt.includes("burn")) throw new Error("Nothing burns here");
    return next({ ...mission, prompt: mission.prompt + " Asked by a " + mission.startedBy.type + "." });
  });
});
`;

const results = (context: Context) =>
  context.messages.flatMap((message) =>
    message.role === "toolResult"
      ? [{ text: contentText(message.content), isError: message.isError }]
      : [],
  );

await runPromise(
  Effect.acquireUseRelease(
    attempt(async () => realpath(await mkdtemp(path.join(tmpdir(), "chef-start-override-")))),
    (directory) =>
      attempt(async () => {
        await isolate(directory);

        const repository = await createPantry(directory);
        const dataDirectory = path.join(directory, "data");
        const file = path.join(directory, "seasoning.mjs");

        await mkdir(dataDirectory, { mode: 0o700 });
        await writeFile(file, seasoning);

        const database = await openDatabase(path.join(directory, "chef.sqlite"));
        const projectId = await database.createProject("Pantry", [repository]);
        const pi = scriptedPi();
        const { accounts, agentAccountId } = await piAccounts(database, dataDirectory, pi);
        const threads = new Threads(database, dataDirectory, accounts);
        const parts = new DaemonParts({
          dataDirectory,
          safeMode: false,
          database,
          secrets: new SecretStore({
            directory: dataDirectory,
            backend: "file",
            hasSealedSecrets: () => database.hasSealedSecrets(),
          }),
          emit: () => undefined,
          checkArguments: () => undefined,
        });

        await parts.sync([{ id: "seasoning", name: "Seasoning", file, digest: "1" }]);
        assert.equal(parts.state("seasoning").problem, null);

        const calls = ["Please burn the toast.", "Boil the eggs."];
        let answers: ReadonlyArray<{ text: string; isError: boolean }> = [];

        const step: FauxResponseStep = (context) => {
          if (!context.messages.some((message) => said(message).includes("Plan breakfast.")))
            return reply("On it.");

          answers = results(context);
          const prompt = calls[answers.length];

          return prompt === undefined
            ? reply("Planned.")
            : act(fauxToolCall("create_mission", { prompt }, { id: `call-${answers.length}` }));
        };

        pi.script(step, step, step, step);

        const parent = await threads.manager.start({
          type: "start-mission",
          projectId,
          agentAccountId,
          model: fauxModel,
          effort: "low",
          approvalMode: "auto",
          mode: "checkout",
          prompt: "Plan breakfast.",
          context: { mentions: [], attachmentIds: [] },
        });

        await threads.completed(parent);

        const [burned, boiled] = answers;

        assert.equal(burned?.isError, true);
        assert.match(burned?.text ?? "", /Seasoning stopped this: Nothing burns here/);
        assert.equal(boiled?.isError, false, boiled?.text);

        const child = { id: JSON.parse(boiled!.text).id };

        await threads.completed(child);

        assert.deepEqual(threads.userPrompts(parent.id), ["Plan breakfast. Asked by a user."]);
        assert.deepEqual(threads.userPrompts(child.id), ["Boil the eggs. Asked by a mission."]);
        assert.equal(
          (await database.snapshot()).missions.length,
          2,
          "the stopped one saved nothing",
        );

        await parts.close();
        await threads.manager.close();
        await database.close();
      }),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);

process.stdout.write(
  "One override of mission.start changed and stopped missions a user and an agent started.\n",
);
