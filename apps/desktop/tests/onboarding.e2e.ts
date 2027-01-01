import { execFileSync } from "node:child_process";
import path from "node:path";

import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { withDesktop } from "./desktop-fixture";
import { startModelFixtureServer, fixtureModel } from "./model-fixture";

const heading = (window: Page, name: string) =>
  window.getByRole("heading", { level: 1, name, exact: true });

const press = (window: Page, name: string) =>
  window.getByRole("button", { name, exact: true }).click();

test("a first launch sets up Chef and ends in a running mission", async () => {
  test.setTimeout(180_000);
  const server = await startModelFixtureServer();

  try {
    await withDesktop(async (desktop) => {
      await server.installAgent(desktop.dataDirectory, [fixtureModel]);
      const repository = path.join(desktop.directory, "cookbook");

      execFileSync("git", ["init", "--initial-branch=main", repository]);
      execFileSync("git", [
        "-C",
        repository,
        "-c",
        "user.name=Chef",
        "-c",
        "user.email=chef@example.com",
        "commit",
        "--allow-empty",
        "-m",
        "Start",
      ]);

      const window = await desktop.launch({ CHEF_ONBOARDING: "1" });

      await window.emulateMedia({ reducedMotion: "reduce" });
      const shot = (name: string) =>
        desktop.screenshot(test.info().outputPath(`onboarding-${name}.png`));

      await expect(heading(window, "Welcome to Chef")).toBeVisible();

      await shot("1-welcome");
      await press(window, "Set up Chef");

      await expect(heading(window, "Connect a coding agent")).toBeVisible();
      await expect(window.getByText("OpenCode", { exact: true })).toBeVisible();

      await shot("2-provider");
      await press(window, "Continue");

      await expect(heading(window, "Add your first project")).toBeFocused();
      await expect(window.getByRole("button", { name: "Add project", exact: true })).toBeDisabled();

      await window.getByRole("button", { name: "Local", exact: true }).click();
      await shot("3-project");
      await window.getByPlaceholder(/code|projects|path/i).fill(repository);
      await press(window, "Add");

      await expect(window.getByLabel("Project name", { exact: true })).toHaveValue("cookbook");

      await shot("4-project-picked");
      await press(window, "Add project");

      await expect(heading(window, "Bring in your first agent")).toBeVisible();
      await expect(window.getByRole("heading", { name: "Recruiter", exact: true })).toBeVisible();

      await shot("5-agent");
      await window.getByRole("button", { name: "Create", exact: true }).click();

      await expect(heading(window, "Create your first agent")).toBeVisible();

      await shot("6-agent-own");
      await press(window, "Create agent");

      await expect(window.getByLabel("Name", { exact: true })).toBeFocused();

      await press(window, "Back");
      await press(window, "Add Recruiter");

      await expect(heading(window, "Choose when to be asked")).toBeVisible();
      await expect(window.getByRole("radio", { name: "Auto", exact: true })).toBeChecked();

      await window.getByRole("radio", { name: "Ask", exact: true }).click();
      await shot("7-permissions");
      await press(window, "Continue");

      const setup = window.getByRole("region", { name: "Setup", exact: true });

      await expect(setup.getByRole("button", { name: "Mission", exact: true })).toHaveAttribute(
        "aria-current",
        "step",
      );

      await expect(window.getByRole("combobox", { name: "Project", exact: true })).toContainText(
        "cookbook",
      );

      await expect(window.getByRole("tab", { name: "New mission", exact: true })).toHaveCount(1);

      await shot("8-mission");
      await window.getByRole("button", { name: /^Explain this project/ }).click();

      const form = window.getByRole("form", { name: "New mission", exact: true });

      await expect(form.getByLabel("Prompt", { exact: true })).toContainText("Explain how");

      await form.getByRole("button", { name: "Start mission", exact: true }).click();

      await expect(setup).toHaveCount(0);
      await expect(window.getByText("You’re all set. Next:", { exact: true })).toBeVisible();
      await expect(
        window.getByRole("article", { name: "Agent message", exact: true }),
      ).toContainText("Fixture streamed reply.");

      await shot("9-started");

      const settings = await window.evaluate(() =>
        globalThis.window.chef.request({ type: "snapshot" }),
      );

      expect(settings.type === "snapshot" && settings.snapshot.threadSettings.approvalMode).toBe(
        "ask",
      );
    });
  } finally {
    await server.close();
  }
});

test("setup can be skipped, finished later and dismissed for good", async () => {
  test.setTimeout(180_000);

  await withDesktop(async (desktop) => {
    const window = await desktop.launch({ CHEF_ONBOARDING: "1" });

    await press(window, "Skip setup");

    const card = window.getByRole("region", { name: "Finish setup, 5 left", exact: true });

    await expect(card).toBeVisible();

    await desktop.screenshot(test.info().outputPath("onboarding-skipped.png"));
    await card.getByRole("button", { name: "Add an agent", exact: true }).click();
    await press(window, "Add Recruiter");

    await expect(heading(window, "Choose when to be asked")).toBeVisible();

    await desktop.close();

    const reopened = await desktop.launch({ CHEF_ONBOARDING: "1" });

    await expect(heading(reopened, "Choose when to be asked")).toBeVisible();

    await press(reopened, "Continue");

    await expect(reopened.getByText("Connect a provider to start", { exact: true })).toBeVisible();

    await desktop.screenshot(test.info().outputPath("onboarding-no-provider.png"));
    await reopened.getByLabel("Prompt", { exact: true }).fill("Keep this text");
    await press(reopened, "Connect a provider");

    await expect(heading(reopened, "Connect a coding agent")).toBeVisible();

    await desktop.screenshot(test.info().outputPath("onboarding-providers.png"));
    await reopened.getByRole("button", { name: /^Mission/ }).click();

    await expect(reopened.getByLabel("Prompt", { exact: true })).toContainText("Keep this text");

    await press(reopened, "Skip for now");

    await expect(
      reopened.getByRole("region", { name: "Finish setup, 3 left", exact: true }),
    ).toBeVisible();

    await press(reopened, "Dismiss");
    await desktop.close();

    const last = await desktop.launch({ CHEF_ONBOARDING: "1" });

    await expect(last.getByRole("form", { name: "New mission", exact: true })).toBeVisible();
    await expect(last.getByText(/^Finish setup/)).toHaveCount(0);
  });
});
