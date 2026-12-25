import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { access, mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { gzipSync } from "node:zlib";

import type { MarketplaceCatalog } from "@chef/domain";
import type { Command } from "@chef/protocol";
import { Schema } from "effect";

import { attempt, runPromise } from "../../src/shared/errors";
import { type DaemonClient, downloadedMarketplace, withDaemon } from "./daemon-client";

const marketplace = process.env.CHEF_TEST_MARKETPLACE;

assert.ok(marketplace, "the test runner names the marketplace.");

type File = { readonly path: string; readonly executable: boolean; readonly content: string };

const Json = Schema.Record(Schema.String, Schema.Json);

const decodeListing = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      schemaVersion: Schema.Json,
      catalogVersion: Schema.Json,
      categories: Schema.Json,
      agents: Schema.Array(Json),
      skills: Schema.Array(Json),
      packs: Schema.Json,
      plugins: Schema.Json,
    }),
  ),
);

const decodeAddress = Schema.decodeUnknownSync(Schema.Struct({ port: Schema.Number }));

const day = (value: number) => `2030-01-0${value}T00:00:00.000Z`;

const encoded = (text: string) => Buffer.from(text).toString("base64");

async function filesOf(directory: string): Promise<ReadonlyArray<File>> {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });

  return Promise.all(
    entries
      .filter((entry) => entry.isFile())
      .map(async (entry) => {
        const file = path.join(entry.parentPath, entry.name);

        return {
          path: path.relative(directory, file).split(path.sep).join("/"),
          executable: ((await stat(file)).mode & 0o100) !== 0,
          content: (await readFile(file)).toString("base64"),
        };
      }),
  );
}

async function eventually<A>(find: () => Promise<A | undefined>, what: string): Promise<A> {
  const deadline = Date.now() + 15_000;

  for (;;) {
    const found = await find();

    if (found !== undefined) return found;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}.`);
    await delay(25);
  }
}

async function host() {
  let index: string | null = null;
  let bundle: { readonly path: string; readonly content: Buffer } | null = null;
  let checks = 0;

  const server = createServer(({ url }, response) => {
    if (url === "/marketplace.json") {
      checks += 1;
      response.statusCode = index === null ? 503 : 200;
      response.end(index ?? "");

      return;
    }

    response.statusCode = url === `/${bundle?.path}` ? 200 : 404;
    response.end(response.statusCode === 200 ? bundle?.content : "");
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  return {
    url: `http://127.0.0.1:${decodeAddress(server.address()).port}/marketplace.json`,
    publish: (updatedAt: string, files: ReadonlyArray<File>, corrupt = false) => {
      const content = gzipSync(JSON.stringify({ schemaVersion: 1, files }));
      const sha256 = createHash("sha256").update(content).digest("hex");

      bundle = {
        path: `marketplace/${sha256}.json.gz`,
        content: corrupt ? gzipSync("{}") : content,
      };

      index = JSON.stringify({
        schemaVersion: 1,
        updatedAt,
        bundle: { path: bundle.path, sha256, size: content.length },
      });
    },
    stop: () => {
      index = null;
    },
    checkedAgain: async () => {
      const before = checks;

      await eventually(async () => (checks > before + 2 ? true : undefined), "more checks");
    },
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}

function controls(client: DaemonClient) {
  const catalog = async (
    command: Command = { type: "marketplace" },
  ): Promise<MarketplaceCatalog> => {
    const response = await runPromise(client.request(command));

    assert.ok(response.type === "marketplace", JSON.stringify(response).slice(0, 300));

    return response.catalog;
  };

  return {
    catalog,
    snapshot: async () => {
      const response = await runPromise(client.request({ type: "snapshot" }));

      assert.ok(response.type === "snapshot");

      return response.snapshot;
    },
    recruiterVersion: async () =>
      (await catalog()).agents.find(({ slug }) => slug === "dr-eggbot")?.version,
  };
}

