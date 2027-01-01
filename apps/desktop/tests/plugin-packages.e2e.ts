import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { openInstalled, withDesktop } from "./desktop-fixture";

test("Marketplace > Plug-ins installs a package from a folder, explains a failed install, and removes it after confirmation", async () => {
  test.setTimeout(120_000);
  await withDesktop(async (desktop) => {
    const kit = test.info().outputPath("chef-shelf-kit");

    await mkdir(kit, { recursive: true });
    await writeFile(
      path.join(kit, "package.json"),
      JSON.stringify({
        name: "chef-shelf-kit",
        version: "1.4.0",
        type: "module",
        chef: { id: "shelf", name: "shelf", sdk: "^0.1.0", app: "shelf.js" },
      }),
    );

    await writeFile(path.join(kit, "shelf.js"), "export default () => {};\n");

    const window = await desktop.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });

    await openInstalled(window, "Plug-ins");

    await window.getByRole("button", { name: "Add plug-in", exact: true }).click();

    const dialog = window.getByRole("form", { name: "Add a plug-in", exact: true });
    const source = dialog.getByLabel("Source", { exact: true });

    await source.fill(path.join(kit, "missing"));
    await dialog.getByRole("button", { name: "Install", exact: true }).click();

    await expect(dialog.getByRole("alert")).toContainText("Nothing exists at");

    await source.fill(kit);
    await dialog.getByRole("button", { name: "Install", exact: true }).click();

    await expect(dialog).toBeHidden();

    const installed = window.getByRole("tabpanel", { name: "Marketplace" });
    const toggle = installed.getByRole("switch", { name: "Enable shelf", exact: true });

    await expect(toggle).toBeChecked();
    await expect(installed).toContainText("1.4.0");

    await desktop.screenshot(test.info().outputPath("plugin-package-installed.png"));

    await installed.getByRole("button", { name: "More actions for shelf", exact: true }).click();

    await expect(window.getByRole("menuitem", { name: "Copy source", exact: true })).toBeVisible();

    await expect(window.getByRole("menu")).toHaveCSS("opacity", "1");

    await desktop.screenshot(test.info().outputPath("plugin-row-menu.png"));
    await window.getByRole("menuitem", { name: "Remove…", exact: true }).click();

    const confirm = window.getByRole("alertdialog");

    await expect(confirm).toContainText("Remove chef-shelf-kit?");
    await expect(confirm).toContainText("nothing in it is deleted");

    await confirm.getByRole("button", { name: "Remove", exact: true }).click();

    await expect(confirm).toBeHidden();
    await expect(toggle).toHaveCount(0);
  });
});
