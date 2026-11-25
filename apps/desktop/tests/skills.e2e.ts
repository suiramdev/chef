import { execFileSync } from "node:child_process";
import { access, mkdir, readFile, symlink } from "node:fs/promises";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { withPiDesktop } from "./pi-fixture";

test("Settings > Skills creates, edits and deletes a skill the composer can mention", async () => {
  test.skip(process.platform === "win32", "Uses an isolated POSIX executable PATH");
  await withPiDesktop(async (desktop, pi) => {
    const binDirectory = path.join(desktop.directory, "bin");
    await mkdir(binDirectory);
    await symlink(process.execPath, path.join(binDirectory, "node"));
    const git = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    await symlink(git, path.join(binDirectory, "git"));
    const repository = path.join(desktop.directory, "kitchen");
    execFileSync(git, ["init", "--initial-branch=main", repository]);

    const { window } = await pi.launch({
      PATH: binDirectory,
      CHEF_NODE_EXECUTABLE: process.execPath,
    });

    const project = await window.evaluate(
      (repositoryPath) =>
        globalThis.window.chef.request({
          type: "create-project",
          name: "Kitchen",
          sources: [{ type: "local", path: repositoryPath }],
        }),
      repository,
    );

    if (project.type !== "project-created") throw new Error("Expected a real Project");

    await window.getByRole("link", { name: "Settings", exact: true }).click();
    await window.getByRole("link", { name: "Skills", exact: true }).click();

    await expect(window.getByRole("heading", { name: "Skills", level: 1 })).toBeVisible();
    await expect(window.getByText("skills.sh actions are unavailable")).toBeVisible();
    await expect(window.getByRole("button", { name: "Add from skills.sh" })).toBeDisabled();

    const installed = window.getByRole("region", { name: "Installed", exact: true });
    const skillsDirectory = path.join(desktop.dataDirectory, "skills", ".agents", "skills");

    await expect(installed).toContainText(`Stored in ${skillsDirectory}.`);

    const builtin = installed.getByRole("listitem").filter({ hasText: "manage-agents" });

    await expect(builtin).toContainText("Built-in");
    await expect(builtin.getByRole("button")).toHaveCount(0);

    await window.getByRole("button", { name: "New skill", exact: true }).click();
    const create = window.getByRole("form", { name: "New skill", exact: true });

    await create.getByLabel("Name", { exact: true }).fill("plate check");
    await create.getByLabel("Description", { exact: true }).fill("Check plating: rims and garnish");
    await create.getByLabel("Instructions", { exact: true }).fill("# Plating\n\nWipe every rim.");
    await create.getByRole("button", { name: "Create skill", exact: true }).click();

    await expect(create.getByText(/^Start with a letter or number/)).toBeVisible();
    await expect(create.getByLabel("Name", { exact: true })).toBeFocused();

    await create.getByLabel("Name", { exact: true }).fill("plate-check");
    await create.getByRole("button", { name: "Create skill", exact: true }).click();

    await expect(create).toHaveCount(0);

    const userSkills = window.getByRole("list", { name: "Installed skills", exact: true });
    const row = userSkills.getByRole("listitem").filter({ hasText: "plate-check" });

    await expect(row).toContainText("Local");
    await expect(row).toContainText("Check plating: rims and garnish");

    const skillFile = path.join(skillsDirectory, "plate-check", "SKILL.md");

    expect(await readFile(skillFile, "utf8")).toBe(
      '---\nname: plate-check\ndescription: "Check plating: rims and garnish"\n---\n# Plating\n\nWipe every rim.\n',
    );

    await desktop.screenshot(test.info().outputPath("skills-settings.png"));

    await row.getByRole("button", { name: "Edit plate-check", exact: true }).click();
    const edit = window.getByRole("form", { name: "Edit plate-check", exact: true });

    await expect(edit.getByLabel("Instructions", { exact: true })).toHaveValue(
      "# Plating\n\nWipe every rim.\n",
    );

    await edit.getByLabel("Description", { exact: true }).fill("Check every plate before service");
    await edit.getByRole("button", { name: "Save", exact: true }).click();

    await expect(edit).toHaveCount(0);
    await expect(row).toContainText("Check every plate before service");

    await window.getByRole("link", { name: "Chef home", exact: true }).click();
    const form = window.getByRole("form", { name: "New mission", exact: true });
    const prompt = form.getByLabel("Prompt", { exact: true });

    await expect(form.getByRole("button", { name: /^Model: Fixture Lab/ })).toBeVisible();

    await prompt.pressSequentially("/plate");

    await expect(
      window
        .getByRole("listbox", { name: "Skills and actions" })
        .getByRole("option", { name: /plate-check/ }),
    ).toBeVisible();

    await prompt.press("Escape");
    await window.getByRole("link", { name: "Settings", exact: true }).click();
    await window.getByRole("link", { name: "Skills", exact: true }).click();
    await row.getByRole("button", { name: "More actions for plate-check", exact: true }).click();
    await window.getByRole("menuitem", { name: "Delete…", exact: true }).click();
    await window
      .getByRole("alertdialog")
      .getByRole("button", { name: "Delete", exact: true })
      .click();

    await expect(row).toHaveCount(0);
    await expect(access(path.dirname(skillFile))).rejects.toThrow();
  });
});