async function exercise(directory: string, source: string) {
  const original = await filesOf(source);
  const listingFile = original.find((file) => file.path === "catalog.json");

  assert.ok(listingFile);

  const listing = decodeListing(Buffer.from(listingFile.content, "base64").toString("utf8"));

  const chefPlugin = {
    slug: "chef-jar",
    name: "Jar",
    summary: "A jar",
    description: "",
    author: "Chef",
    license: "MIT",
    source: "npm:chef-jar",
    parts: ["app"],
    sdk: "^0.1.0",
  };

  const chefPlugins = [
    chefPlugin,
    { ...chefPlugin, slug: "chef-future", sdk: "^9.0.0" },
    { ...chefPlugin, slug: "chef-partless", parts: [] },
  ];

  const release = (version: string, extra: ReadonlyArray<Record<string, Schema.Json>> = []) =>
    original.map((file) =>
      file.path === "catalog.json"
        ? {
            ...file,
            content: encoded(
              JSON.stringify({
                ...listing,
                chefPlugins,
                agents: [...listing.agents.map((agent) => ({ ...agent, version })), ...extra],
              }),
            ),
          }
        : file,
    );

  const hosted = await host();
  const environment = {
    ...process.env,
    CHEF_MARKETPLACE_URL: hosted.url,
    CHEF_MARKETPLACE_INTERVAL_MS: "50",
    CHEF_SECRET_STORE: "file",
  };

  const run = (use: (chef: ReturnType<typeof controls>) => Promise<void>) =>
    runPromise(
      withDaemon(directory, environment, (daemon) =>
        attempt(async () => use(controls(await runPromise(daemon.unix())))),
      ),
    );

  await run(async (chef) => {
    const empty = await chef.catalog({ type: "marketplace", retry: true });

    assert.equal(empty.hosted, "unavailable");
    assert.deepEqual(empty.agents, []);
    assert.ok(empty.connectors.length > 0, "connectors show before the first download");
    assert.deepEqual((await chef.snapshot()).bots, []);

    const before = (await chef.snapshot()).marketplaceRevision;

    hosted.publish(day(1), release("3.0.0"));

    const [recruiter] = await eventually(async () => {
      const { bots } = await chef.snapshot();

      return bots.length > 0 ? bots : undefined;
    }, "the default agent");

    assert.equal(recruiter?.name, "Recruiter");

    const first = await eventually(async () => {
      const found = await chef.catalog();

      return found.installs.some((install) => install.slug === "pstack") ? found : undefined;
    }, "the default pack");

    assert.equal(first.hosted, "ready");

    assert.deepEqual(
      first.plugins.filter(({ slug }) => slug.startsWith("chef-") && !slug.endsWith("-bridge")),
      [(({ sdk: _sdk, ...entry }) => entry)(chefPlugin)],
      "only the Chef plug-ins this version can run are offered",
    );

    assert.notEqual((await chef.snapshot()).marketplaceRevision, before);

    const script = path.join("skills", "webapp-testing", "scripts", "with_server.py");

    assert.ok(((await stat(path.join(downloadedMarketplace(directory), script))).mode & 0o100) > 0);

    const [agent] = listing.agents;

    hosted.publish(
      day(2),
      release("3.1.0", [
        { ...agent, slug: "future", avatar: { shape: "from a later Chef" } },
        { ...agent, slug: "incomplete", requires: ["not-listed"] },
      ]),
    );

    await eventually(
      async () => ((await chef.recruiterVersion()) === "3.1.0" ? true : undefined),
      "the new version without a restart",
    );

    const updated = await chef.catalog();

    assert.deepEqual(
      updated.agents.map(({ slug }) => slug),
      ["dr-eggbot"],
      "entries this Chef can't use are skipped",
    );

    assert.equal(
      updated.installs.find((install) => install.kind === "agent")?.version,
      "3.0.0",
      "the installed agent waits for the user",
    );

    hosted.publish(day(3), release("4.0.0"), true);
    await hosted.checkedAgain();
    assert.equal(await chef.recruiterVersion(), "3.1.0", "a wrong checksum is refused");

    hosted.publish(day(3), [
      ...release("4.0.0"),
      { path: "skills/../../escaped.md", executable: false, content: encoded("out") },
    ]);

    await hosted.checkedAgain();
    assert.equal(await chef.recruiterVersion(), "3.1.0", "a path outside the folder is refused");
    await assert.rejects(access(path.join(directory, "escaped.md")));

    hosted.publish(day(1), release("2.0.0"));
    await hosted.checkedAgain();
    assert.equal(await chef.recruiterVersion(), "3.1.0", "an older catalog is ignored");
  });

  hosted.stop();

  await run(async (chef) => {
    assert.equal((await chef.catalog()).hosted, "ready");
    assert.equal(await chef.recruiterVersion(), "3.1.0", "the last download works offline");
    assert.equal((await chef.snapshot()).bots.length, 1, "defaults are added once");
  });

  hosted.close();
}

const directory = await mkdtemp(path.join(tmpdir(), "chef-hosted-marketplace-"));

await exercise(directory, marketplace).finally(() =>
  rm(directory, { recursive: true, force: true }),
);

console.log("hosted marketplace: ok");
