import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { appendFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase } from "@chef/database";
import type { Bot, MarketplaceCatalog, MarketplaceInstall } from "@chef/domain";
import type { Command, Response } from "@chef/protocol";
import { Effect } from "effect";

import { type DaemonClient, withDaemon } from "./daemon-client";

const environment = { ...process.env };

delete environment.CHEF_DAEMON_MANAGED;

const catalogOf = (response: Response): MarketplaceCatalog => {
  assert.ok(response.type === "marketplace", JSON.stringify(response));

  return response.catalog;
};

const refused = (response: Response, message: RegExp) => {
  assert.ok(response.type === "error", JSON.stringify(response).slice(0, 400));
  assert.match(response.message, message);
};

const agentInstall = (catalog: MarketplaceCatalog, slug: string) =>
  catalog.installs.find(
    (item): item is Extract<MarketplaceInstall, { kind: "agent" }> =>
      item.kind === "agent" && item.slug === slug,
  );

const skillsInstall = (catalog: MarketplaceCatalog, slug: string) =>
  catalog.installs.find(
    (item): item is Exclude<MarketplaceInstall, { kind: "agent" }> =>
      item.kind !== "agent" && item.slug === slug,
  );

const marketplace = (client: DaemonClient, command: Command = { type: "marketplace" }) =>
  client.request(command).pipe(Effect.map(catalogOf));

const bots = (client: DaemonClient) =>
  client.request({ type: "list-bots" }).pipe(
    Effect.map((response) => {
      assert.ok(response.type === "bots");

      return response.bots;
    }),
  );

const named = (agents: ReadonlyArray<Bot>, name: string) => {
  const agent = agents.find((bot) => bot.name === name);

  assert.ok(agent, `${name} exists`);

  return agent;
};

const selected = (bot: Bot) => (bot.skills.type === "selected" ? bot.skills.names : []);

const setVersion = (dataDir: string, slug: string, version: string) =>
  Effect.promise(async () => {
    const database = await openDatabase(path.join(dataDir, "chef.sqlite"));

    for (const install of await database.marketplaceInstalls())
      if (install.slug === slug) await database.saveMarketplaceInstall({ ...install, version });

    await database.close();
  });

