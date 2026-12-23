import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

import { InviteCreated, inviteLink, SignedIn } from "@chef/protocol/team";
import { startFakeGitHub } from "@chef/team/tests/fake-github";
import { expect, test } from "@playwright/test";
import { Schema } from "effect";
import type { Locator, Page } from "playwright";

import { type DesktopFixture, openMoreLink, withDesktop } from "./desktop-fixture";
import { launchWithKeychain, type TeamHost, teamHost } from "./team-fixture";

const screenshots = process.env.CHEF_E2E_SCREENSHOT_DIR;
const password = "a long enough password";

async function openTeam(window: Page) {
  await openMoreLink(window, "Settings");

  await expect(window.getByRole("heading", { name: "General", level: 1 })).toBeVisible();

  await window.getByRole("link", { name: "Team", exact: true }).click();

  await expect(window.getByRole("heading", { name: "Team", level: 1 })).toBeVisible();
}

async function capture(desktop: DesktopFixture, name: string) {
  if (screenshots) await desktop.screenshot(path.join(screenshots, `${name}.png`));
}

async function find(dialog: Locator, addressOrLink: string) {
  await dialog.getByLabel("Invite link or address", { exact: true }).fill(addressOrLink);
  await dialog.getByRole("button", { name: "Continue", exact: true }).click();
}

async function setUpOverHttp(host: TeamHost): Promise<string> {
  const response = await fetch(`${host.address}/v1/sign-up`, {
    method: "POST",
    body: JSON.stringify({
      admission: { type: "setup", setupCode: host.setupCode(), teamName: "Kitchen" },
      name: "Ada",
      email: "ada@example.com",
      password,
      deviceName: "Test",
    }),
  });

  return Schema.decodeUnknownSync(SignedIn)(await response.json()).token;
}

async function inviteOverHttp(host: TeamHost, token: string, email: string): Promise<string> {
  const response = await fetch(`${host.address}/v1/invites`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ email, role: "member" }),
  });

  const { secret } = Schema.decodeUnknownSync(InviteCreated)(await response.json());

  return inviteLink(host.address, secret);
}

test("a person sets up a team, stays signed in, and signs out and in again", async () => {
  test.setTimeout(150_000);

  await withDesktop(async (desktop) => {
    const directory = path.join(desktop.directory, "team-host");

    await mkdir(directory);
    const host = await teamHost(directory);

    const use = async () => {
      await host.start();
      let window = await launchWithKeychain(desktop);

      await window.emulateMedia({ reducedMotion: "reduce" });
      await desktop.resize(1280, 800);
      await openTeam(window);

      await expect(window.getByText("You haven’t joined a team")).toBeVisible();

      await capture(desktop, "team-none");
      await window.getByRole("button", { name: "Join a team", exact: true }).click();
      let dialog = window.getByRole("dialog");

      await find(dialog, "http://team.example.com");

      await expect(dialog.getByRole("alert")).toContainText("Use https");

      await find(dialog, "http://127.0.0.1:9");

      await expect(dialog.getByRole("alert")).toContainText("can't reach this team host");

      await find(dialog, "chef://team?host=x#short");

      await expect(dialog.getByRole("alert")).toContainText("isn't a complete invite link");

      await find(dialog, host.address);

      await expect(dialog.getByRole("heading", { name: "Set up your team" })).toBeVisible();
      await expect(dialog.getByRole("button", { name: "Continue with GitHub" })).toHaveCount(0);

      await dialog.getByLabel("Setup code", { exact: true }).fill("0000-0000-0000");
      await dialog.getByLabel("Team name", { exact: true }).fill("Kitchen");
      await dialog.getByLabel("Your name", { exact: true }).fill("Ada");
      await dialog.getByLabel("Email", { exact: true }).fill("ada@example.com");
      await dialog.getByLabel("Password", { exact: true }).fill("short");
      await dialog.getByRole("button", { name: "Create team", exact: true }).click();

      await expect(dialog.getByRole("alert")).toContainText("at least 8 characters");

      await dialog.getByLabel("Password", { exact: true }).fill(password);
      await dialog.getByRole("button", { name: "Create team", exact: true }).click();

      await expect(dialog.getByRole("alert")).toContainText("setup code isn't right");

      await capture(desktop, "team-setup");
      await dialog.getByLabel("Setup code", { exact: true }).fill(host.setupCode());
      await dialog.getByRole("button", { name: "Create team", exact: true }).click();

      await expect(dialog).toBeHidden();

      let team = window.getByRole("region", { name: "Your team", exact: true });

      await expect(team).toContainText("Kitchen");
      await expect(team).toContainText("Signed in");
      await expect(team).toContainText(host.address);
      await expect(team).toContainText("ada@example.com");
      await expect(team).toContainText("Admin");

      await capture(desktop, "team-joined");

      expect(
        await readFile(path.join(desktop.dataDirectory, "profile", "team.json"), "utf8"),
      ).not.toContain("cts_");

      expect(
        await window.evaluate(async () => JSON.stringify(await globalThis.window.chef.team())),
      ).not.toContain("cts_");

      await expect(
        window.evaluate(
          (address) =>
            globalThis.window.chef.enterTeam({
              type: "sign-in",
              address,
              email: "ada@example.com",
              password: "a long enough password",
            }),
          host.address,
        ),
      ).rejects.toThrow("one team at a time");

      await desktop.close();
      await host.stop();
      window = await launchWithKeychain(desktop);
      dialog = window.getByRole("dialog");
      team = window.getByRole("region", { name: "Your team", exact: true });
      await openTeam(window);

      await expect(team).toContainText("Team host unreachable");
      await expect(team).toContainText("Kitchen");

      await host.start();
      await window.getByRole("button", { name: "Try again", exact: true }).click();

      await expect(team).toContainText("Signed in");

      await window.getByRole("button", { name: "Sign out", exact: true }).click();

      await expect(window.getByText("You haven’t joined a team")).toBeVisible();

      await window.getByRole("button", { name: "Join a team", exact: true }).click();
      await find(dialog, host.address);

      await expect(dialog.getByRole("heading", { name: "Sign in to Kitchen" })).toBeVisible();

      await dialog.getByLabel("Email", { exact: true }).fill("ada@example.com");
      await dialog.getByLabel("Password", { exact: true }).fill("not the password");
      await dialog.getByRole("button", { name: "Sign in", exact: true }).click();

      await expect(dialog.getByRole("alert")).toContainText("email or password isn't right");

      await dialog.getByLabel("Password", { exact: true }).fill(password);
      await dialog.getByRole("button", { name: "Sign in", exact: true }).click();

      await expect(team).toContainText("Signed in");

      await host.stop();
      await window.getByRole("button", { name: "Sign out", exact: true }).click();

      await expect(window.getByText("The team host couldn’t be reached")).toBeVisible();
      await expect(window.getByText("You haven’t joined a team")).toBeVisible();

      await desktop.close();
    };

    await use().finally(() => host.stop());
  });
});

