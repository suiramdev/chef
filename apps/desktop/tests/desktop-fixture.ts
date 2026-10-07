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

interface DesktopFixture {
  directory: string;
  dataDirectory: string;
  projectsDirectory: string;
  launch(environment?: Record<string, string | undefined>): Promise<Page>;
  resize(width: number, height: number, zoomFactor?: number): Promise<void>;
  screenshot(destination: string, clip?: Locator): Promise<void>;
  captureExternalLinks(run: (opened: () => Promise<string[]>) => Promise<void>): Promise<string[]>;
  close(): Promise<void>;
  stopDaemon(): Promise<void>;
  mainStderr(): string;
}

function isErrno(cause: unknown): cause is NodeJS.ErrnoException {
  return cause instanceof Error && Object.hasOwn(cause, "code");
}

/** Pane chrome must not become a second vertical scroll owner around its content. */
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

/** Unlike scrollIntoView, this cannot conceal a composer clipped by an outer pane. */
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
  options: { symlinkDataDirectory?: boolean; captureMainStderr?: boolean } = {},
): Promise<void> {
  // Chef reports canonical paths; macOS tmpdir is a symlink into /private.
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
  const mainStderrChunks: string[] | undefined = options.captureMainStderr ? [] : undefined;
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

    try {
      process.kill(pid, "SIGTERM");
    } catch (error) {
      if (!(isErrno(error) && error.code === "ESRCH")) throw error;
    }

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
        { message: `Owned daemon ${pid} in ${directory} must exit before fixture removal` },
      )
      .toBe(true);
  };

  try {
    await mkdir(physicalDataDirectory);

    // Status discovery may now reach the installed Codex app-server. Both
    // selector forms stay owned and explicitly exclude the user's Keychain.
    for (const profile of [path.join(directory, "codex"), path.join(directory, "home", ".codex")]) {
      await mkdir(profile, { recursive: true, mode: 0o700 });
      await writeFile(
        path.join(profile, "config.toml"),
        'cli_auth_credentials_store="file"\nmcp_oauth_credentials_store="file"\n',
      );
    }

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

        // Native statuses must never inspect the test runner's credentials or profile routing.
        for (const [key, value] of Object.entries(process.env)) {
          if (
            value !== undefined &&
            !/^(ANTHROPIC_|CLAUDE_|AWS_|GOOGLE_|GCLOUD_|CLOUDSDK_|AZURE_|OPENAI_|CODEX_|CCR_)/i.test(
              key,
            )
          )
            env[key] = value;
        }

        env.CHEF_DATA_DIR = dataDirectory;
        env.CHEF_HIDE_WINDOW = "1";
        env.CHEF_PROJECTS_DIR = projectsDirectory;
        // The drawer browses forges on open; keep the user's accounts out of the run.
        env.GH_CONFIG_DIR = path.join(directory, "gh");
        env.GLAB_CONFIG_DIR = path.join(directory, "glab");
        env.HOME = path.join(directory, "home");
        env.USERPROFILE = env.HOME;
        env.XDG_CONFIG_HOME = path.join(directory, "config");
        env.APPDATA = env.XDG_CONFIG_HOME;
        env.XDG_DATA_HOME = path.join(directory, "share");
        env.LOCALAPPDATA = env.XDG_DATA_HOME;
        env.CLAUDE_CONFIG_DIR = path.join(directory, "claude");
        env.ANTHROPIC_CONFIG_DIR = path.join(directory, "anthropic");
        env.CLAUDE_SECURESTORAGE_CONFIG_DIR = path.join(directory, "claude-secure-storage");
        env.CODEX_HOME = path.join(directory, "codex");

        // Explicit synthetic overrides can exercise absent and empty native selectors too.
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
        app = await electron.launch({
          executablePath: path.join(packageDirectory, executable),
          args: [`--user-data-dir=${path.join(dataDirectory, "profile")}`],
          cwd: packageDirectory,
          env,
        });

        if (mainStderrChunks)
          app.process().stderr?.on("data", (chunk: Buffer | string) => {
            mainStderrChunks.push(chunk.toString());
          });

        const window = await app.firstWindow();

        await expect(window.locator("#main-content")).toHaveAttribute("aria-busy", "false");

        return window;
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
              };
            },
            { width, height, zoomFactor },
          );

          const scale = await app.evaluate(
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

          // CDP clips offscreen Electron screenshots at browser zoom; capture the actual native bitmap.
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
        // Intercept only the OS browser/mail boundary; real anchors still traverse Electron's handler.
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
      },
      stopDaemon,
      mainStderr: () => {
        if (!mainStderrChunks)
          throw new Error("Enable main stderr capture for this owned journey.");

        return mainStderrChunks.join("");
      },
    });
  } finally {
    try {
      const child = app?.process();

      if (child && child.exitCode === null && child.signalCode === null) {
        const exited = once(child, "exit");
        child.kill("SIGKILL");
        await exited;
      }
    } finally {
      await stopDaemon();
      await rm(directory, { recursive: true, force: true });
    }
  }
}
