import { once } from "node:events";
import { createServer } from "node:http";

import { expect, test } from "@playwright/test";
import { Schema } from "effect";

import { startMcpOAuthServer } from "./mcp-oauth-server";
import { withModelDesktop } from "./model-fixture";

const decodeAddress = Schema.decodeUnknownSync(Schema.Struct({ port: Schema.Number }));

async function startCatalog() {
  let body = "";
  let requests = 0;

  const server = createServer((_request, response) => {
    requests += 1;
    response.end(body);
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  return {
    url: `http://127.0.0.1:${decodeAddress(server.address()).port}/catalog.json`,
    requests: () => requests,
    publish: (updatedAt: string, connectors: ReadonlyArray<typeof Schema.Json.Type>) => {
      body = JSON.stringify({ schemaVersion: 1, updatedAt, categories: [], connectors });
    },
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}

const connector = (slug: string, name: string, url: string, signIn: boolean) => ({
  slug,
  name,
  summary: `Work with ${name}`,
  description: `Lets agents work with ${name}.`,
  category: "planning",
  author: name,
  url,
  signIn,
});

test("a connected service follows the hosted catalog, waits for consent before a new host, and stays put with updates off", async () => {
  test.setTimeout(180_000);
  const before = await startMcpOAuthServer();
  const after = await startMcpOAuthServer();
  const catalog = await startCatalog();

  catalog.publish("2030-01-01T00:00:00.000Z", [
    connector("notion", "Notion", before.protectedUrl, true),
    connector("context7", "Context7", before.openUrl, false),
  ]);

  await withModelDesktop(async (desktop, fixture) => {
    const environment = {
      CHEF_CONNECTOR_CATALOG_URL: catalog.url,
      CHEF_CONNECTOR_CATALOG_INTERVAL_MS: "200",
    };

    const { window } = await fixture.launch(environment);
    const shot = (name: string) => desktop.screenshot(test.info().outputPath(`${name}.png`));
    const page = window.getByRole("tabpanel", { name: "Marketplace" });
    const nav = window.getByRole("navigation", { name: "Marketplace", exact: true });
    const item = (name: string) => page.getByRole("listitem").filter({ hasText: name });

    await window.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
    await desktop.resize(1440, 960);
    await window.evaluate(() => {
      location.hash = "/marketplace/connectors";
    });

    await expect(item("Notion")).toContainText("Work with Notion");

    await page.getByRole("button", { name: "Connect Context7", exact: true }).click();

    await expect(item("Context7")).toContainText("Connected", { timeout: 30_000 });

    const [signIn] = await desktop.captureExternalLinks(async (opened) => {
      await page.getByRole("button", { name: "Connect Notion", exact: true }).click();

      await expect.poll(opened, { timeout: 30_000 }).toHaveLength(1);
    });

    if (!signIn) throw new Error("Expected the sign-in page to open");

    expect((await fetch(signIn)).ok).toBe(true);
    await expect(item("Notion")).toContainText("Connected", { timeout: 30_000 });

    catalog.publish("2030-01-02T00:00:00.000Z", [
      connector("notion", "Notion", after.protectedUrl, true),
      connector("linear", "Linear", before.openUrl, false),
    ]);

    const review = page.getByRole("button", { name: "Review the Notion update" });

    await expect(review).toBeVisible();
    await expect(item("Context7")).toHaveCount(0);
    await expect(item("Linear")).toBeVisible();
    await expect(nav.getByRole("link", { name: "Notion Update" })).toBeVisible();

    await shot("connector-update-browse");
    await review.click();

    const notice = page.getByRole("status").filter({ hasText: "Review the Notion update" });

    await expect(notice).toContainText(new URL(after.protectedUrl).host);
    await expect(page.getByRole("list", { name: "Connection" })).toContainText(
      "Connected · 1 tool",
    );

    await shot("connector-update-review");
    await desktop.resize(720, 900);
    await window.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
    await shot("connector-update-review-narrow");
    await window.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
    await desktop.resize(1440, 960);
    await notice.getByRole("button", { name: "Accept update" }).click();

    await expect(notice).toHaveCount(0);
    await expect(page.getByRole("list", { name: "Connection" })).toContainText("Sign-in needed", {
      timeout: 30_000,
    });

    await shot("connector-update-accepted");
    await nav.getByRole("link", { name: "Context7", exact: true }).click();

    await expect(page.getByText("No longer in the Marketplace")).toBeVisible();
    await expect(page.getByRole("list", { name: "Connection" })).toContainText(
      "Connected · 1 tool",
    );

    await shot("connector-retired");
    await nav.getByRole("link", { name: "Connectors", exact: true }).click();
    await page.getByRole("tab", { name: /^Installed/ }).click();

    const automatic = page.getByRole("switch", { name: "Update connectors automatically" });

    await expect(automatic).toBeChecked();

    await shot("connector-updates-switch");
    await automatic.click();

    await expect(automatic).not.toBeChecked();
    await expect(automatic).toBeEnabled();

    await desktop.close();
    await desktop.stopDaemon();

    const requests = catalog.requests();

    catalog.publish("2030-01-03T00:00:00.000Z", [
      connector("notion", "Notion", before.protectedUrl, true),
    ]);

    const reopened = (await fixture.launch(environment)).window;

    await reopened.evaluate(() => {
      location.hash = "/marketplace/connectors?view=installed";
    });

    await expect(
      reopened.getByRole("switch", { name: "Update connectors automatically" }),
    ).not.toBeChecked();

    await expect(reopened.getByText("Update to review")).toHaveCount(0);
    expect(catalog.requests()).toBe(requests);
  }).finally(async () => {
    catalog.close();
    await Promise.all([before.close(), after.close()]);
  });
});
