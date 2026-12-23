import { mkdir } from "node:fs/promises";
import path from "node:path";

import { MemberToken } from "@chef/protocol/team";
import { expect, test } from "@playwright/test";
import { Schema } from "effect";
import type { Page } from "playwright";

import { withDesktop } from "./desktop-fixture";
import { freePort } from "./free-port";
import { standaloneServer } from "./server-fixture";
import {
  capture,
  launchWithKeychain,
  openSettings,
  setUpOverHttp,
  teamHost,
  teamPassword,
} from "./team-fixture";

test("an owner links This computer and another server to the team, and unlinks them", async () => {
  test.setTimeout(240_000);

  await withDesktop(async (desktop) => {
    const directory = path.join(desktop.directory, "team-host");
    const port = await freePort();
    const server = await standaloneServer(path.join(desktop.directory, "server"));

    await mkdir(directory);
    const host = await teamHost(directory);

    const memberToken = async (session: string, audience: string) => {
      const response = await fetch(`${host.address}/v1/member-tokens`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session}` },
        body: JSON.stringify({ audience }),
      });

      return Schema.decodeUnknownSync(MemberToken)(await response.json()).token;
    };

    const admits = async (serverPort: number, token: string) => {
      const response = await fetch(`http://127.0.0.1:${serverPort}/v1/ws-ticket`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });

      return response.status;
    };

    const act = async (window: Page, name: string, item: string) => {
      await window.getByRole("button", { name: `Actions for ${name}`, exact: true }).click();
      await window.getByRole("menuitem", { name: item, exact: true }).click();
    };

    const use = async () => {
      await host.start();
      await server.start();
      const session = await setUpOverHttp(host);
      const window = await launchWithKeychain(desktop, { CHEF_DAEMON_TCP: `127.0.0.1:${port}` });

      await window.emulateMedia({ reducedMotion: "reduce" });
      await desktop.resize(1280, 800);

      const pairing = await server.pair();

      await window.evaluate(
        ({ address, code }) => globalThis.window.chef.addServer({ address, code, name: "Pantry" }),
        { address: pairing.url, code: pairing.code },
      );

      await openSettings(window, "Servers");
      const servers = window.getByRole("list", { name: "Servers", exact: true });
      const here = servers.getByRole("listitem", { name: "This computer", exact: true });
      const pantry = servers.getByRole("listitem", { name: "Pantry", exact: true });

      await expect(pantry).toContainText("Connected");
      await expect(here.getByRole("button", { name: "Actions for This computer" })).toHaveCount(0);

      await window.evaluate(
        ({ address, password }) =>
          globalThis.window.chef.enterTeam({
            type: "sign-in",
            address,
            email: "ada@example.com",
            password,
          }),
        { address: host.address, password: teamPassword },
      );

      await act(window, "This computer", "Link to Kitchen");

      await expect(here).toContainText("Linked to Kitchen");

      await act(window, "Pantry", "Link to Kitchen");

      await expect(pantry).toContainText("Linked to Kitchen");

      await capture(desktop, "servers-linked");

      const machine = await window.evaluate(async () => {
        const state = await globalThis.window.chef.connectionState();

        return state.environment?.environmentId ?? "";
      });

      const token = await memberToken(session, machine);

      expect(await admits(port, token)).toBe(200);
      expect(await admits(server.port, token)).toBe(401);

      await host.stop();

      expect(await admits(port, token)).toBe(200);

      await act(window, "This computer", "Unlink from Kitchen…");
      const confirm = window.getByRole("alertdialog", {
        name: "Unlink This computer from Kitchen?",
        exact: true,
      });

      await expect(confirm).toContainText("disconnected from this server at once");

      await capture(desktop, "server-unlink");

      await confirm.getByRole("button", { name: "Unlink", exact: true }).click();

      await expect(here).not.toContainText("Linked to");
      await expect(pantry).toContainText("Linked to Kitchen");

      expect(await admits(port, token)).toBe(401);

      await window.reload();

      await expect(pantry).toContainText("Linked to Kitchen");
      await expect(here).not.toContainText("Linked to");

      await desktop.close();
    };

    await use()
      .finally(() => server.stop())
      .finally(() => host.stop());
  });
});