const freshInstall = (dataDir: string) =>
  Effect.gen(function* () {
    const skillsDirectory = path.join(dataDir, "marketplace-skills");
    const userSkills = path.join(dataDir, "skills", ".agents", "skills");

    yield* withDaemon(dataDir, environment, (daemon) =>
      Effect.gen(function* () {
        const client = yield* daemon.unix();
        const first = yield* marketplace(client);
        const pack = first.packs.find((entry) => entry.slug === "pstack");

        assert.equal(pack?.skills.length, 60, "the pack lists every skill it brings");
        assert.equal(skillsInstall(first, "pstack")?.skills.length, 60, "pstack comes installed");
        assert.deepEqual(agentInstall(first, "dr-eggbot")?.edited, []);
        assert.equal(skillsInstall(first, "frontend-design"), undefined);

        const recruiter = named(yield* bots(client), "Recruiter");

        assert.ok(selected(recruiter).includes("agent-designer"));
        assert.ok(selected(recruiter).includes("pstack-how"));

        const listed = yield* client.request({ type: "list-skills" });

        assert.ok(listed.type === "skills");
        assert.ok(
          listed.skills.some((skill) => skill.name === "pstack-poteto-mode"),
          "the composer offers the pack's skills",
        );

        const installed = yield* marketplace(client, {
          type: "install-marketplace-entry",
          kind: "skill",
          slug: "frontend-design",
        });

        assert.deepEqual(skillsInstall(installed, "frontend-design")?.edited, []);

        refused(
          yield* client.request({
            type: "install-marketplace-entry",
            kind: "skill",
            slug: "frontend-design",
          }),
          /already installed/,
        );

        const file = yield* client.request({
          type: "read-marketplace-file",
          slug: "frontend-design",
          path: "SKILL.md",
        });

        assert.ok(file.type === "marketplace-file" && file.content.includes("frontend-design"));

        refused(
          yield* client.request({
            type: "read-marketplace-file",
            slug: "frontend-design",
            path: "../../catalog.json",
          }),
          /no file named/,
        );

        yield* client.request({
          type: "update-bot",
          botId: recruiter.id,
          name: "Dr. Eggbot",
          instructions: "only build agents that cook.",
        });
      }),
    );

    yield* Effect.promise(() =>
      appendFile(
        path.join(skillsDirectory, "frontend-design", "frontend-design", "SKILL.md"),
        "\nPrefer green.\n",
      ),
    );

    yield* setVersion(dataDir, "dr-eggbot", "1.9.0");
    yield* setVersion(dataDir, "frontend-design", "0.9.0");

    yield* withDaemon(dataDir, environment, (daemon) =>
      Effect.gen(function* () {
        const client = yield* daemon.unix();
        const stale = yield* marketplace(client);

        assert.equal(agentInstall(stale, "dr-eggbot")?.version, "1.9.0", "nothing updates alone");
        assert.deepEqual(agentInstall(stale, "dr-eggbot")?.edited, ["instructions"]);
        assert.deepEqual(skillsInstall(stale, "frontend-design")?.edited, ["frontend-design"]);

        const kept = yield* marketplace(client, {
          type: "update-marketplace-entry",
          kind: "agent",
          slug: "dr-eggbot",
          edits: "keep",
        });

        assert.equal(agentInstall(kept, "dr-eggbot")?.version, "2.1.0");
        assert.equal(
          named(yield* bots(client), "Recruiter").instructions,
          "only build agents that cook.",
          "an update renames the agent and keeps my instructions",
        );

        const replaced = yield* marketplace(client, {
          type: "update-marketplace-entry",
          kind: "agent",
          slug: "dr-eggbot",
          edits: "replace",
        });

        assert.deepEqual(agentInstall(replaced, "dr-eggbot")?.edited, []);

        yield* marketplace(client, {
          type: "update-marketplace-entry",
          kind: "skill",
          slug: "frontend-design",
          edits: "keep",
        });

        const copy = yield* Effect.promise(() =>
          readFile(path.join(userSkills, "frontend-design-edited", "SKILL.md"), "utf8"),
        );

        assert.match(copy, /^---\nname: frontend-design-edited\n/);
        assert.match(copy, /Prefer green\.\n$/, "my version is saved as a skill of my own");

        const folder = path.join(dataDir, "tasting");

        yield* Effect.promise(async () => {
          await mkdir(folder);
          await writeFile(
            path.join(folder, "SKILL.md"),
            "---\nname: tasting\ndescription: Taste it\n---\nTaste.\n",
          );
        });

        const added = yield* client.request({ type: "add-skill-folder", path: folder });

        assert.ok(added.type === "skill-catalog", JSON.stringify(added));
        assert.deepEqual(added.catalog.skills.find((skill) => skill.name === "tasting")?.source, {
          type: "local",
        });

        refused(
          yield* client.request({ type: "add-skill-folder", path: dataDir }),
          /has no SKILL\.md/,
        );

        const withoutPack = yield* marketplace(client, {
          type: "remove-marketplace-entry",
          kind: "pack",
          slug: "pstack",
          alsoRemove: [],
        });

        assert.equal(skillsInstall(withoutPack, "pstack"), undefined);

        const recruiter = named(yield* bots(client), "Recruiter");

        assert.ok(!selected(recruiter).some((name) => name.startsWith("pstack-")));
        assert.ok(selected(recruiter).includes("agent-designer"), "it keeps its other skills");

        const gone = yield* marketplace(client, {
          type: "remove-marketplace-entry",
          kind: "agent",
          slug: "dr-eggbot",
          alsoRemove: ["agent-designer"],
        });

        assert.equal(agentInstall(gone, "dr-eggbot"), undefined);
        assert.equal(skillsInstall(gone, "agent-designer"), undefined);
        assert.ok(skillsInstall(gone, "working-with-teammates"));

        yield* client.request({
          type: "create-bot",
          name: "Dev",
          title: "Software developer",
          description: "",
          instructions: "",
          harnessId: "chef",
          approvalMode: "auto",
          availability: { type: "everywhere" },
        });

        refused(
          yield* client.request({
            type: "install-marketplace-entry",
            kind: "agent",
            slug: "dr-eggbot",
            name: "dev",
          }),
          /already have an agent named dev/,
        );

        const back = yield* marketplace(client, {
          type: "install-marketplace-entry",
          kind: "agent",
          slug: "dr-eggbot",
          name: "Mad Hatter",
        });

        assert.ok(skillsInstall(back, "pstack"), "an agent brings the skills it needs");
        assert.ok(selected(named(yield* bots(client), "Mad Hatter")).includes("pstack-how"));

        yield* client.request({
          type: "remove-marketplace-entry",
          kind: "agent",
          slug: "dr-eggbot",
          alsoRemove: ["pstack"],
        });
      }),
    );

    yield* withDaemon(dataDir, environment, (daemon) =>
      Effect.gen(function* () {
        const after = yield* marketplace(yield* daemon.unix());

        assert.equal(agentInstall(after, "dr-eggbot"), undefined, "a removed default stays gone");
        assert.equal(skillsInstall(after, "pstack"), undefined);
      }),
    );
  });