test("a person joins with an invite link through GitHub, and signs in again after a removal ends it", async () => {
  test.setTimeout(150_000);

  await withDesktop(async (desktop) => {
    const directory = path.join(desktop.directory, "team-host");
    const github = await startFakeGitHub();

    await mkdir(directory);
    const host = await teamHost(directory, github.environment);

    const use = async () => {
      await host.start();
      const admin = await setUpOverHttp(host);
      const link = await inviteOverHttp(host, admin, "grace@example.com");
      const window = await launchWithKeychain(desktop);
      const dialog = window.getByRole("dialog");
      const team = window.getByRole("region", { name: "Your team", exact: true });

      await window.emulateMedia({ reducedMotion: "reduce" });
      await desktop.resize(1280, 800);
      await openTeam(window);
      await window.getByRole("button", { name: "Join a team", exact: true }).click();
      await find(dialog, link);

      await expect(dialog.getByRole("heading", { name: "Join Kitchen" })).toBeVisible();
      await expect(dialog.getByLabel("Email", { exact: true })).toHaveValue("grace@example.com");

      await dialog.getByLabel("Your name", { exact: true }).fill("Grace");
      await capture(desktop, "team-invite");

      const continueInBrowser = async (visit: (url: string) => Promise<void>) => {
        await desktop.captureExternalLinks(async (opened) => {
          await dialog.getByRole("button", { name: "Continue with GitHub", exact: true }).click();

          await expect(
            dialog.getByRole("heading", { name: "Continue in your browser" }),
          ).toBeVisible();

          await expect.poll(async () => (await opened()).length).toBe(1);

          const [url = ""] = await opened();

          await visit(url);
        });
      };

      await continueInBrowser(async () => {
        await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      });

      await expect(dialog.getByRole("alert")).toContainText("cancelled");

      const visit = async (url: string) => {
        expect((await fetch(url)).ok).toBe(true);
      };

      github.signInAs({
        id: 7,
        login: "someone",
        name: null,
        emails: [{ email: "someone@example.com", primary: true, verified: true }],
      });

      await continueInBrowser(visit);

      await expect(dialog.getByRole("alert")).toContainText("verified emails is the invited one");

      github.signInAs({
        id: 8,
        login: "grace-hub",
        name: "Grace",
        emails: [{ email: "grace@example.com", primary: true, verified: true }],
      });

      await continueInBrowser(visit);

      await expect(dialog).toBeHidden();
      await expect(team).toContainText("Grace");
      await expect(team).toContainText("grace-hub");
      await expect(team).toContainText("Member");

      const grace = await window.evaluate(
        async () => (await globalThis.window.chef.team())?.session.member.id,
      );

      await fetch(`${host.address}/v1/members/${grace}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${admin}` },
      });

      await window.getByRole("link", { name: "Servers", exact: true }).click();
      await window.getByRole("link", { name: "Team", exact: true }).click();

      await expect(team).toContainText("Signed out by the team host");

      await capture(desktop, "team-signed-out");
      await window.getByRole("button", { name: "Sign in again", exact: true }).click();

      await expect(dialog.getByLabel("Invite link or address", { exact: true })).toHaveValue(
        host.address,
      );

      await dialog.getByRole("button", { name: "Continue", exact: true }).click();
      await continueInBrowser(visit);

      await expect(dialog.getByRole("alert")).toContainText("No member of this team");

      await window.keyboard.press("Escape");
      await window.getByRole("button", { name: "Remove team", exact: true }).click();

      await expect(window.getByText("You haven’t joined a team")).toBeVisible();

      await desktop.close();
    };

    await use()
      .finally(() => host.stop())
      .finally(() => github.close());
  });
});
