import { type ChildProcess, execFileSync, spawnSync } from "node:child_process";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { expect } from "@playwright/test";
import {
  _electron as electron,
  type ElectronApplication,
  type Locator,
  type Page,
} from "playwright";

import { agentEnvironment } from "./model-server";

export interface DesktopFixture {
  directory: string;
  dataDirectory: string;
  projectsDirectory: string;
  launch(environment?: Record<string, string | undefined>): Promise<Page>;
  application(): ElectronApplication;
  resize(width: number, height: number, zoomFactor?: number): Promise<void>;
  screenshot(destination: string, clip?: Pick<Locator, "boundingBox">): Promise<void>;
  captureExternalLinks(run: (opened: () => Promise<string[]>) => Promise<void>): Promise<string[]>;
  close(): Promise<void>;
  stopDaemon(): Promise<void>;
}

export const chefCatalog = path.resolve(__dirname, "../../../node_modules/chef-catalog");

export const downloadedMarketplace = (dataDirectory: string) =>
  path.join(dataDirectory, "marketplace-catalog");

export async function setApprovalMode(window: Page, approvalMode: "ask" | "auto") {
  await window.evaluate(async (mode) => {
    const reply = await globalThis.window.chef.request({ type: "snapshot" });

    if (reply.type !== "snapshot") throw new Error("Expected snapshot");
    await globalThis.window.chef.request({
      type: "set-thread-settings",
      settings: { ...reply.snapshot.threadSettings, approvalMode: mode },
    });
  }, approvalMode);
}

export async function openFooterLink(scope: Page | Locator, name: "Analytics" | "Settings") {
  await scope
    .getByRole("navigation", { name: "Shortcuts", exact: true })
    .getByRole("link", { name, exact: true })
    .click();
}

export async function openInstalled(window: Page, section: "Agents" | "Skills" | "Plug-ins") {
  await window
    .getByRole("navigation", { name: "Shortcuts", exact: true })
    .getByRole("link", { name: "Marketplace", exact: true })
    .click();

  await window
    .getByRole("navigation", { name: "Marketplace", exact: true })
    .getByRole("link", { name: section, exact: true })
    .click();

  await window.getByRole("tab", { name: /^Installed/ }).click();
}

function isErrno(cause: unknown): cause is NodeJS.ErrnoException {
  return cause instanceof Error && Object.hasOwn(cause, "code");
}

const endWindowsTree = (pid: number) =>
  spawnSync("taskkill.exe", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore" });

export function killTree(child: ChildProcess): void {
  if (process.platform === "win32" && child.pid !== undefined) endWindowsTree(child.pid);
  else child.kill("SIGKILL");
}

export function endDaemon(pid: number): void {
  try {
    process.kill(pid, 0);

    if (process.platform === "win32") endWindowsTree(pid);
    else process.kill(pid, "SIGTERM");
  } catch (error) {
    if (!(isErrno(error) && error.code === "ESRCH")) throw error;
  }
}

const coldStartTimeout = 30_000;

const softwareRendering = process.platform === "linux" ? ["--disable-gpu"] : [];

function runningFrom(packageDirectory: string): string[] {
  if (process.platform === "win32") return [];

  return execFileSync("ps", ["-axww", "-o", "pid=,args="], { encoding: "utf8" })
    .split("\n")
    .filter((line) => line.includes(packageDirectory));
}

export async function expectNoPaneScrollAbove(region: Locator, pane: Locator) {
  const boundary = await pane.elementHandle();

  if (!boundary) throw new Error("Expected a mounted pane");

  await expect
    .poll(() =>
      region.evaluate((element, paneElement) => {
        let scrollOwners = 0;

        for (let parent = element.parentElement; parent; parent = parent.parentElement) {
          if (
            parent.scrollHeight > parent.clientHeight + 1 &&
            /^(auto|scroll)$/.test(getComputedStyle(parent).overflowY)
          ) {
            scrollOwners++;
          }

          if (parent === paneElement) return scrollOwners;
        }

        throw new Error("Expected the scrolling region inside its pane");
      }, boundary),
    )
    .toBe(0);
}

export async function expectReachableWithoutScrolling(control: Locator) {
  await expect(control).toBeInViewport();
  await expect
    .poll(() =>
      control.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const hit = document.elementFromPoint(
          rect.left + rect.width / 2,
          rect.top + rect.height / 2,
        );

        return (
          rect.left >= 0 &&
          rect.right <= innerWidth &&
          rect.top >= 0 &&
          rect.bottom <= innerHeight &&
          !!hit &&
          element.contains(hit)
        );
      }),
    )
    .toBe(true);
}

