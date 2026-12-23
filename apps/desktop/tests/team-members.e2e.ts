import { mkdir } from "node:fs/promises";
import path from "node:path";

import { startFakeGitHub } from "@chef/team/tests/fake-github";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { withDesktop } from "./desktop-fixture";
import {
  capture,
  launchWithKeychain,
  openSettings,
  setUpOverHttp,
  teamHost,
  teamPassword,
} from "./team-fixture";

async function chooseRole(window: Page, name: string, role: "Admin" | "Member") {
  await window.getByRole("combobox", { name: `Role of ${name}`, exact: true }).click();
  await window.getByRole("option", { name: role, exact: true }).click();

  await expect(window.getByRole("listbox")).toBeHidden();
}

test("an admin invites, changes roles and removes; a member only reads", async () => {
  test.setTimeout(240_000);

  await withDesktop(async (desktop) => {
    const directory = path.join(desktop.directory, "team-host");
    const github = await startFakeGitHub();

    await mkdir(directory);
    const host = await teamHost(directory, github.environment);

    const setRole = async (session: string, memberId: string | undefined, role: string) => {
      const response = await fetch(`${host.address}/v1/members/${memberId}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${session}` },
        body: JSON.stringify({ role }),
      });

      expect(response.status).toBe(200);
    };

    const use = async () => {
      await host.start();
      const adminSession = await setUpOverHttp(host);
      const window = await launchWithKeychain(desktop);

      const signIn = (email: string) =>
        window.evaluate(
          async (entry) =>
            (await globalThis.window.chef.enterTeam({ type: "sign-in", ...entry })).session.member
              .id,
          { address: host.address, email, password: teamPassword },
        );

      await window.emulateMedia({ reducedMotion: "reduce" });
      await desktop.resize(1280, 800);
      const adaId = await signIn("ada@example.com");

      await openSettings(window, "Team");
      const members = window.getByRole("list", { name: "Members", exact: true });
      const invites = window.getByRole("list", { name: "Pending invites", exact: true });
      const dialog = window.getByRole("dialog");
      const ada = members.getByRole("listitem", { name: "Ada", exact: true });
      const grace = members.getByRole("listitem", { name: "Grace", exact: true });
      const inviteSomeone = window.getByRole("button", { name: "Invite someone", exact: true });

      await expect(ada).toContainText("You");
      await expect(invites).toHaveCount(0);

      await chooseRole(window, "Ada", "Member");

      await expect(ada.getByRole("alert")).toContainText("needs at least one admin");
      await expect(ada.getByRole("button", { name: "Remove Ada" })).toHaveCount(0);

      const invite = async (email: string) => {
        await dialog.getByLabel("Email", { exact: true }).fill(email);
        await window.keyboard.press("Enter");
      };

      await inviteSomeone.click();
      await invite("nobody");

      await expect(dialog.getByRole("alert")).toContainText("Enter an email");

      await invite("ada@example.com");

      await expect(dialog.getByRole("alert")).toContainText("already uses this email");

      await capture(desktop, "team-invite-someone");
      await invite("grace@example.com");

      const shown = dialog.getByText(/^chef:\/\/team\?host=/);

      await expect(shown).toBeVisible();

      const link = (await shown.textContent()) ?? "";

      await capture(desktop, "team-invite-link");
      await dialog.getByRole("button", { name: "Done", exact: true }).click();

      await expect(invites.getByRole("listitem", { name: "grace@example.com" })).toContainText(
        "Member · Expires",
      );

      await inviteSomeone.click();
      await invite("linus@example.com");
      await dialog.getByRole("button", { name: "Done", exact: true }).click();

      await expect(invites.getByRole("listitem")).toHaveCount(2);

      await window
        .getByRole("button", { name: "Revoke the invite for linus@example.com", exact: true })
        .click();

      await expect(invites.getByRole("listitem")).toHaveCount(1);

      await window.getByRole("button", { name: "Sign out", exact: true }).click();
      await window.getByRole("button", { name: "Join a team", exact: true }).click();
      await dialog.getByLabel("Invite link or address", { exact: true }).fill(link);
      await dialog.getByRole("button", { name: "Continue", exact: true }).click();
      await dialog.getByLabel("Your name", { exact: true }).fill("Grace");
      await dialog.getByLabel("Password", { exact: true }).fill(teamPassword);
      await dialog.getByRole("button", { name: "Join team", exact: true }).click();

      await expect(grace).toContainText("You");
      await expect(ada).toContainText("Admin");
      await expect(invites).toHaveCount(0);
      await expect(inviteSomeone).toHaveCount(0);
      await expect(window.getByRole("combobox")).toHaveCount(0);
      await expect(window.getByRole("button", { name: /^Remove / })).toHaveCount(0);

      github.signInAs({
        id: 8,
        login: "grace-hub",
        name: "Grace",
        emails: [{ email: "elsewhere@example.com", primary: true, verified: true }],
      });

      await desktop.captureExternalLinks(async (opened) => {
        await window.getByRole("button", { name: "Connect GitHub", exact: true }).click();

        await expect.poll(async () => (await opened()).length).toBe(1);

        const [url = ""] = await opened();

        expect((await fetch(url)).ok).toBe(true);
      });

      await expect(window.getByText("grace-hub", { exact: true })).toBeVisible();

      await capture(desktop, "team-member-view");
      await window.getByRole("button", { name: "Disconnect GitHub", exact: true }).click();

      await expect(window.getByRole("button", { name: "Connect GitHub" })).toBeVisible();

      await window.getByRole("button", { name: "Sign out", exact: true }).click();

      await expect(window.getByText("You haven’t joined a team")).toBeVisible();

      const graceId = await signIn("grace@example.com");

      await window.getByRole("button", { name: "Sign out", exact: true }).click();

      await expect(window.getByText("You haven’t joined a team")).toBeVisible();

      await signIn("ada@example.com");
      await chooseRole(window, "Grace", "Admin");

      await expect(window.getByRole("combobox", { name: "Role of Grace" })).toContainText("Admin");

      await capture(desktop, "team-members");
      await setRole(adminSession, adaId, "member");
      await chooseRole(window, "Grace", "Member");

      await expect(window.getByRole("combobox")).toHaveCount(0);
      await expect(ada).toContainText("Member");

      const graceSession = await fetch(`${host.address}/v1/sign-in`, {
        method: "POST",
        body: JSON.stringify({
          email: "grace@example.com",
          password: teamPassword,
          deviceName: "Test",
        }),
      }).then((response) => response.json());

      await setRole(graceSession.token, adaId, "admin");
      await window.getByRole("link", { name: "Servers", exact: true }).click();
      await window.getByRole("link", { name: "Team", exact: true }).click();
      await window.getByRole("button", { name: "Remove Grace", exact: true }).click();
      const confirm = window.getByRole("alertdialog", {
        name: "Remove Grace from Kitchen?",
        exact: true,
      });

      await expect(confirm).toContainText("up to 15 minutes");

      await capture(desktop, "team-remove-member");
      await confirm.getByRole("button", { name: "Remove Grace", exact: true }).click();

      await expect(members.getByRole("listitem")).toHaveCount(1);

      const removed = await fetch(`${host.address}/v1/members/${graceId}`, {
        headers: { Authorization: `Bearer ${graceSession.token}` },
        method: "DELETE",
      });

      expect(removed.status).toBe(401);

      await desktop.close();
    };

    await use()
      .finally(() => host.stop())
      .finally(() => github.close());
  });
});
