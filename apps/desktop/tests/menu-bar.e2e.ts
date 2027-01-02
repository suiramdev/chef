import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import { expect, test } from "@playwright/test";

import { withDesktop } from "./desktop-fixture";

test.skip(process.platform !== "darwin", "The menu bar item is macOS only");

test("Settings hide the menu bar item, and the open window rejoins a daemon restarted from the menu", async () => {
  test.setTimeout(180_000);
  await withDesktop(async (desktop) => {
    const window = await desktop.launch();
    const script = path.join(
      desktop.directory,
      `Chef-darwin-${process.arch}`,
      "Chef.app/Contents/Resources/dist/menu-bar/status-item.js",
    );

    const items = async () => {
      const { stdout } = await promisify(execFile)("/bin/ps", ["-axo", "command="]);

      return stdout.split("\n").filter((line) => line.includes(script)).length;
    };

    const daemon = () => readFile(path.join(desktop.dataDirectory, "daemon.lock"), "utf8");
    const pid = await daemon();
    const toggle = window.getByRole("switch", { name: "Show Chef in the menu bar" });

    await expect.poll(items).toBe(1);

    await window.evaluate(() => {
      location.hash = "#/settings/general";
    });

    await expect(toggle).toBeChecked();

    await desktop.screenshot(test.info().outputPath("menu-bar-setting.png"));
    await toggle.click();

    await expect(toggle).not.toBeChecked();
    await expect.poll(items).toBe(0);

    const restarted = path.join(desktop.directory, "restarted");

    await writeFile(
      script,
      `ObjC.import("Foundation");
globalThis.run = () => {
  const input = $.NSFileHandle.fileHandleWithStandardInput;
  const marker = ${JSON.stringify(restarted)};
  const received = Number(input.availableData.length);
  if (received > 0 && !$.NSFileManager.defaultManager.fileExistsAtPath(marker)) {
    $("1").writeToFileAtomicallyEncodingError(marker, true, $.NSUTF8StringEncoding, null);
    $.NSFileHandle.fileHandleWithStandardOutput.writeData(
      $("restart\\n").dataUsingEncoding($.NSUTF8StringEncoding),
    );
  } else $("2").writeToFileAtomicallyEncodingError(marker, true, $.NSUTF8StringEncoding, null);
  while (Number(input.availableData.length) > 0);
};
`,
    );

    await toggle.click();

    await expect.poll(() => readFile(restarted, "utf8").catch(() => "")).toBe("2");
    await expect(window.getByText("Connection lost")).toHaveCount(0);
    await expect(toggle).toBeChecked();
    expect(await daemon()).toBe(pid);

    await toggle.click();

    await expect(toggle).not.toBeChecked();
    await expect.poll(items).toBe(0);
  });
});
