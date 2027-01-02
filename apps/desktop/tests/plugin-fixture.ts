import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import type { DesktopFixture } from "./desktop-fixture";
import { chefAccount, fixtureModelId } from "./model-fixture";

export async function writePlugin(
  directory: string,
  { id, name, ...parts }: { id: string; name: string; app?: string; daemon?: string },
): Promise<string> {
  const folder = path.join(directory, id);
  const written = Object.entries(parts);
  const files = Object.fromEntries(written.map(([part]) => [part, `dist/${part}.js`]));

  await mkdir(path.join(folder, "dist"), { recursive: true });
  await writeFile(
    path.join(folder, "package.json"),
    JSON.stringify({
      name: `chef-${id}`,
      version: "1.0.0",
      type: "module",
      chef: { id, name, sdk: "^0.1.0", ...files },
    }),
  );

  await Promise.all(
    written.map(([part, code]) => writeFile(path.join(folder, "dist", `${part}.js`), code)),
  );

  return folder;
}

export async function install(window: Page, source: string, name: string) {
  await window.getByRole("button", { name: "Add plug-in", exact: true }).first().click();
  await window.getByLabel("Source", { exact: true }).fill(source);
  await window.getByRole("button", { name: "Install", exact: true }).click();

  await expect(window.getByRole("switch", { name: `Enable ${name}`, exact: true })).toBeChecked({
    timeout: 20_000,
  });
}

export const request = (window: Page, command: Command): Promise<Reply> =>
  window.evaluate((value) => globalThis.window.chef.request(value), command);

export async function startMission(window: Page, name: string): Promise<string> {
  const { id } = await chefAccount(window);
  const started = await request(window, {
    type: "start-mission",
    projectId: null,
    agentAccountId: id,
    mode: "worktree",
    prompt: `Cook: ${name}`,
    context: { mentions: [], attachmentIds: [] },
    model: fixtureModelId,
    effort: null,
    approvalMode: "auto",
  });

  if (started.type !== "mission-started")
    throw new Error(`Expected a mission: ${JSON.stringify(started)}`);

  await expect
    .poll(async () => {
      const reply = await request(window, { type: "snapshot" });

      return (
        reply.type === "snapshot" &&
        reply.snapshot.activity.length === 0 &&
        reply.snapshot.missions.find((mission) => mission.id === started.missionId)?.name
      );
    })
    .toBe("Fixture conversation");

  await request(window, { type: "rename-mission", missionId: started.missionId, name });

  return started.missionId;
}

export const goTo = (window: Page, hash: string) =>
  window.evaluate((value) => {
    location.hash = value;
  }, hash);

export async function captureThemes(
  window: Page,
  desktop: DesktopFixture,
  name: string,
  restore?: () => Promise<void>,
): Promise<void> {
  for (const colorScheme of ["light", "dark"] as const) {
    await window.emulateMedia({ reducedMotion: "reduce", colorScheme });

    await expect(window.locator("html")).toHaveClass(
      colorScheme === "dark" ? /(^|\s)dark(\s|$)/ : /^(?!.*\bdark\b)/,
    );

    await expect(window.locator("[data-sonner-toast]")).toHaveCount(0, { timeout: 15_000 });

    await restore?.();
    await desktop.screenshot(test.info().outputPath(`${name}-${colorScheme}.png`));
  }

  await window.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
}

export const clickAppMenu = (desktop: DesktopFixture, id: string) =>
  desktop.application().evaluate(({ Menu }, item) => {
    const found = Menu.getApplicationMenu()?.getMenuItemById(item);

    if (!found?.visible) throw new Error(`The app menu has no ${item}`);
    found.click();
  }, id);
