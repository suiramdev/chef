import { execFileSync } from "node:child_process";
import { appendFile, rm } from "node:fs/promises";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { downloadedMarketplace, openInstalled } from "./desktop-fixture";
import { startHostedMarketplace } from "./hosted-marketplace";
import { createTeam, withModelDesktop } from "./model-fixture";
import { messageText } from "./model-server";

test("the Marketplace browses, searches and installs entries, removes an agent with its skills, and brings them back", async () => {
  test.setTimeout(150_000);
  await withModelDesktop(async (desktop, fixture) => {
    const { window } = await fixture.launch();

    await createTeam(window);
    const shot = (name: string) => desktop.screenshot(test.info().outputPath(`${name}.png`));

    await window.emulateMedia({ reducedMotion: "reduce" });
    await desktop.resize(1440, 960);
    await window
      .getByRole("navigation", { name: "Shortcuts", exact: true })
      .getByRole("link", { name: "Marketplace", exact: true })
      .click();

    const page = window.getByRole("tabpanel", { name: "Marketplace" });
    const nav = window.getByRole("navigation", { name: "Marketplace", exact: true });

    await expect(page.getByRole("heading", { name: "Agents", level: 1 })).toBeVisible();
    await expect(
      page.getByRole("list", { name: "Agent design" }).getByRole("listitem"),
    ).toContainText("Installed");

    await shot("agents-browse");

    await nav.getByRole("link", { name: "Skills", exact: true }).click();

    await expect(page.getByRole("list", { name: "Coding" })).toContainText("pstack");

    await shot("skills-browse");

    await page
      .getByRole("navigation", { name: "Categories" })
      .getByRole("link", { name: /^Design/ })
      .click();

    await expect(page.getByRole("list", { name: "Coding" })).toHaveCount(0);

    await page.getByRole("button", { name: "Install frontend-design", exact: true }).click();

    await expect(
      nav.getByRole("link", { name: "frontend-design", exact: true }),
      "an installed skill joins the sidebar",
    ).toBeVisible();

    await page.getByRole("searchbox", { name: "Search the Marketplace" }).fill("design");

    await expect(page.getByRole("list", { name: "Agents" })).toContainText("Recruiter");
    await expect(page.getByRole("list", { name: "Skills" })).toContainText("frontend-design");

    await shot("search");

    await page.getByRole("searchbox").fill("kubernetes");

    await expect(page.getByText("Nothing matches “kubernetes”")).toBeVisible();

    await page.getByRole("button", { name: "Clear search", exact: true }).click();
    await nav.getByRole("link", { name: "pstack", exact: true }).click();

    await expect(page.getByRole("heading", { name: "pstack", level: 1 })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Principles 24" })).toBeVisible();

    await shot("pack");

    await nav.getByRole("link", { name: "frontend-design", exact: true }).click();
    await page.getByRole("button", { name: "View SKILL.md", exact: true }).click();

    await expect(window.getByRole("dialog")).toContainText("name: frontend-design");

    await shot("skill-file");
    await window.keyboard.press("Escape");

    await nav.getByRole("link", { name: "Agents", exact: true }).click();
    await nav.getByRole("link", { name: "Recruiter", exact: true }).click();

    await expect(page.getByRole("list", { name: "Skills it uses" })).toContainText("pstack");

    await shot("agent-details");

    await page.getByRole("button", { name: "More actions for Recruiter", exact: true }).click();
    await window.getByRole("menuitem", { name: "Remove…", exact: true }).click();

    const confirm = window.getByRole("alertdialog");

    await confirm.getByRole("checkbox").click();
    await shot("remove-agent");
    await confirm.getByRole("button", { name: "Remove", exact: true }).click();

    await expect(nav.getByRole("link", { name: "Recruiter", exact: true })).toHaveCount(0);

    await page.getByRole("button", { name: "Install Recruiter", exact: true }).click();
    const install = window.getByRole("form", { name: "Install Recruiter", exact: true });

    await install.getByLabel("Name", { exact: true }).fill("dev");

    await expect(install).toContainText("You already have an agent named dev.");
    await expect(install.getByRole("button", { name: "Install", exact: true })).toBeDisabled();

    await shot("install-agent");
    await install.getByLabel("Name", { exact: true }).fill("Hatter");
    await install.getByRole("button", { name: "Install", exact: true }).click();

    await expect(nav.getByRole("link", { name: "Hatter", exact: true })).toBeVisible();

    await nav.getByRole("link", { name: "Skills", exact: true }).click();

    await expect(
      nav.getByRole("link", { name: "pstack", exact: true }),
      "the agent brought its skills back",
    ).toBeVisible();
  });
});

test("a changed skill is marked as edited, and old Settings links open the Marketplace", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(async (desktop, fixture) => {
    const { window } = await fixture.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    await desktop.resize(1440, 960);
    await openInstalled(window, "Skills");

    const page = window.getByRole("tabpanel", { name: "Marketplace" });
    const row = page.getByRole("listitem").filter({ hasText: "agent-designer" });

    await expect(row).toContainText("Used by Recruiter");

    await appendFile(
      path.join(
        desktop.dataDirectory,
        "marketplace-skills",
        "agent-designer",
        "agent-designer",
        "SKILL.md",
      ),
      "\nMine.\n",
    );

    await window.reload();
    await window.evaluate(() => {
      location.hash = "/settings/skills";
    });

    await expect(row).toContainText("Edited");
    await expect(window).toHaveURL(/#\/marketplace\/skills\?view=installed/);

    await desktop.screenshot(test.info().outputPath("skills-installed.png"));

    await openInstalledAgents();
    await desktop.screenshot(test.info().outputPath("agents-installed.png"));

    await window.evaluate(() => {
      location.hash = "/settings/extensions";
    });

    await expect(page.getByRole("heading", { name: "Plug-ins", level: 1 })).toBeVisible();
    await expect(page).toContainText("No plug-ins yet");
    await expect(page.getByRole("button", { name: "More plug-in actions" })).toBeVisible();

    await desktop.screenshot(test.info().outputPath("plugins-installed.png"));

    await page.getByRole("tab", { name: "Browse" }).click();

    const bridge = page.getByRole("listitem").filter({ hasText: "chef-claude-bridge" });

    await expect(bridge.getByRole("button", { name: "Install chef-claude-bridge" })).toBeVisible();

    await bridge.getByRole("link").click();

    await expect(page).toContainText("npm:chef-claude-bridge");

    await desktop.screenshot(test.info().outputPath("plugin-claude-bridge.png"));

    async function openInstalledAgents() {
      await window
        .getByRole("navigation", { name: "Marketplace", exact: true })
        .getByRole("link", { name: "Agents", exact: true })
        .click();

      await page.getByRole("tab", { name: /^Installed/ }).click();

      await expect(page.getByRole("list", { name: "From the Marketplace" })).toContainText(
        "Recruiter",
      );
    }
  });
});

const installedBefore = `
import { DatabaseSync } from "node:sqlite";
const db = new DatabaseSync(process.argv[1]);
db.exec("PRAGMA busy_timeout = 5000");
db.exec("UPDATE marketplace_installs SET install_json = json_set(install_json, '$.version', '0.9.0') WHERE slug IN ('dr-eggbot', 'pstack')");
db.exec("UPDATE bots SET name = 'Dr. Eggbot', instructions = 'only cooks.' WHERE name = 'Recruiter'");
db.close();
`;

test("an update waits for the user, and reviewing it keeps the instructions they changed", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(async (desktop, fixture) => {
    let { window } = await fixture.launch();

    await openInstalled(window, "Agents");
    execFileSync("node", [
      "--input-type=module",
      "-e",
      installedBefore,
      path.join(desktop.dataDirectory, "chef.sqlite"),
    ]);

    await desktop.close();
    ({ window } = await fixture.launch());
    await window.emulateMedia({ reducedMotion: "reduce" });
    await desktop.resize(1440, 960);

    const shortcuts = window.getByRole("navigation", { name: "Shortcuts", exact: true });

    await expect(shortcuts.getByText("Updates available: 2")).toBeAttached();

    await openInstalled(window, "Agents");
    const page = window.getByRole("tabpanel", { name: "Marketplace" });

    await expect(page.getByRole("status")).toContainText("Recruiter 2.1.0 is available");

    await desktop.screenshot(test.info().outputPath("agents-update.png"));
    await page.getByRole("button", { name: "Review update", exact: true }).click();

    const review = window.getByRole("dialog");

    await expect(review.getByRole("radio", { name: /^Keep my changes/ })).toBeChecked();
    await expect(review).toContainText("only cooks.");

    await desktop.screenshot(test.info().outputPath("review-update.png"));
    await review.getByRole("button", { name: "Update", exact: true }).click();

    await expect(page.getByRole("status")).toHaveCount(0);

    await page.getByRole("link", { name: "Recruiter", exact: true }).click();

    await expect(page.getByRole("heading", { name: "Your instructions" })).toBeVisible();
    await expect(page.getByText("only cooks.")).toBeVisible();

    await window
      .getByRole("navigation", { name: "Marketplace", exact: true })
      .getByRole("link", { name: "Skills", exact: true })
      .click();

    await page.getByRole("button", { name: "Update pstack", exact: true }).click();

    await expect(page.getByRole("button", { name: "Update pstack", exact: true })).toHaveCount(0);

    await window.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
    await desktop.resize(720, 900);
    await desktop.screenshot(test.info().outputPath("skills-narrow-dark.png"));
  });
});

