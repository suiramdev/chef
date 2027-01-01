import { execFileSync } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect, test } from "@playwright/test";
import type { Page } from "playwright";

import { choosePi, piFixtureModel, withPiDesktop } from "./pi-fixture";

const careful = { id: "fixture-sonnet", name: "Fixture Sonnet", reasoning: true };

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

async function snapshot(window: Page) {
  const reply = await request(window, { type: "snapshot" });

  if (reply.type !== "snapshot") throw new Error("Expected snapshot");
  return reply.snapshot;
}

test("a project's defaults apply in the composer until the user picks by hand, start its missions, and fall back when the model is gone", async () => {
  test.setTimeout(150_000);
  await withPiDesktop(
    async (desktop, pi) => {
      const prompt = "fixture:project-defaults";
      const asked = pi.server.script(prompt, (_sent, step) =>
        step === 0
          ? { toolCall: { name: "bash", arguments: { command: "printf project-default" } } }
          : { text: "Done with the project's settings." },
      );

      let { window } = await pi.launch();

      await window.emulateMedia({ reducedMotion: "reduce" });

      const create = async (name: string) => {
        const checkout = path.join(desktop.directory, "projects", name);

        await mkdir(checkout, { recursive: true });
        execFileSync("git", ["-C", checkout, "init", "--initial-branch=main"]);
        execFileSync("git", [
          "-C",
          checkout,
          "-c",
          "user.name=Chef",
          "-c",
          "user.email=chef@example.invalid",
          "commit",
          "--allow-empty",
          "-m",
          "Initial",
        ]);

        const reply = await request(window, {
          type: "create-project",
          name,
          sources: [{ type: "local", path: checkout }],
        });

        if (reply.type !== "project-created") throw new Error("Expected a Project");
        return reply.projectId;
      };

      const production = await create("Production");

      await create("Personal");

      const openDefaults = () =>
        window.evaluate((id) => {
          globalThis.window.location.hash = `#/settings/projects/${id}`;
        }, production);

      await openDefaults();
      const section = window.getByRole("region", { name: "New missions", exact: true });
      const choose = async (label: string, option: string) => {
        await section.getByRole("combobox", { name: label, exact: true }).click();
        await window.getByRole("option", { name: option, exact: true }).click();

        await expect(section.getByRole("combobox", { name: label, exact: true })).toContainText(
          option,
        );

        await expect(window.getByRole("listbox")).toHaveCount(0);
      };

      await expect(section.getByRole("combobox", { name: "Effort" })).toBeDisabled();
      await expect(section.getByRole("button").first()).toContainText(
        `Use default (${piFixtureModel.name})`,
      );

      await expect(section.getByRole("combobox", { name: "Approve agent actions" })).toContainText(
        "Use default (Auto)",
      );

      await desktop.screenshot(test.info().outputPath("project-settings-default.png"), section);

      await section.getByRole("button").first().click();
      const picker = window.getByRole("dialog", { name: "Choose model", exact: true });

      await picker.getByRole("combobox", { name: "Search models" }).fill(careful.name);
      await picker
        .getByRole("option", { name: new RegExp(`^${careful.name}`) })
        .first()
        .click();

      await expect(section.getByRole("combobox", { name: "Effort" })).toBeEnabled();

      await choose("Effort", "High");
      await choose("Approve agent actions", "Ask");
      await choose("Workspace", "Existing checkout");
      await desktop.screenshot(test.info().outputPath("project-settings-set.png"), section);

      await window.getByRole("link", { name: "New mission", exact: true }).first().click();
      const form = window.getByRole("form", { name: "New mission", exact: true });
      const page = window.getByRole("region", { name: "New mission", exact: true });
      const model = form.getByRole("button", { name: /^Model: / });
      const workspace = page.getByRole("button", { name: /^Workspace: / });
      const pickProject = async (name: string) => {
        await page.getByRole("combobox", { name: "Project", exact: true }).click();
        await window.getByRole("option", { name, exact: true }).click();

        await expect(window.getByRole("listbox")).toHaveCount(0);
      };

      await pickProject("Personal");

      await expect(model).toHaveAccessibleName(new RegExp(piFixtureModel.name));
      await expect(workspace).toHaveAccessibleName("Workspace: New worktree");
      await expect(form.getByText(/^Approvals: /)).toHaveCount(0);

      await pickProject("Production");

      await expect(model).toHaveAccessibleName(new RegExp(careful.name));
      await expect(model).toContainText("High");
      await expect(workspace).toHaveAccessibleName("Workspace: Existing checkout");
      await expect(form.getByText("Approvals: Ask", { exact: true })).toBeVisible();

      await desktop.screenshot(test.info().outputPath("composer-project-defaults.png"));

      await form.getByLabel("Prompt", { exact: true }).fill(prompt);
      await form.getByRole("button", { name: "Start mission", exact: true }).click();
      const approval = window.getByRole("region", { name: "Agent approval", exact: true });

      await approval.getByRole("button", { name: "Allow once", exact: true }).click();

      await expect(
        window.getByRole("article", { name: "Agent message", exact: true }).last(),
      ).toContainText("Done with the project's settings.", { timeout: 20_000 });

      expect(asked.requests[0]).toMatchObject({ model: careful.id, reasoningEffort: "high" });
      expect((await snapshot(window)).missions).toMatchObject([
        { mode: "checkout", approvalMode: "ask", effort: "high" },
      ]);

      await window.getByRole("link", { name: "New mission", exact: true }).first().click();
      await pickProject("Personal");
      await choosePi(window, form);
      await workspace.click();
      await window.getByRole("menuitemradio", { name: "New worktree", exact: true }).click();
      await pickProject("Production");

      await expect(form.getByText("Approvals: Ask", { exact: true })).toBeVisible();
      await expect(model).toHaveAccessibleName(new RegExp(piFixtureModel.name));
      await expect(workspace).toHaveAccessibleName("Workspace: New worktree");

      const account = (await snapshot(window)).agentAccounts.find(
        (item) => item.harnessId === "pi",
      );

      if (!account) throw new Error("Expected the Pi account");

      await request(window, {
        type: "set-agent-account-models",
        agentAccountId: account.id,
        models: [
          {
            id: `fixture/${careful.id}`,
            name: null,
            custom: false,
            favorite: false,
            enabled: false,
          },
        ],
      });

      await desktop.close();
      ({ window } = await pi.launch());
      await window.emulateMedia({ reducedMotion: "reduce" });
      await openDefaults();

      const reopened = window.getByRole("region", { name: "New missions", exact: true });

      await expect(reopened.getByRole("alert")).toContainText("isn't available");
      await expect(reopened.getByRole("combobox", { name: "Workspace" })).toContainText(
        "Existing checkout",
      );

      await desktop.screenshot(
        test.info().outputPath("project-settings-model-missing.png"),
        reopened,
      );

      await window.getByRole("link", { name: "New mission", exact: true }).first().click();
      const again = window.getByRole("region", { name: "New mission", exact: true });

      await again.getByRole("combobox", { name: "Project", exact: true }).click();
      await window.getByRole("option", { name: "Production", exact: true }).click();

      await expect(window.getByRole("listbox")).toHaveCount(0);
      await expect(
        again.getByText(`This project's model, ${careful.name}, isn't available.`),
      ).toBeVisible();

      await expect(again.getByRole("button", { name: /^Model: / })).toHaveAccessibleName(
        new RegExp(piFixtureModel.name),
      );

      await again.getByLabel("Prompt", { exact: true }).fill("Carry on.");

      await expect(again.getByRole("button", { name: "Start mission", exact: true })).toBeEnabled();

      await desktop.screenshot(test.info().outputPath("composer-model-missing.png"));
    },
    { models: [piFixtureModel, careful] },
  );
});
