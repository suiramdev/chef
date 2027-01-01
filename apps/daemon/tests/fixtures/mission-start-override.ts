import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import { Effect } from "effect";

import { Bots } from "../../src/agents/bots";
import { DaemonParts } from "../../src/plugins/daemon-parts";
import { attempt, runPromise } from "../../src/shared/errors";
import { SecretStore } from "../../src/shared/secrets";
import {
  act,
  createPantry,
  fakeModel,
  isolate,
  agentAccounts,
  reply,
  said,
  scriptedAgent,
  Threads,
} from "../controlled-agent";
import { contentText, toolCall, type ModelContext, type ModelStep } from "../fake-agent/model";
import { starterAgents } from "./starter-agents";

const seasoning = `
import { definePlugin } from "@usechef/plugin-sdk/daemon";

export default definePlugin((chef) => {
  chef.operation("mission.start", (next, mission) => {
    if (mission.prompt.includes("burn")) throw new Error("Nothing burns here");
    return next({ ...mission, prompt: mission.prompt + " Asked by a " + mission.startedBy.type + "." });
  });
  chef.operation("message.send", async (next, message) => {
    if (message.text.includes("burn")) throw new Error("No message about burning");
    const missions = await chef.missions();
    const reached = missions.find(({ id }) => id === message.to.missionId)?.name;
    const known = missions.some(({ id }) => id === message.sentBy.missionId);
    await next({ ...message, sentBy: { type: "user" }, text: message.text + " From an " + message.sentBy.type + " in a mission: " + known + ", to " + typeof reached + "." });
  });
});
`;

const startedBy = (answer: { readonly text: string } | undefined): string =>
  JSON.parse(answer!.text).id;

const results = (context: ModelContext) =>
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
        const agent = scriptedAgent();
        const { accounts, agentAccountId } = await agentAccounts(database, dataDirectory, agent);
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
          snapshot: async () => ({ ...(await database.snapshot()), activity: [] }),
        });

        await parts.sync([{ id: "seasoning", name: "Seasoning", file, digest: "1" }]);
        assert.equal(parts.state("seasoning").problem, null);

        const bots = new Bots(database);

        await bots.seed(starterAgents());
        const ownerBotId = (await bots.list()).find(({ name }) => name === "Dev")!.id;
        let answers: ReadonlyArray<{ text: string; isError: boolean }> = [];

        const calls = [
          () => ["create_mission", { prompt: "Please burn the toast." }],
          () => ["create_mission", { prompt: "Boil the eggs." }],
          () => ["message_agent", { agent: "Reviewer", message: "Shall we burn it?" }],
          () => ["message_mission", { mission: startedBy(answers[1]), message: "Let it burn." }],
          () => ["message_mission", { mission: startedBy(answers[1]), message: "Add salt." }],
        ] as const;

        const step: ModelStep = (context) => {
          if (!context.messages.some((message) => said(message).includes("Plan breakfast.")))
            return reply("On it.");

          answers = results(context);
          const call = calls[answers.length];

          if (!call) return reply("Planned.");
          const [name, input] = call();

          return act(toolCall(name, input, { id: `call-${answers.length}` }));
        };

        agent.script(...Array.from({ length: 8 }, () => step));

        const parent = await threads.manager.start({
          type: "start-mission",
          projectId,
          agentAccountId,
          model: fakeModel,
          effort: "low",
          approvalMode: "auto",
          mode: "checkout",
          prompt: "Plan breakfast.",
          ownerBotId,
          context: { mentions: [], attachmentIds: [] },
        });

        await threads.completed(parent);

        const [burned, boiled, refused, alsoRefused, sent] = answers;

        assert.equal(burned?.isError, true);
        assert.match(burned?.text ?? "", /Seasoning stopped this: Nothing burns here/);
        assert.equal(boiled?.isError, false, boiled?.text);

        const child = { id: startedBy(boiled) };

        for (const answer of [refused, alsoRefused]) {
          assert.equal(answer?.isError, true);
          assert.match(answer?.text ?? "", /Seasoning stopped this: No message about burning/);
        }

        assert.equal(sent?.isError, false, sent?.text);
        await threads.settle(
          async () =>
            threads.userPrompts(child.id).length === 2 && threads.manager.activity().length === 0,
        );

        assert.deepEqual(threads.userPrompts(parent.id), ["Plan breakfast. Asked by a user."]);
        assert.deepEqual(threads.userPrompts(child.id), [
          "Boil the eggs. Asked by a mission.",
          "Add salt. From an agent in a mission: true, to string.",
        ]);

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
  "Overrides changed and stopped missions a user and an agent started, and an agent's messages.\n",
);
