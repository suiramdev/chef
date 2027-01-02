import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { openInstalled } from "./desktop-fixture";
import { missionSidebar, openMissionTool } from "./mission-sidebar";
import { chooseModel, withModelDesktop } from "./model-fixture";
import { pairPhone } from "./phone-fixture";
import { install, writePlugin } from "./plugin-fixture";

const banner = `
import { definePlugin } from "@usechef/plugin-sdk/app";
import { Button } from "@usechef/ui/components/button";
import { useState } from "react";
import { jsx, jsxs } from "react/jsx-runtime";

export default definePlugin((chef) => {
  chef.component("desktop:app/Navigation#Navigation", ({ Original, props }) => {
    const [count, setCount] = useState(0);

    return jsxs("div", {
      style: { display: "contents" },
      children: [
        jsx(Original, { ...props }),
        jsx("div", {
          style: { position: "fixed", right: 24, bottom: 24, zIndex: 40 },
          children: jsx(Button, { onClick: () => setCount(count + 1), children: "Stirred " + count }),
        }),
      ],
    });
  });
});
`;

test("the desktop follows a phone that turns a plug-in off and on, and keeps unsent text and open files", async () => {
  test.setTimeout(240_000);
  await withModelDesktop(async (desktop, fixture) => {
    const repository = path.join(desktop.directory, "pantry");
    const git = (...args: string[]) =>
      execFileSync("git", [
        "-C",
        repository,
        "-c",
        "user.name=Chef",
        "-c",
        "user.email=chef@example.invalid",
        "-c",
        "commit.gpgsign=false",
        ...args,
      ]);

    await mkdir(repository);
    await writeFile(path.join(repository, "jam.txt"), "apricot\n");
    git("init", "--initial-branch=main");
    git("add", ".");
    git("commit", "-m", "Pantry");

    const folder = await writePlugin(desktop.directory, {
      id: "banner",
      name: "Banner",
      app: banner,
    });

    const { window } = await fixture.launch();
    const stirred = window.getByRole("button", { name: /^Stirred/ });
    const enabled = window.getByRole("switch", { name: "Enable Banner", exact: true });

    await window.emulateMedia({ reducedMotion: "reduce" });
    await window.evaluate(
      (source) =>
        globalThis.window.chef.request({
          type: "create-project",
          name: "Pantry",
          sources: [{ type: "local", path: source }],
        }),
      repository,
    );

    await openInstalled(window, "Plug-ins");
    await install(window, folder, "Banner");
    await stirred.click();

    const phone = await pairPhone(window);
    const heard = () => phone.pushes.filter(({ type }) => type === "plugins-changed").length;
    const turn = (on: boolean) =>
      phone.request({ type: "set-plugin-enabled", id: "banner", enabled: on });

    await enabled.click();

    await expect(stirred).toHaveCount(0);

    await enabled.click();
    await stirred.click();

    await expect(stirred).toHaveText("Stirred 1");

    const synced = await desktop.application().evaluateHandle(({ ipcMain }) => {
      const seen = { count: 0 };

      ipcMain.on("chef:plugins-ready", () => void seen.count++);

      return seen;
    });

    await expect(enabled).toBeEnabled();

    await window.getByRole("button", { name: "Refresh", exact: true }).click();

    await expect.poll(() => synced.evaluate(({ count }) => count)).toBeGreaterThan(0);
    await expect(stirred).toHaveText("Stirred 1");
    await expect.poll(heard).toBe(2);

    await window.evaluate(() => {
      location.hash = "/";
    });

    await chooseModel(window);
    await window.getByRole("combobox", { name: "Prompt", exact: true }).fill("Look at the jam");
    await window.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window.getByText("Fixture streamed reply.", { exact: true })).toBeVisible();

    const message = window.getByRole("combobox", { name: "Message", exact: true });

    await message.fill("Not sent yet");
    await turn(false);

    await expect(stirred).toHaveCount(0);
    await expect(message).toHaveText("Not sent yet");

    await turn(true);

    await expect(stirred).toHaveText("Stirred 0");
    await expect(message).toHaveText("Not sent yet");

    await openMissionTool(window, "Files");
    await missionSidebar(window).getByRole("treeitem", { name: "jam.txt", exact: true }).click();
    const jam = window.getByRole("region", { name: "File jam.txt", exact: true });
    const unsaved = missionSidebar(window).getByRole("treeitem", {
      name: "jam.txt, unsaved changes",
      exact: true,
    });

    const saveFirst = window.getByText("Save your open files first", { exact: true });

    await jam.locator(".view-lines").click();
    await window.keyboard.press("ControlOrMeta+A");
    await window.keyboard.type("plum");

    await expect(unsaved).toBeVisible();

    await turn(false);

    await expect(saveFirst).toBeVisible();
    await expect(stirred).toBeVisible();
    await expect(jam.locator(".view-lines")).toContainText("plum");

    await desktop.screenshot(test.info().outputPath("phone-turned-off.png"));
    await turn(true);

    await expect(saveFirst).toHaveCount(0);

    await turn(false);

    await expect(saveFirst).toBeVisible();

    await jam.getByRole("button", { name: "Save", exact: true }).click();

    await expect(unsaved).toHaveCount(0);

    await window.getByRole("button", { name: "Apply", exact: true }).click();

    await expect(stirred).toHaveCount(0);
    await expect(saveFirst).toHaveCount(0);

    const snapshot = await phone.request({ type: "snapshot" });

    if (snapshot.type !== "snapshot") throw new Error("Expected a snapshot");
    const workspace = snapshot.snapshot.missions[0]!.workspaces[0]!;

    expect(await readFile(path.join(workspace.workspacePath, "jam.txt"), "utf8")).toBe("plum");
    expect(heard()).toBe(7);

    await phone.request({ type: "set-plugin-safe-mode", on: true });
    await openInstalled(window, "Plug-ins");

    await expect(
      window.getByText("Another device turned them off.", { exact: false }),
    ).toBeVisible();

    const stillOff = await phone.request({ type: "plugins" });

    expect(stillOff.type === "plugins" && stillOff.daemonSafeMode?.reason).toBe("requested");

    await desktop.screenshot(test.info().outputPath("phone-safe-mode.png"));
    await window.getByRole("button", { name: "Turn plug-ins back on", exact: true }).click();

    await expect(window.getByText("Another device turned them off.", { exact: false })).toHaveCount(
      0,
    );

    await expect.poll(heard).toBe(9);

    phone.stop();
  });
});