export async function withDesktop(
  run: (fixture: DesktopFixture) => Promise<void>,
  options: { symlinkDataDirectory?: boolean } = {},
): Promise<void> {
  const directory = await realpath(await mkdtemp(path.join(tmpdir(), "chef-projects-e2e-")));
  const physicalDataDirectory = path.join(directory, "data");
  const dataDirectory = options.symlinkDataDirectory
    ? path.join(directory, "data-link")
    : physicalDataDirectory;

  const projectsDirectory = path.join(directory, "projects");
  const packageName = `Chef-${process.platform}-${process.arch}`;
  const packageDirectory = path.join(directory, packageName);
  const executable =
    process.platform === "darwin"
      ? path.join("Chef.app", "Contents", "MacOS", "Chef")
      : process.platform === "win32"
        ? "Chef.exe"
        : "Chef";

  let app: ElectronApplication | undefined;
  let child: ReturnType<ElectronApplication["process"]> | undefined;
  const stopDaemon = async () => {
    const lock = await readFile(path.join(dataDirectory, "daemon.lock"), "utf8").catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return undefined;
        throw error;
      },
    );

    if (lock === undefined) return;
    const pid = Number(lock);

    if (!Number.isSafeInteger(pid) || pid <= 0 || pid === process.pid)
      throw new Error("Invalid fixture daemon PID");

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
        {
          timeout: 30_000,
          message: `Owned daemon ${pid} in ${directory} must exit before fixture removal`,
        },
      )
      .toBe(true);
  };

  try {
    await mkdir(physicalDataDirectory);
    await cp(path.join(chefCatalog, "marketplace"), downloadedMarketplace(physicalDataDirectory), {
      recursive: true,
    });

    if (options.symlinkDataDirectory) await symlink(physicalDataDirectory, dataDirectory, "dir");
    await cp(path.join(process.cwd(), "out", packageName), packageDirectory, {
      recursive: true,
      verbatimSymlinks: true,
    });

    await run({
      directory,
      dataDirectory,
      projectsDirectory,
      launch: async (environment = {}) => {
        const env: Record<string, string> = {};

        // SAFETY: the agents Chef starts read model-provider credentials from the environment; a developer's real keys must never configure a provider or reach the network in a test.
        for (const [key, value] of Object.entries(process.env)) {
          if (
            value !== undefined &&
            !/^(ANTHROPIC_|AWS_|GOOGLE_|GCLOUD_|CLOUDSDK_|AZURE_|OPENAI_)|(_API_KEY|_AUTH_TOKEN|_OAUTH_TOKEN|_ACCESS_TOKEN)$|^(COPILOT_GITHUB_TOKEN|HF_TOKEN)$/i.test(
              key,
            )
          )
            env[key] = value;
        }

        Object.assign(env, agentEnvironment(dataDirectory));
        env.CHEF_DATA_DIR = dataDirectory;
        env.CHEF_SECRET_STORE = "file";
        env.CHEF_CONNECTOR_CATALOG_URL = "http://127.0.0.1:9/catalog.json";
        env.CHEF_MARKETPLACE_URL = "http://127.0.0.1:9/marketplace.json";
        env.CHEF_HIDE_WINDOW = "1";
        env.CHEF_ONBOARDING = "0";
        env.CHEF_TOOLS_PATH_ONLY = "1";
        env.CHEF_PROJECTS_DIR = projectsDirectory;
        env.GH_CONFIG_DIR = path.join(directory, "gh");
        env.GLAB_CONFIG_DIR = path.join(directory, "glab");
        env.HOME = path.join(directory, "home");
        env.USERPROFILE = env.HOME;

        if (process.platform === "win32") delete env.HOME;
        env.XDG_CONFIG_HOME = path.join(directory, "config");
        env.APPDATA = env.XDG_CONFIG_HOME;
        env.XDG_DATA_HOME = path.join(directory, "share");
        env.LOCALAPPDATA = env.XDG_DATA_HOME;

        for (const [key, value] of Object.entries(environment)) {
          if (value === undefined) delete env[key];
          else env[key] = value;
        }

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
        const options: Parameters<typeof electron.launch>[0] = {
          executablePath: path.join(packageDirectory, executable),
          args: [
            `--user-data-dir=${path.join(dataDirectory, "profile")}`,
            "--mute-audio",
            "--use-mock-keychain",
            ...softwareRendering,
          ],
          cwd: packageDirectory,
          env,
        };

        // SAFETY: opt-in showcase recording; normal runs never record.
        if (process.env.CHEF_E2E_VIDEO_DIR)
          options.recordVideo = {
            dir: process.env.CHEF_E2E_VIDEO_DIR,
            size: { width: 1280, height: 800 },
          };

        app = await electron.launch(options);
        child = app.process();

        const window = await app.firstWindow();

        await expect(window.locator("#main-content")).toHaveAttribute("aria-busy", "false", {
          timeout: coldStartTimeout,
        });

        return window;
      },
      application: () => {
        if (!app) throw new Error("Desktop is not running");

        return app;
      },
      resize: async (width, height, zoomFactor = 1) => {
        if (!app) throw new Error("Desktop is not running");
        const page = await app.firstWindow();
        const nativeWindow = await app.browserWindow(page);

        try {
          const target = await nativeWindow.evaluate(
            (browserWindow, bounds) => {
              browserWindow.setMinimumSize(320, 320);
              browserWindow.setSize(bounds.width, bounds.height);
              browserWindow.webContents.setZoomFactor(bounds.zoomFactor);
              const content = browserWindow.getContentBounds();

              return {
                content,
                zoom: browserWindow.webContents.getZoomFactor(),
                bounds: browserWindow.getBounds(),
                offscreen: browserWindow.webContents.isOffscreen(),
              };
            },
            { width, height, zoomFactor },
          );

          // SAFETY: a hidden window renders offscreen at a device scale of 1 whatever the display's scale, so on a HiDPI display the page never reaches the display's ratio.
          const scale = target.offscreen
            ? 1
            : await app.evaluate(
                ({ screen }, bounds) => screen.getDisplayMatching(bounds).scaleFactor,
                target.bounds,
              );

          await page.waitForFunction(
            (viewport) =>
              innerWidth === viewport.width &&
              innerHeight === viewport.height &&
              Math.abs(devicePixelRatio - viewport.dpr) < 0.01,
            {
              width: Math.round(target.content.width / target.zoom),
              height: Math.round(target.content.height / target.zoom),
              dpr: scale * target.zoom,
            },
          );
        } finally {
          await nativeWindow.dispose();
        }
      },
      screenshot: async (destination, clip) => {
        if (!app) throw new Error("Desktop is not running");
        const page = await app.firstWindow();
        const nativeWindow = await app.browserWindow(page);

        try {
          await page.evaluate(
            () =>
              new Promise<void>((resolve) =>
                requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
              ),
          );

          const bounds = clip ? await clip.boundingBox() : null;

          if (clip && !bounds) throw new Error("Expected a visible screenshot crop");
          const viewportWidth = await page.evaluate(() => innerWidth);
          const png = await nativeWindow.evaluate(
            async (browserWindow, crop) => {
              const image = await browserWindow.webContents.capturePage();

              if (!crop.bounds) return image.toPNG().toString("base64");
              const scale = image.getSize().width / crop.viewportWidth;

              return image
                .crop({
                  x: Math.floor(crop.bounds.x * scale),
                  y: Math.floor(crop.bounds.y * scale),
                  width: Math.ceil(crop.bounds.width * scale),
                  height: Math.ceil(crop.bounds.height * scale),
                })
                .toPNG()
                .toString("base64");
            },
            { bounds, viewportWidth },
          );

          await mkdir(path.dirname(destination), { recursive: true });
          await writeFile(destination, Buffer.from(png, "base64"));
        } finally {
          await nativeWindow.dispose();
        }
      },
      captureExternalLinks: async (run) => {
        if (!app) throw new Error("Desktop is not running");
        const capture = await app.evaluateHandle(({ shell }) => {
          const urls: string[] = [];
          const original = shell.openExternal;
          shell.openExternal = async (url) => {
            urls.push(url);
          };

          return {
            urls,
            restore: () => {
              shell.openExternal = original;
            },
          };
        });

        try {
          await run(() => capture.evaluate((recording) => recording.urls));

          return await capture.evaluate((recording) => recording.urls);
        } finally {
          try {
            await capture.evaluate((recording) => recording.restore());
          } finally {
            await capture.dispose();
          }
        }
      },
      close: async () => {
        if (!app) throw new Error("Desktop is not running");
        const exited = once(app.process(), "exit");
        await app.evaluate(({ BrowserWindow }) => {
          setImmediate(() => BrowserWindow.getAllWindows().forEach((window) => window.close()));
        });

        const [code, signal] = await exited;

        expect(code).toBe(0);
        expect(signal).toBeNull();

        app = undefined;
        child = undefined;
      },
      stopDaemon,
    });
  } finally {
    try {
      if (child && child.exitCode === null && child.signalCode === null) {
        const exited = once(child, "exit");
        killTree(child);
        await exited;
      }
    } finally {
      await stopDaemon();

      await expect
        .poll(() => runningFrom(packageDirectory), {
          timeout: 30_000,
          message: `Chromium's helper processes write caches in ${directory} until they exit, so they must exit before fixture removal`,
        })
        .toEqual([]);

      await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
    }
  }
}
