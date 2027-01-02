import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { startMcpOAuthServer } from "./mcp-oauth-server";
import { withModelDesktop } from "./model-fixture";

async function pointConnectorsAt(directory: string, urls: ReadonlyMap<string, string>) {
  const name = `Chef-${process.platform}-${process.arch}`;
  const resources =
    process.platform === "darwin"
      ? path.join(directory, name, "Chef.app", "Contents", "Resources")
      : path.join(directory, name, "resources");

  const file = path.join(resources, "marketplace", "connectors.json");
  const catalog = JSON.parse(await readFile(file, "utf8"));

  for (const connector of catalog.connectors) {
    const url = urls.get(connector.slug);

    if (!url) continue;
    connector.url = url;
  }

  await writeFile(file, JSON.stringify(catalog));
}

test("Marketplace > Connectors connects a listed service with and without a sign-in, removes it, and stops during a sign-in", async () => {
  test.setTimeout(150_000);
  const mcp = await startMcpOAuthServer();

  await withModelDesktop(async (desktop, fixture) => {
    await pointConnectorsAt(
      desktop.directory,
      new Map([
        ["notion", mcp.protectedUrl],
        ["context7", mcp.openUrl],
        ["figma", mcp.missingUrl],
      ]),
    );

    const { window } = await fixture.launch();
    const shot = (name: string) => desktop.screenshot(test.info().outputPath(`${name}.png`));

    await window.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
    await desktop.resize(1440, 960);
    await window.evaluate(() => {
      location.hash = "/marketplace/connectors";
    });

    const page = window.getByRole("tabpanel", { name: "Marketplace" });
    const nav = window.getByRole("navigation", { name: "Marketplace", exact: true });
    const item = (name: string) => page.getByRole("listitem").filter({ hasText: name });

    await expect(page.getByRole("list", { name: "Planning" }).getByRole("listitem")).toHaveCount(3);
    await expect(nav.getByText("Your connectors")).toHaveCount(0);

    await shot("connectors-browse");

    await page.getByRole("button", { name: "Connect Context7", exact: true }).click();

    await expect(item("Context7")).toContainText("Connected", { timeout: 30_000 });
    await expect(nav.getByRole("link", { name: "Context7", exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Connect Figma", exact: true }).click();

    await expect(item("Figma")).toContainText("Couldn’t connect", { timeout: 30_000 });
    await expect(page.getByRole("button", { name: "Try Figma again" })).toBeVisible();

    const [signIn] = await desktop.captureExternalLinks(async (opened) => {
      await page.getByRole("button", { name: "Connect Notion", exact: true }).click();

      await expect.poll(opened, { timeout: 30_000 }).toHaveLength(1);
    });

    if (!signIn) throw new Error("Expected the sign-in page to open");

    await expect(page.getByRole("button", { name: "Open the Notion sign-in page" })).toBeVisible();

    await shot("connectors-signing-in");

    expect((await fetch(signIn)).ok).toBe(true);

    await expect(item("Notion")).toContainText("Connected", { timeout: 30_000 });

    await shot("connectors-connected");
    await page.getByRole("searchbox").fill("issues");

    await expect(page.getByRole("list", { name: "Connectors" })).toContainText("Linear");

    await page.getByRole("searchbox").fill("");
    await nav.getByRole("link", { name: "Notion", exact: true }).click();

    await expect(page.getByRole("heading", { name: "Notion", level: 1 })).toBeVisible();
    await expect(page.getByRole("list", { name: "Connection" })).toContainText(
      "Connected · 1 tool",
    );

    await shot("connector-details");

    await nav.getByRole("link", { name: "Connectors", exact: true }).click();
    await page.getByRole("tab", { name: /^Installed/ }).click();

    await expect(
      page.getByRole("list", { name: "From the Marketplace" }).getByRole("listitem"),
    ).toHaveCount(3);

    await shot("connectors-installed");
    await page.getByRole("button", { name: "More actions for Notion", exact: true }).click();
    await window.getByRole("menuitem", { name: "Remove…", exact: true }).click();
    await window
      .getByRole("alertdialog")
      .getByRole("button", { name: "Remove", exact: true })
      .click();

    await expect(nav.getByRole("link", { name: "Notion", exact: true })).toHaveCount(0);

    await page.getByRole("tab", { name: "Browse", exact: true }).click();

    await expect(page.getByRole("button", { name: "Connect Notion", exact: true })).toBeVisible();

    await window.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
    await desktop.resize(720, 900);
    await shot("connectors-narrow-light");

    await desktop.captureExternalLinks(async (opened) => {
      await page.getByRole("button", { name: "Connect Notion", exact: true }).click();

      await expect.poll(opened, { timeout: 30_000 }).toHaveLength(1);
    });
  }).finally(() => mcp.close());
});
