import { createHash } from "node:crypto";
import { once } from "node:events";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

import { decodeResponse, protocolVersion, type Response } from "@chef/protocol";
import { test, expect } from "@playwright/test";
import { _electron as electron, type ElectronApplication } from "playwright";
import WebSocket from "ws";

import { endDaemon, killTree, openFooterLink } from "./desktop-fixture";

const desktopRoot = process.cwd();
const packageName = `Chef-${process.platform}-${process.arch}`;

const executableName =
  process.platform === "darwin"
    ? path.join("Chef.app", "Contents", "MacOS", "Chef")
    : process.platform === "win32"
      ? "Chef.exe"
      : "Chef";

function isErrno(cause: unknown): cause is NodeJS.ErrnoException {
  return cause instanceof Error && Object.hasOwn(cause, "code");
}

async function snapshotFromSocket(socketPath: string): Promise<string> {
  const ws = new WebSocket("ws://localhost/", {
    createConnection: () => createConnection(socketPath),
  });

  try {
    const opened = Promise.withResolvers<void>();
    ws.once("open", opened.resolve);
    ws.once("error", opened.reject);
    await opened.promise;
    const reply = Promise.withResolvers<Response>();
    ws.once("message", (message) => {
      try {
        reply.resolve(decodeResponse(JSON.parse(message.toString())));
      } catch (error) {
        reply.reject(error);
      }
    });

    ws.once("error", reply.reject);
    ws.send(JSON.stringify({ id: "after-close", command: { type: "snapshot" } }));
    const response = await reply.promise;

    if (response.type === "error") throw new Error(response.message);
    if (response.type !== "snapshot") throw new Error("Expected snapshot response");
    return response.snapshot.machine.id;
  } finally {
    if (ws.readyState === WebSocket.OPEN) ws.close();
  }
}

async function stopDaemon(dataDir: string): Promise<void> {
  const contents = await readFile(path.join(dataDir, "daemon.lock"), "utf8").catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return undefined;
      throw error;
    },
  );

  if (contents === undefined) return;
  const pid = Number(contents);

  if (!Number.isSafeInteger(pid) || pid <= 0 || pid === process.pid) {
    throw new Error("Invalid test daemon PID");
  }

  endDaemon(pid);

  await expect
    .poll(
      () => {
        try {
          process.kill(pid, 0);

          return false;
        } catch (error) {
          if (isErrno(error) && error.code === "ESRCH") return true;
          throw error;
        }
      },
      { timeout: 30_000, message: "Test daemon must exit before removing its files" },
    )
    .toBe(true);
}