test("Recruiter loads its Marketplace skills in a conversation", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(async (_desktop, fixture) => {
    const { window } = await fixture.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    await window
      .getByRole("navigation", { name: "Shortcuts", exact: true })
      .getByRole("link", { name: "Marketplace", exact: true })
      .click();

    await window.getByRole("link", { name: "Message Recruiter", exact: true }).click();

    await window.getByLabel("Message", { exact: true }).fill("i need an agent");
    await window.keyboard.press("Enter");

    await expect
      .poll(() =>
        fixture.server.requests
          .filter((request) => request.kind === "conversation")
          .flatMap((request) => request.messages.map(messageText))
          .join("\n"),
      )
      .toContain("agent-designer/SKILL.md");
  });
});

test("the first download can fail, says so, and brings the agents once Chef is online", async () => {
  test.setTimeout(120_000);
  const catalog = await startHostedMarketplace();

  await withModelDesktop(async (desktop, fixture) => {
    await rm(downloadedMarketplace(desktop.dataDirectory), { recursive: true });

    const { window } = await fixture.launch({ CHEF_MARKETPLACE_URL: catalog.url });

    await window.emulateMedia({ reducedMotion: "reduce" });
    await desktop.resize(1440, 960);
    await window.evaluate(() => {
      location.hash = "/marketplace/agents";
    });

    const page = window.getByRole("tabpanel", { name: "Marketplace" });
    const nav = window.getByRole("navigation", { name: "Marketplace", exact: true });

    await expect(page.getByText("Couldn’t load the Marketplace")).toBeVisible();

    await desktop.screenshot(test.info().outputPath("marketplace-offline.png"));
    await nav.getByRole("link", { name: "Connectors", exact: true }).click();

    await expect(page.getByRole("button", { name: "Connect Notion", exact: true })).toBeVisible();

    await nav.getByRole("link", { name: "Agents", exact: true }).click();
    catalog.connect();
    await page.getByRole("button", { name: "Try again", exact: true }).click();

    await expect(
      page.getByRole("list", { name: "Agent design" }).getByRole("listitem"),
    ).toContainText("Installed");

    await expect(nav.getByRole("link", { name: "Recruiter", exact: true })).toBeVisible();
  }).finally(catalog.close);
});
