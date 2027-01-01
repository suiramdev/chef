import { execFileSync } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { missionSidebar, openMissionTool } from "./mission-sidebar";
import { chooseModel, withModelDesktop } from "./model-fixture";
import { lastUserText } from "./model-server";

const request = async (window: Page, command: Parameters<Window["chef"]["request"]>[0]) =>
  window.evaluate((sent) => globalThis.window.chef.request(sent), command);

const pixel = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

const badge =
  '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="120"><rect width="240" height="120" rx="16" fill="#3b82f6"/><circle cx="120" cy="60" r="36" fill="#fde047"/></svg>\n';

test("the file explorer browses a workspace, opens text in Monaco and shows images and other files outside it", async () => {
  test.setTimeout(120_000);
  await withModelDesktop(async (desktop, fixture) => {
    fixture.server.script(
      (sent) => sent.kind === "conversation" && lastUserText(sent).includes("fixture:files"),
      () => ({ text: "Files ready." }),
    );

    const repository = path.join(desktop.directory, "pantry");
    const git = (...args: string[]) => execFileSync("git", ["-C", repository, ...args]);

    execFileSync("git", ["init", "--initial-branch=main", repository]);
    await mkdir(path.join(repository, "src", "recipes"), { recursive: true });
    await writeFile(
      path.join(repository, "src", "recipes", "jam.ts"),
      'export const jam: string = "apricot";\n',
    );

    await writeFile(path.join(repository, "package.json"), '{ "name": "pantry" }\n');
    await writeFile(path.join(repository, "pixel.png"), pixel);
    await writeFile(path.join(repository, "badge.svg"), badge);
    await writeFile(path.join(repository, "broken.png"), "not an image");
    await writeFile(path.join(repository, "data.bin"), Buffer.from([0, 1, 2, 3]));
    git("add", ".");
    git(
      "-c",
      "user.name=Chef",
      "-c",
      "user.email=chef@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-m",
      "Pantry",
    );

    const { window } = await fixture.launch();

    await window.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });

    const created = await request(window, {
      type: "create-project",
      name: "Pantry",
      sources: [{ type: "local", path: repository }],
    });

    if (created.type !== "project-created") throw new Error("Expected a real Project");

    await window.getByRole("link", { name: "New mission", exact: true }).click();
    await chooseModel(window);
    await window.getByRole("combobox", { name: "Prompt", exact: true }).click();
    await window.keyboard.type("look at the files fixture:files");
    await window.getByRole("button", { name: "Start mission", exact: true }).click();

    await expect(window.getByRole("article", { name: "Agent message", exact: true })).toContainText(
      "Files ready.",
      { timeout: 30_000 },
    );

    const missionId = new URL(window.url()).hash.split("/").at(-1)?.split("?")[0];
    const reply = await request(window, { type: "snapshot" });

    if (reply.type !== "snapshot") throw new Error("Expected snapshot");
    const workspace = reply.snapshot.missions.find((item) => item.id === missionId)?.workspaces[0];

    if (!workspace) throw new Error("Expected a workspace");

    await openMissionTool(window, "Files");
    const tree = missionSidebar(window).getByRole("tree", { name: "pantry files", exact: true });
    const item = (name: string) => tree.getByRole("treeitem", { name, exact: true });
    const monaco = window.locator(".monaco-editor");
    const tokenColors = () =>
      window
        .locator(".view-line span span")
        .evaluateAll(
          (tokens) => new Set(tokens.map((token) => getComputedStyle(token).color)).size,
        );

    await expect(tree.getByRole("treeitem")).toHaveText([
      "src",
      "badge.svg",
      "broken.png",
      "data.bin",
      "package.json",
      "pixel.png",
    ]);

    await item("src").focus();
    await window.keyboard.press("ArrowRight");

    await expect(item("recipes")).toBeVisible();

    await window.keyboard.press("ArrowRight");
    await window.keyboard.press("ArrowRight");

    await expect(item("jam.ts")).toBeVisible();

    await window.keyboard.press("ArrowRight");

    await expect(item("jam.ts")).toBeFocused();

    await window.keyboard.press("Enter");

    const jam = window.getByRole("region", { name: "File src/recipes/jam.ts", exact: true });

    await expect(jam.locator(".view-lines")).toContainText("apricot");
    await expect.poll(tokenColors).toBeGreaterThan(1);
    await expect(item("jam.ts")).toHaveAttribute("aria-selected", "true");

    await desktop.screenshot(test.info().outputPath("file-code.png"));

    await window.emulateMedia({ colorScheme: "dark" });

    await expect(monaco.first()).toHaveClass(/vs-dark/);
    await expect.poll(tokenColors).toBeGreaterThan(1);

    await desktop.screenshot(test.info().outputPath("file-code-dark.png"));
    await window.emulateMedia({ colorScheme: "light" });

    await writeFile(
      path.join(workspace.workspacePath, "src", "recipes", "jam.ts"),
      'export const jam: string = "quince";\n',
    );

    await missionSidebar(window)
      .getByRole("button", { name: "Refresh files", exact: true })
      .click();

    await expect(jam.locator(".view-lines")).toContainText("quince");

    const jamPath = path.join(workspace.workspacePath, "src", "recipes", "jam.ts");
    const dirtyJam = item("jam.ts, unsaved changes");
    const replaceText = async (text: string) => {
      await jam.locator(".view-lines").click();
      await window.keyboard.press("ControlOrMeta+A");
      await window.keyboard.type(text);
    };

    await replaceText("// plum");

    await expect(dirtyJam).toBeVisible();

    await desktop.screenshot(test.info().outputPath("file-unsaved.png"));
    await window.keyboard.press("ControlOrMeta+S");

    await expect(item("jam.ts")).toBeVisible();
    await expect.poll(() => readFile(jamPath, "utf8")).toBe("// plum");
    await expect(
      missionSidebar(window).getByRole("tab", { name: "Changes, 1", exact: true }),
    ).toBeVisible();

    await replaceText("// cherry");
    await item("package.json").click();

    await expect(window.locator(".view-lines")).toContainText("pantry");

    await dirtyJam.click();

    await expect(jam.locator(".view-lines")).toContainText("cherry");

    await writeFile(jamPath, "// changed by an agent");
    await jam.getByRole("button", { name: "Save", exact: true }).click();

    await expect(jam.getByRole("alert")).toContainText("changed on disk");
    expect(await readFile(jamPath, "utf8")).toBe("// changed by an agent");

    await desktop.screenshot(test.info().outputPath("file-conflict.png"));
    await jam.getByRole("button", { name: "Discard changes", exact: true }).click();

    await expect(jam.locator(".view-lines")).toContainText("changed by an agent");
    await expect(item("jam.ts")).toBeVisible();

    await replaceText("// fig");
    await writeFile(jamPath, "// changed again");
    await jam.getByRole("button", { name: "Save", exact: true }).click();
    await jam.getByRole("button", { name: "Overwrite", exact: true }).click();

    await expect.poll(() => readFile(jamPath, "utf8")).toBe("// fig");
    await expect(item("jam.ts")).toBeVisible();

    await replaceText("// pear");
    await rm(jamPath);
    await jam.getByRole("button", { name: "Save", exact: true }).click();

    await expect(jam.getByRole("alert")).toContainText("deleted on disk");

    await jam.getByRole("button", { name: "Save anyway", exact: true }).click();

    await expect.poll(() => readFile(jamPath, "utf8").catch(() => null)).toBe("// pear");
    await expect(item("jam.ts")).toBeVisible();

    await replaceText("// never saved");

    await expect(dirtyJam).toBeVisible();

    window.on("dialog", () => undefined);

    await desktop.application().evaluate(({ dialog, BrowserWindow }) => {
      const original = dialog.showMessageBoxSync;

      dialog.showMessageBoxSync = () => {
        dialog.showMessageBoxSync = original;
        process.env.CHEF_TEST_UNSAVED_PROMPT = "shown";

        return 0;
      };

      BrowserWindow.getAllWindows()[0]?.close();
    });

    await expect
      .poll(() => desktop.application().evaluate(() => process.env.CHEF_TEST_UNSAVED_PROMPT))
      .toBe("shown");

    await jam.getByRole("button", { name: "Discard changes", exact: true }).click();

    await expect(jam.locator(".view-lines")).toContainText("pear");

    await item("package.json").click();

    await expect(window.locator(".view-lines")).toContainText("pantry");

    await item("pixel.png").click();

    await expect(window.getByRole("img", { name: "pixel.png", exact: true })).toBeVisible();
    await expect(window.getByText("1 × 1", { exact: true })).toBeVisible();
    await expect(monaco).toHaveCount(0);

    await item("badge.svg").click();

    await expect(window.getByRole("img", { name: "badge.svg", exact: true })).toBeVisible();
    await expect(window.getByText("240 × 120", { exact: true })).toBeVisible();
    await expect(monaco).toHaveCount(0);

    await desktop.screenshot(test.info().outputPath("file-image.png"));

    for (const name of ["broken.png", "data.bin"]) {
      await item(name).click();

      await expect(
        window
          .getByRole("region", { name: `File ${name}`, exact: true })
          .getByText("No preview for this file", { exact: true }),
      ).toBeVisible();

      await expect(monaco).toHaveCount(0);
    }

    await desktop.screenshot(test.info().outputPath("file-no-preview.png"));

    await window.getByRole("button", { name: "Close file", exact: true }).click();

    await expect(item("data.bin")).toBeFocused();

    await window.getByRole("combobox", { name: "Message", exact: true }).click();

    await expect(window.getByRole("combobox", { name: "Message", exact: true })).toBeFocused();
  });
});