const previousStarter = (
  name: string,
  title: string,
  description: string,
  instructions: string,
) => ({
  id: randomUUID(),
  name,
  title,
  description,
  instructions,
  image: null,
  avatar: null,
  harnessId: "chef",
  agentAccountId: null,
  model: null,
  effort: null,
  approvalMode: "auto",
  skills: { type: "selected", names: ["manage-agents"] },
  mcpServers: [],
  availability: { type: "everywhere" },
  createdAt: new Date().toISOString(),
  archivedAt: null,
});

const dev = previousStarter(
  "Dev",
  "Software developer",
  "Implements features and fixes bugs across the codebase.",
  "Read the surrounding code before changing it. Keep changes small and focused, match the existing style and conventions, and verify your work with the project's own checks before reporting back. Say what you changed and what you could not verify. You usually own the Missions Lead starts for you: do the work in the Mission's workspaces, and end your turn with that report, which reaches Lead when the Mission ends. Review findings posted in your Mission's conversation are a colleague's: fix them, or say why not.",
);

const eggbot = previousStarter("Eggbot", "Agent designer", "Designs agents.", "my own words");

const upgrade = (dataDir: string) =>
  Effect.gen(function* () {
    yield* Effect.promise(async () => {
      const database = await openDatabase(path.join(dataDir, "chef.sqlite"));

      await database.seedBots([dev, eggbot]);
      await database.close();
    });

    yield* withDaemon(dataDir, environment, (daemon) =>
      Effect.gen(function* () {
        const client = yield* daemon.unix();
        const adopted = yield* marketplace(client);
        const agents = yield* bots(client);

        assert.deepEqual(
          agents.map((bot) => bot.name),
          ["Dev", "Eggbot"],
          "an upgrade adds no agent the user didn't have",
        );

        assert.equal(agentInstall(adopted, "dev"), undefined, "Dev is no longer listed");
        assert.equal(named(agents, "Dev").instructions, dev.instructions, "and stays as it was");

        assert.equal(agentInstall(adopted, "dr-eggbot")?.version, "1.0.0");
        assert.ok(agentInstall(adopted, "dr-eggbot")?.edited.includes("instructions"));
        assert.equal(named(agents, "Eggbot").instructions, "my own words");
      }),
    );
  });

await Effect.runPromise(
  Effect.forEach(
    [freshInstall, upgrade],
    (scenario) =>
      Effect.acquireUseRelease(
        Effect.promise(() => mkdtemp(path.join(tmpdir(), "chef-marketplace-"))),
        scenario,
        (dataDir) => Effect.promise(() => rm(dataDir, { recursive: true, force: true })),
      ),
    { discard: true },
  ),
);
