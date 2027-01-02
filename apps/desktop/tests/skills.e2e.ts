import { execFileSync } from "node:child_process";
import { access, mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import type { SkillListScope } from "@chef/protocol";
import { expect, test } from "@playwright/test";

import { openInstalled } from "./desktop-fixture";
import { withModelDesktop } from "./model-fixture";

test("Marketplace > Skills lists project skills to turn off, and creates, edits and deletes a skill the composer can mention", async () => {
  test.skip(process.platform === "win32", "Uses an isolated POSIX executable PATH");
  await withModelDesktop(async (desktop, fixture) => {
    const binDirectory = path.join(desktop.directory, "bin");
    await mkdir(binDirectory);
    await symlink(process.execPath, path.join(binDirectory, "node"));
    const git = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    await symlink(git, path.join(binDirectory, "git"));
    const repository = path.join(desktop.directory, "kitchen");
    execFileSync(git, ["init", "--initial-branch=main", repository]);
    const projectSkill = path.join(repository, ".agents", "skills", "mise-en-place");
    await mkdir(projectSkill, { recursive: true });
    await writeFile(
      path.join(projectSkill, "SKILL.md"),
      "---\nname: mise-en-place\ndescription: Set every station before service\n---\nLay out the knives.\n",
    );

    const { window } = await fixture.launch({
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

    await openInstalled(window, "Skills");

    await expect(window.getByRole("heading", { name: "Skills", level: 1 })).toBeVisible();
    await expect(window.getByText("Can’t add from skills.sh")).toBeVisible();

    const skillsDirectory = path.join(desktop.dataDirectory, "skills", ".agents", "skills");

    const builtin = window
      .getByRole("region", { name: "Built into Chef", exact: true })
      .getByRole("listitem")
      .filter({ hasText: "manage-agents" });

    await expect(builtin).toContainText("Built-in");
    await expect(builtin.getByRole("button")).toHaveCount(0);
    await expect(builtin.getByRole("switch", { name: "Enable manage-agents" })).toBeChecked();

    const projectRow = window
      .getByRole("list", { name: "From your projects", exact: true })
      .getByRole("listitem")
      .filter({ hasText: "mise-en-place" });

    const projectSwitch = projectRow.getByRole("switch", { name: "Enable mise-en-place" });

    await expect(projectRow).toContainText("Kitchen");
    await expect(projectRow).toContainText("Set every station before service");
    await expect(projectRow).toContainText(projectSkill);
    await expect(projectSwitch).toBeChecked();

    await desktop.screenshot(test.info().outputPath("project-skills.png"));
    await projectSwitch.click();

    await expect(projectSwitch).not.toBeChecked();
    await expect(
      window.evaluate(() => globalThis.window.chef.request({ type: "skill-catalog" })),
    ).resolves.toMatchObject({
      catalog: {
        skills: expect.arrayContaining([
          expect.objectContaining({ name: "mise-en-place", enabled: false }),
        ]),
      },
    });

    const listed = (scope: SkillListScope | undefined) =>
      window.evaluate(async (projectScope) => {
        const response = await globalThis.window.chef.request({
          type: "list-skills",
          scope: projectScope,
        });

        return response.type === "skills" ? response.skills.map((skill) => skill.name) : [];
      }, scope);

    const kitchenScope: SkillListScope = {
      type: "project",
      projectId: project.projectId,
      missionId: null,
    };

    await expect(listed(kitchenScope)).resolves.not.toContain("mise-en-place");

    await projectSwitch.click();

    await expect(projectSwitch).toBeChecked();
    await expect(listed(kitchenScope)).resolves.toContain("mise-en-place");
    await expect(listed(undefined)).resolves.not.toContain("mise-en-place");

    await window.getByRole("button", { name: "Add skill", exact: true }).click();

    await expect(
      window.getByRole("menuitem", { name: "From skills.sh or Git", exact: true }),
    ).toBeDisabled();

    await window.getByRole("menuitem", { name: "Write a skill", exact: true }).click();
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

    const userSkills = window.getByRole("list", { name: "Added by you", exact: true });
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

    await expect(form.getByRole("button", { name: /^Model: OpenCode/ })).toBeVisible();

    await prompt.pressSequentially("/plate");

    await expect(
      window
        .getByRole("listbox", { name: "Skills, connectors and actions" })
        .getByRole("option", { name: /plate-check/ }),
    ).toBeVisible();

    await prompt.press("Escape");
    await prompt.press("ControlOrMeta+a");
    await prompt.press("Backspace");

    await expect(prompt).toHaveText("");

    await prompt.pressSequentially("/mise");

    await expect(
      window
        .getByRole("listbox", { name: "Skills, connectors and actions" })
        .getByRole("option", { name: /mise-en-place/ }),
    ).toBeVisible();

    await prompt.press("Escape");
    await openInstalled(window, "Skills");
    await row.getByRole("button", { name: "More actions for plate-check", exact: true }).click();
    await window.getByRole("menuitem", { name: "Delete…", exact: true }).click();
    await window
      .getByRole("alertdialog")
      .getByRole("button", { name: "Delete", exact: true })
      .click();

    await expect(window.getByRole("alertdialog")).toHaveCount(0);
    await expect(row).toHaveCount(0);
    await expect(access(path.dirname(skillFile))).rejects.toThrow();
  });
});
