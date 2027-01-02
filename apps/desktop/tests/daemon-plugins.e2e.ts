import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { openInstalled } from "./desktop-fixture";
import { chooseModel, withModelDesktop } from "./model-fixture";

const app = `
import { definePlugin } from "@usechef/plugin-sdk/app";
import { Button } from "@usechef/ui/components/button";
import { useEffect, useState } from "react";
import { jsx, jsxs } from "react/jsx-runtime";

export default definePlugin((chef) => {
  const watchers = new Set();
  chef.on("stirred", (total) => { for (const watch of watchers) watch(total); });

  chef.component("desktop:app/Navigation#Navigation", ({ Original, props }) => {
    const [total, setTotal] = useState("cold");

    useEffect(() => {
      watchers.add(setTotal);
      return () => { watchers.delete(setTotal); };
    }, []);

    return jsxs("div", {
      style: { display: "contents" },
      children: [
        jsx(Original, { ...props }),
        jsx("div", {
          style: { position: "fixed", right: 24, bottom: 24, zIndex: 40 },
          children: jsx(Button, {
            onClick: async () => { sessionStorage.setItem("answer", await chef.call("stir", 2)); },
            children: "Pot: " + total,
          }),
        }),
      ],
    });
  });
});
`;

const daemon = `
import { definePlugin } from "@usechef/plugin-sdk/daemon";

export default definePlugin((chef) => {
  chef.operation("mission.start", (next, mission) => {
    if (mission.prompt.includes("burn")) throw new Error("Nothing burns here");
    return next(mission);
  });
  chef.method("stir", async (by) => {
    const total = ((await chef.storage.get("total")) ?? 0) + by;
    await chef.storage.set("total", total);
    chef.emit("stirred", total);
    return "stirred " + total;
  });
});
`;

test("a plug-in's daemon part answers its interface, stops a mission by name, and its data is deleted on request", async () => {
  test.setTimeout(180_000);
  await withModelDesktop(async (desktop, fixture) => {
    const folder = path.join(desktop.directory, "pot");

    await mkdir(folder);
    await writeFile(
      path.join(folder, "package.json"),
      JSON.stringify({
        name: "chef-pot",
        version: "1.0.0",
        type: "module",
        chef: { id: "pot", name: "Pot", sdk: "^0.1.0", app: "app.js", daemon: "daemon.js" },
      }),
    );

    await writeFile(path.join(folder, "app.js"), app);
    await writeFile(path.join(folder, "daemon.js"), daemon);

    const { window } = await fixture.launch();

    await window.emulateMedia({ reducedMotion: "reduce" });
    await openInstalled(window, "Plug-ins");

    const install = async () => {
      await window.getByRole("button", { name: "Add plug-in", exact: true }).first().click();
      await window.getByLabel("Source", { exact: true }).fill(folder);
      await window.getByRole("button", { name: "Install", exact: true }).click();
    };

    await install();
    const pot = window.getByRole("button", { name: /^Pot: / });

    await expect(pot).toHaveText("Pot: cold");

    await pot.click();

    await expect(pot).toHaveText("Pot: 2");
    await expect
      .poll(() => window.evaluate(() => sessionStorage.getItem("answer")))
      .toBe("stirred 2");

    const row = window.getByRole("tabpanel").getByRole("listitem").filter({ hasText: "Pot" });

    await expect(row).toContainText("Interface · Local service · Local folder · 1.0.0");

    await window.getByRole("tab", { name: "New mission", exact: true }).click();
    const form = window.getByRole("form", { name: "New mission", exact: true });

    await chooseModel(window, form);
    await form.getByLabel("Prompt", { exact: true }).fill("Please burn the toast");
    await form.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window.getByText("Pot stopped this: Nothing burns here").first()).toBeVisible();
    await expect(form.getByLabel("Prompt", { exact: true })).toHaveText("Please burn the toast");

    await desktop.screenshot(test.info().outputPath("mission-stopped.png"));
    await window.getByRole("tab", { name: "Marketplace", exact: true }).click();
    await row.getByRole("button", { name: "More actions for Pot", exact: true }).click();
    await window.getByRole("menuitem", { name: "Remove…", exact: true }).click();

    const removal = window.getByRole("alertdialog");
    const alsoData = removal.getByRole("checkbox", {
      name: "Also delete any data and secrets it saved",
      exact: true,
    });

    await expect(alsoData).not.toBeChecked();

    await alsoData.click();

    await expect(alsoData).toBeChecked();

    await desktop.screenshot(test.info().outputPath("remove-plugin.png"));
    await removal.getByRole("button", { name: "Remove", exact: true }).click();

    await expect(pot).toHaveCount(0);

    await install();
    await pot.click();

    await expect(pot).toHaveText("Pot: 2");

    await desktop.close();
    await desktop.stopDaemon();
    await writeFile(
      path.join(desktop.dataDirectory, "plugin-starts.json"),
      JSON.stringify({ starts: 2, plugin: "pot" }),
    );

    const again = await desktop.launch();

    await expect(
      again.getByText("Plug-ins are off in Chef’s local service", { exact: true }).first(),
    ).toBeVisible();

    await openInstalled(again, "Plug-ins");
    const back = again.getByRole("button", { name: "Turn plug-ins back on", exact: true });

    await desktop.screenshot(test.info().outputPath("daemon-safe-mode.png"));
    await back.click();

    await expect(back).toHaveCount(0);

    await again.getByRole("button", { name: /^Pot: / }).click();

    await expect(again.getByRole("button", { name: /^Pot: / })).toHaveText("Pot: 4");
  });
});