test("packaged local daemon survives desktop close and keeps machine identity", async () => {
  test.setTimeout(120_000);
  const testDir = await mkdtemp(path.join(tmpdir(), "chef-desktop-e2e-"));
  const dataDir = path.join(testDir, "data");
  const packageDir = path.join(testDir, packageName);

  const socketPath =
    process.platform === "win32"
      ? `\\\\.\\pipe\\chef-${createHash("sha256").update(dataDir).digest("hex").slice(0, 16)}`
      : path.join(dataDir, "daemon.sock");

  let app: ElectronApplication | undefined;
  const env: Record<string, string> = {};

  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) env[key] = value;
  }

  env.CHEF_DATA_DIR = dataDir;
  env.CHEF_SECRET_STORE = "file";
  env.CHEF_CONNECTOR_CATALOG_URL = "http://127.0.0.1:9/catalog.json";
  env.CHEF_MARKETPLACE_URL = "http://127.0.0.1:9/marketplace.json";
  env.CHEF_UPDATE_URL = "http://127.0.0.1:9/releases";
  env.CHEF_HIDE_WINDOW = "1";
  env.CHEF_ONBOARDING = "0";
  env.CHEF_PROJECTS_DIR = path.join(testDir, "projects");
  env.GH_CONFIG_DIR = path.join(testDir, "gh");
  env.GLAB_CONFIG_DIR = path.join(testDir, "glab");
  env.HOME = path.join(testDir, "home");
  env.USERPROFILE = env.HOME;

  if (process.platform === "win32") delete env.HOME;
  env.XDG_CONFIG_HOME = path.join(testDir, "config");
  env.APPDATA = env.XDG_CONFIG_HOME;
  env.XDG_DATA_HOME = path.join(testDir, "share");
  env.LOCALAPPDATA = env.XDG_DATA_HOME;

  for (const key of [
    "GH_TOKEN",
    "GITHUB_TOKEN",
    "GITLAB_TOKEN",
    "GITEA_TOKEN",
    "GITEA_INSTANCE_URL",
    "GITEA_INSTANCE_SSH_HOST",
    "GITEA_INSTANCE_INSECURE",
    "GITEA_SERVER_URL",
    "GITEA_SERVER_TOKEN",
    "GITEA_SERVER_USER",
    "GITEA_SERVER_PASSWORD",
    "GITEA_SERVER_OTP",
    "GITEA_SCOPES",
    "FJ_FALLBACK_HOST",
  ])
    delete env[key];

  delete env.ELECTRON_RENDERER_URL;
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.NODE_PATH;
  delete env.NODE_OPTIONS;
  const launchDesktop = () =>
    electron.launch({
      executablePath: path.join(packageDir, executableName),
      args: [`--user-data-dir=${path.join(dataDir, "electron-profile")}`, "--mute-audio"],
      cwd: packageDir,
      env,
    });

  try {
    await cp(path.join(desktopRoot, "out", packageName), packageDir, {
      recursive: true,
      verbatimSymlinks: true,
    });

    app = await launchDesktop();
    let window = await app.firstWindow();

    await window.getByRole("button", { name: "Add project", exact: true }).click();
    const createDrawer = window.getByRole("dialog", { name: "Add project", exact: true });

    await expect(
      createDrawer
        .getByRole("group", { name: "Repository source" })
        .getByRole("button", { name: "Local", exact: true }),
    ).toBeVisible();

    await createDrawer.getByLabel("Project name").fill("sample-project");
    await window.keyboard.press("Meta+b");

    await expect(window.getByText("chef.")).toBeVisible();
    await expect(createDrawer.getByLabel("Project name")).toBeFocused();

    await createDrawer.getByRole("button", { name: "Create project", exact: true }).click();

    await expect(createDrawer).toBeHidden();

    const projectHeading = window.getByRole("heading", {
      name: "sample-project",
      level: 1,
      exact: true,
    });

    await expect(projectHeading).toBeVisible();
    await expect(window.getByText("No repositories yet", { exact: true })).toBeVisible();

    const projectUrl = window.url();

    expect(new URL(projectUrl).hash).toMatch(/^#\/settings\/projects\/[0-9a-f-]+$/);
    await expect(window.getByRole("link", { name: "Projects", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );

    await window.getByRole("link", { name: "Back to projects", exact: true }).click();
    const projectRow = window
      .getByRole("list", { name: "Projects" })
      .getByRole("link", { name: "sample-project", exact: true });

    await expect(projectRow).toBeVisible();

    await window.goBack();

    await expect(projectHeading).toBeVisible();

    await window.goForward();

    await expect(projectRow).toBeVisible();

    await window.evaluate(() => {
      location.hash = "/settings/projects/not-a-project";
    });

    await expect(window.getByRole("alert")).toBeVisible();

    await window.getByRole("link", { name: "Back to projects", exact: true }).click();

    await expect(projectRow).toBeVisible();

    await window.getByRole("link", { name: "Appearance", exact: true }).click();
    const initiallyDark = await window
      .locator("html")
      .evaluate((element) => element.classList.contains("dark"));

    const flippedTheme = window
      .getByRole("group", { name: "Color theme" })
      .getByRole("button", { name: initiallyDark ? "Light" : "Dark", exact: true });

    await flippedTheme.click();

    await expect
      .poll(() => window.locator("html").evaluate((element) => element.classList.contains("dark")))
      .toBe(!initiallyDark);

    await window.reload();

    await expect
      .poll(() => window.locator("html").evaluate((element) => element.classList.contains("dark")))
      .toBe(!initiallyDark);

    await expect(flippedTheme).toHaveAttribute("aria-pressed", "true");

    await window.getByRole("link", { name: "Exit settings", exact: true }).click();

    const newMission = window
      .getByRole("navigation", { name: "Main", exact: true })
      .getByRole("link", { name: "New mission", exact: true });

    await newMission.click();
    const missionForm = window.getByRole("form", { name: "New mission", exact: true });
    await window.getByRole("combobox", { name: "Project", exact: true }).click();
    await window.getByRole("option", { name: "sample-project", exact: true }).click();

    const prompt = missionForm.getByLabel("Prompt", { exact: true });

    await expect(prompt).toBeVisible();
    await expect(window.getByText("chef.")).toBeVisible();

    await prompt.click();
    await window.keyboard.press("Meta+b");

    await expect(window.getByText("chef.")).toBeVisible();
    await expect(prompt).toBeFocused();

    await expect(async () => {
      await prompt.blur();
      await window.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );

      expect(await prompt.evaluate((element) => element === document.activeElement)).toBe(false);
    }, "The editor can take focus back while it settles its selection").toPass({ timeout: 10_000 });

    await window.keyboard.press("Meta+b");

    await expect(window.getByText("chef.")).toBeHidden();

    await window.keyboard.press("Meta+b");

    await expect(window.getByText("chef.")).toBeVisible();
    await expect(missionForm.getByRole("button", { name: /^Model: / })).toBeVisible();

    await expect(
      missionForm.getByRole("button", { name: "Start mission", exact: true }),
    ).toBeVisible();

    await expect(
      missionForm.getByRole("combobox", { name: "Repository", exact: true }),
    ).toHaveCount(0);

    const sampleProject = window.getByRole("button", { name: "sample-project", exact: true });
    const noMissions = window.getByText("No missions yet", { exact: true });

    await expect(sampleProject).toHaveAttribute("aria-expanded", "false");

    await sampleProject.click();

    await expect(sampleProject).toHaveAttribute("aria-expanded", "true");
    await expect(noMissions).toBeVisible();

    await sampleProject.click();

    await expect(noMissions).toBeHidden();

    await window.getByRole("button", { name: "Toggle sidebar" }).click();

    await expect(window.getByText("chef.")).toBeHidden();

    await window.keyboard.press("Meta+b");

    await expect(window.getByText("chef.")).toBeVisible();

    await window.keyboard.press("Meta+b");

    await expect(window.getByText("chef.")).toBeHidden();

    await sampleProject.click();

    await expect(window.getByText("chef.")).toBeVisible();
    await expect(noMissions).toBeVisible();

    const nativeWindow = await app.browserWindow(window);

    try {
      await nativeWindow.evaluate((browserWindow) => browserWindow.setSize(720, 600));
    } finally {
      await nativeWindow.dispose();
    }

    await window.waitForFunction(() => globalThis.innerWidth <= 720);
    const mobileNavigation = window.getByRole("dialog", { name: "Navigation" });
    await window.getByRole("button", { name: "Toggle sidebar" }).click();

    await expect(mobileNavigation).toBeVisible();

    await openFooterLink(mobileNavigation, "Settings");

    await expect(mobileNavigation).toBeHidden();

    const machineId = await window.getByTestId("machine-id").innerText();
    const connection = await window.evaluate(() => globalThis.window.chef.connectionState());

    expect(connection).toMatchObject({
      connected: true,
      daemonOutdated: false,
      incompatible: null,
      environment: {
        protocolVersion,
        environmentId: machineId,
        managed: false,
        scopes: ["admin"],
        capabilities: { hello: true, "engine:chef": true },
      },
    });

    await window.getByRole("button", { name: "Toggle sidebar" }).click();
    await mobileNavigation.getByRole("link", { name: "Projects", exact: true }).click();

    await expect(mobileNavigation).toBeHidden();

    await projectRow.click();
    await window.reload();

    await expect(projectHeading).toBeVisible();

    const desktopExited = once(app.process(), "exit");
    await app.evaluate(({ BrowserWindow }) => {
      setImmediate(() => {
        for (const browserWindow of BrowserWindow.getAllWindows()) browserWindow.close();
      });
    });

    const [exitCode, signal] = await desktopExited;

    expect(exitCode).toBe(0);
    expect(signal).toBeNull();

    app = undefined;

    expect(await snapshotFromSocket(socketPath)).toBe(machineId);

    app = await launchDesktop();
    window = await app.firstWindow();

    await expect(
      window.getByRole("heading", { name: "sample-project", level: 1, exact: true }),
    ).toBeVisible();

    await expect(window).toHaveURL(projectUrl);
    await expect
      .poll(() => window.locator("html").evaluate((element) => element.classList.contains("dark")))
      .toBe(!initiallyDark);

    await window.getByRole("link", { name: "General", exact: true }).click();

    await expect(window.getByTestId("machine-id")).toHaveText(machineId);

    const machineName = window.getByTestId("machine-name");
    const originalName = await machineName.innerText();
    const renameMachine = window.getByRole("button", { name: `Rename ${originalName}` });

    await renameMachine.click();
    const nameField = window.getByLabel("Name for this computer", { exact: true });

    await expect(nameField).toBeFocused();
    await expect(nameField).toHaveValue(originalName);

    await nameField.press("Escape");

    await expect(renameMachine).toBeFocused();

    await renameMachine.click();
    await nameField.fill("   ");
    await window.getByRole("button", { name: "Save name", exact: true }).click();

    await expect(window.getByRole("alert")).toHaveText("Enter a name between 1 and 64 characters.");
    await expect(nameField).toBeFocused();

    await nameField.fill("Studio Mac");
    await nameField.press("Enter");

    await expect(machineName).toHaveText("Studio Mac");
    await expect(window.getByRole("button", { name: "Rename Studio Mac" })).toBeFocused();

    await window.reload();

    await expect(machineName).toHaveText("Studio Mac");

    await stopDaemon(dataDir);

    const serviceConnection = window.getByRole("region", {
      name: "Service connection",
      exact: true,
    });

    await expect(serviceConnection).toHaveCount(1);
    await expect(serviceConnection.getByRole("status")).toBeVisible();
    await expect(window.getByRole("button", { name: "Reconnect", exact: true })).toHaveCount(1);
    await expect(window.getByTestId("machine-id")).toHaveText(machineId);

    await serviceConnection.getByRole("button", { name: "Reconnect", exact: true }).click();

    await expect(serviceConnection).toBeHidden();
    await expect(window.getByTestId("machine-id")).toHaveText(machineId);
    await expect
      .poll(() =>
        window.evaluate(async () => (await globalThis.window.chef.connectionState()).environment),
      )
      .toMatchObject({ environmentId: machineId, machine: { name: "Studio Mac" } });

    await window.getByRole("link", { name: "Projects", exact: true }).click();

    await expect(
      window
        .getByRole("list", { name: "Projects" })
        .getByRole("link", { name: "sample-project", exact: true }),
    ).toBeVisible();
  } finally {
    try {
      const child = app?.process();

      if (child && child.exitCode === null && child.signalCode === null) {
        const exited = once(child, "exit");
        killTree(child);
        await exited;
      }
    } finally {
      try {
        await stopDaemon(dataDir);
      } finally {
        await rm(testDir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
      }
    }
  }
});
