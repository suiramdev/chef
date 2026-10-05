import { once } from "node:events";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { expect } from "@playwright/test";
import { _electron as electron, type ElectronApplication, type Page } from "playwright";

interface DesktopFixture {
  directory: string;
  dataDirectory: string;
  projectsDirectory: string;
  launch(environment?: Record<string, string>): Promise<Page>;
  close(): Promise<void>;
  stopDaemon(): Promise<void>;
}

function isErrno(cause: unknown): cause is NodeJS.ErrnoException {
  return cause instanceof Error && Object.hasOwn(cause, "code");
}

export async function withDesktop(
  run: (fixture: DesktopFixture) => Promise<void>,
  options: { symlinkDataDirectory?: boolean } = {},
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
      .poll(() => {
        try {
          process.kill(pid, 0);

          return false;
        } catch (error) {
          if (isErrno(error) && error.code === "ESRCH") return true;
          throw error;
        }
      })
      .toBe(true);
  };

  try {
    await mkdir(physicalDataDirectory);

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

        for (const [key, value] of Object.entries({ ...process.env, ...environment })) {
          if (value !== undefined) env[key] = value;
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

        const window = await app.firstWindow();

        await expect(window.locator("#main-content")).toHaveAttribute("aria-busy", "false");

        return window;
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
      try {
        await stopDaemon();
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    }
  }
}
