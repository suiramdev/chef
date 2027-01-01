import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { openDatabase, schemaVersion } from "@chef/database";
import Sqlite from "better-sqlite3";
import { Effect } from "effect";

import { attempt, runPromise } from "../../src/shared/errors";
import { restoreVersion31 } from "./version-31";

const notionUrl = "https://mcp.notion.com/mcp";
const notionSummary = "Read and write docs, specs and notes";

const servers = [
  { name: "notion", description: notionSummary, url: notionUrl, headers: [] },
  { name: "linear", description: "My tracker", url: "https://mcp.linear.app/mcp", headers: [] },
  { name: "sentry", description: "", url: "https://mcp.sentry.dev/other", headers: [] },
  {
    name: "supabase",
    description: "Query databases, schemas and logs",
    url: "https://mcp.supabase.com/mcp",
    headers: ["Authorization"],
  },
  { name: "my-notion", description: notionSummary, url: notionUrl, headers: [] },
];

const exercise = (filename: string) =>
  attempt(async () => {
    await (await openDatabase(filename)).close();

    const before = new Sqlite(filename);

    restoreVersion31(before);

    before.exec(`ALTER TABLE mcp_servers DROP COLUMN connector_json;
      DROP TABLE connector_catalog;
      PRAGMA user_version = 29;`);

    const insert = before.prepare(`INSERT INTO mcp_servers
      (name, namespace, description, transport_json, secrets_sealed, enabled, exposure, created_at)
      VALUES (?, ?, ?, ?, NULL, 0, 'codemode', '2026-12-22T09:00:00.000Z')`);

    for (const { name, description, url, headers } of servers)
      insert.run(
        name,
        name.replaceAll("-", "_"),
        description,
        JSON.stringify({ type: "http", url, headers }),
      );

    insert.run(
      "figma",
      "figma",
      "Local copy",
      JSON.stringify({ type: "stdio", command: "figma", args: [], cwd: null, env: [] }),
    );

    before
      .prepare(`INSERT INTO mcp_oauth_credentials VALUES ('notion', ?, 'sealed', '2026-12-22')`)
      .run(notionUrl);

    before.close();

    const migrated = await openDatabase(filename);
    const links = new Map(
      (await migrated.mcpServers()).map(({ settings, connector }) => [settings.name, connector]),
    );

    const notion = links.get("notion");

    assert.deepEqual(notion, {
      slug: "notion",
      url: notionUrl,
      signIn: true,
      description: notionSummary,
    });

    assert.equal(links.get("linear")?.description, "Read and update issues and projects");
    assert.deepEqual(
      ["sentry", "supabase", "my-notion", "figma"].map((name) => links.get(name)),
      [null, null, null, null],
    );

    assert.equal(links.size, servers.length + 1, "no server is lost");
    assert.equal((await migrated.mcpOAuthCredentials()).length, 1, "the sign-in is kept");
    assert.deepEqual(await migrated.connectorCatalog(), { automatic: true, listing: null });

    const moved = { ...notion, url: "https://mcp.notion.com/v2/mcp" };

    assert.equal(await migrated.followConnector("linear", links.get("linear")!, moved), false);
    assert.equal(await migrated.followConnector("notion", notion, moved), true);
    assert.equal(await migrated.followConnector("notion", notion, moved), false);
    assert.equal((await migrated.mcpOAuthCredentials()).length, 0);

    await migrated.setConnectorUpdates(false);
    await migrated.close();

    const reopened = await openDatabase(filename);

    assert.deepEqual((await reopened.mcpServer("notion"))?.connector, moved);
    assert.deepEqual((await reopened.mcpServer("notion"))?.settings.transport, {
      type: "http",
      url: moved.url,
      headers: [],
    });

    assert.equal((await reopened.connectorCatalog()).automatic, false);
    await reopened.close();

    const inspected = new Sqlite(filename, { readonly: true });

    assert.equal(inspected.pragma("user_version", { simple: true }), schemaVersion);
    inspected.close();
  });

await runPromise(
  Effect.acquireUseRelease(
    attempt(() => mkdtemp(path.join(tmpdir(), "chef-connector-links-migration-"))),
    (directory) => exercise(path.join(directory, "chef.sqlite")),
    (directory) =>
      attempt(() => rm(directory, { recursive: true, force: true })).pipe(Effect.orDie),
  ),
);

console.log("connector links migration: ok");
