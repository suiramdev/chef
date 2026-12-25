import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { expect } from "@playwright/test";
import type { Page } from "playwright";

export async function writePlugin(
  directory: string,
  { id, name, app }: { id: string; name: string; app: string },
): Promise<string> {
  const folder = path.join(directory, id);

  await mkdir(path.join(folder, "dist"), { recursive: true });
  await writeFile(
    path.join(folder, "package.json"),
    JSON.stringify({
      name: `chef-${id}`,
      version: "1.0.0",
      chef: { id, name, sdk: "^0.1.0", app: "dist/app.js" },
    }),
  );

  await writeFile(path.join(folder, "dist", "app.js"), app);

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
