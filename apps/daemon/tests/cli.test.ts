import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { Effect, Option } from "effect";

import { parseCli, resolveConfig, UsageError, withEnvFile } from "../src/cli/options";
import {
  initialEnvFile,
  launchdPlist,
  serviceCommand,
  servicePaths,
  systemdUnit,
} from "../src/cli/service";
import { RemoteListenerConfigError } from "../src/remote/auth-config";
import { acquireLock } from "../src/server/daemon-lock";

const execute = promisify(execFile);
const home = "/home/ada";

const withDirectory = (prefix: string, use: (directory: string) => Promise<void>) =>
  Effect.runPromise(
    Effect.acquireUseRelease(
      Effect.promise(() => mkdtemp(path.join(tmpdir(), prefix))),
      (directory) => Effect.promise(() => use(directory)),
      (directory) => Effect.promise(() => rm(directory, { recursive: true, force: true })),
    ),
  );

describe("parseCli", () => {
  test("no arguments means serve, so the desktop's spawn keeps today's behavior", () => {
    expect(parseCli([])).toEqual({
      command: "serve",
      dataDir: undefined,
      projectsDir: undefined,
      listen: undefined,
      envFile: undefined,
      json: false,
      url: undefined,
    });
  });

  test("reads a command and its flags in any order", () => {
    expect(parseCli(["--listen", "127.0.0.1:7420", "serve", "--data-dir=/srv/chef"])).toMatchObject(
      {
        command: "serve",
        dataDir: "/srv/chef",
        listen: "127.0.0.1:7420",
      },
    );

    expect(parseCli(["status", "--json"])).toMatchObject({ command: "status", json: true });
    expect(parseCli(["pair", "--url", "https://chef.example.com", "--json"])).toMatchObject({
      command: "pair",
      url: "https://chef.example.com",
      json: true,
    });

    expect(parseCli(["--help"]).command).toBe("help");
    expect(parseCli(["help"]).command).toBe("help");
  });

  test("rejects unknown commands, flags, extra arguments and flags a command ignores", () => {
    expect(() => parseCli(["start"])).toThrow(UsageError);
    expect(() => parseCli(["serve", "--port", "1"])).toThrow(UsageError);
    expect(() => parseCli(["serve", "extra"])).toThrow(UsageError);
    expect(() => parseCli(["serve", "--json"])).toThrow("serve doesn't take --json.");
    expect(() => parseCli(["status", "--listen", "127.0.0.1:1"])).toThrow(UsageError);
    expect(() => parseCli(["uninstall-service", "--data-dir", "/x"])).toThrow(UsageError);
  });
});

describe("resolveConfig", () => {
  const environment = {
    HOME: home,
    CHEF_DATA_DIR: "/env/data",
    CHEF_PROJECTS_DIR: "/env/projects",
    CHEF_DAEMON_TCP: "127.0.0.1:7000",
  };

  test("defaults under HOME when neither flags nor environment set anything", () => {
    expect(resolveConfig(parseCli([]), { HOME: home })).toEqual({
      dataDir: "/home/ada/.chef",
      projectsDir: "/home/ada/.chef/projects",
      socketPath: "/home/ada/.chef/daemon.sock",
      listen: null,
      safeMode: false,
    });
  });

  test("the environment applies when no flag is given", () => {
    expect(resolveConfig(parseCli([]), environment)).toEqual({
      dataDir: "/env/data",
      projectsDir: "/env/projects",
      socketPath: "/env/data/daemon.sock",
      listen: { host: "127.0.0.1", port: 7000 },
      safeMode: false,
    });
  });

  test("flags win over CHEF_DATA_DIR, CHEF_PROJECTS_DIR and CHEF_DAEMON_TCP", () => {
    const options = parseCli([
      "serve",
      "--data-dir",
      "/flag/data",
      "--projects-dir",
      "/flag/projects",
      "--listen",
      "[::1]:7421",
    ]);

    expect(resolveConfig(options, environment)).toEqual({
      dataDir: "/flag/data",
      projectsDir: "/flag/projects",
      socketPath: "/flag/data/daemon.sock",
      listen: { host: "::1", port: 7421 },
      safeMode: false,
    });
  });

  test("CHEF_DAEMON_SOCKET, which the desktop sets, still places the socket", () => {
    expect(
      resolveConfig(parseCli([]), { ...environment, CHEF_DAEMON_SOCKET: "/tmp/chef-1.sock" })
        .socketPath,
    ).toBe("/tmp/chef-1.sock");
  });

  test("a malformed listen address fails before the daemon starts", () => {
    expect(() => resolveConfig(parseCli(["--listen", "localhost:http"]), { HOME: home })).toThrow(
      RemoteListenerConfigError,
    );
  });
});

describe("withEnvFile", () => {
  let directory = "";

  beforeAll(async () => {
    directory = await mkdtemp(path.join(tmpdir(), "chef-cli-env-"));
  });

  afterAll(() => rm(directory, { recursive: true, force: true }));

  test("its lines override the inherited environment, and flags still win over both", async () => {
    const file = path.join(directory, "daemon.env");
    await writeFile(
      file,
      "# comment\nCHEF_DATA_DIR=/file/data\nCHEF_DAEMON_TCP=127.0.0.1:7500\nCHEF_DAEMON_ALLOWED_ORIGINS=https://chef.example.com\n",
    );

    const environment = withEnvFile(file, { HOME: home, CHEF_DATA_DIR: "/env/data" });

    expect(environment.CHEF_DAEMON_ALLOWED_ORIGINS).toBe("https://chef.example.com");

    const config = resolveConfig(parseCli(["--listen", "127.0.0.1:7600"]), environment);

    expect(config.dataDir).toBe("/file/data");
    expect(config.listen).toEqual({ host: "127.0.0.1", port: 7600 });
  });

  test("a missing file is a usage error, not a crash", () => {
    expect(() => withEnvFile(path.join(directory, "absent.env"), {})).toThrow(UsageError);
  });
});

describe("service definitions", () => {
  const executable = ["/home/ada/.local/bin/chef-daemon"];

  test("live under the user's systemd and launchd directories, with one env file", () => {
    expect(servicePaths(home, "linux")).toEqual({
      envFile: "/home/ada/.config/chef/daemon.env",
      definition: "/home/ada/.config/systemd/user/chef-daemon.service",
      logDir: null,
    });

    expect(servicePaths(home, "darwin")).toEqual({
      envFile: "/home/ada/.config/chef/daemon.env",
      definition: "/home/ada/Library/LaunchAgents/dev.chef.daemon.plist",
      logDir: "/home/ada/Library/Logs/Chef",
    });
  });

  test("run serve with the env file and the flags given to install-service", () => {
    expect(
      serviceCommand(executable, "/home/ada/.config/chef/daemon.env", {
        dataDir: "/srv/chef data",
        projectsDir: undefined,
        listen: "127.0.0.1:7420",
        safeMode: false,
      }),
    ).toEqual([
      "/home/ada/.local/bin/chef-daemon",
      "serve",
      "--env-file",
      "/home/ada/.config/chef/daemon.env",
      "--data-dir",
      "/srv/chef data",
      "--listen",
      "127.0.0.1:7420",
    ]);
  });

  test("the systemd unit restarts on failure and stops the whole process tree", () => {
    const unit = systemdUnit([...executable, "serve", "--data-dir", "/srv/50% $HOME"]);

    expect(unit).toContain(
      'ExecStart="/home/ada/.local/bin/chef-daemon" "serve" "--data-dir" "/srv/50%% $$HOME"',
    );

    expect(unit).toContain("Restart=on-failure");
    expect(unit).toContain("KillMode=control-group");
    expect(unit).toContain("Environment=CHEF_DAEMON_MANAGED=1");
    expect(unit).toContain("WantedBy=default.target");
  });

  test("the launchd agent runs at load, stays alive after a crash and logs under ~/Library/Logs/Chef", async () => {
    const plist = launchdPlist(
      [...executable, "serve", "--data-dir", "/srv/a&b"],
      "/home/ada/Library/Logs/Chef",
    );

    expect(plist).toContain("<string>dev.chef.daemon</string>");
    expect(plist).toContain("<string>/srv/a&amp;b</string>");
    expect(plist).toMatch(/<key>RunAtLoad<\/key>\s*<true\/>/);
    expect(plist).toMatch(
      /<key>KeepAlive<\/key>\s*<dict>\s*<key>SuccessfulExit<\/key>\s*<false\/>/,
    );

    expect(plist).toContain("<string>/home/ada/Library/Logs/Chef/daemon.log</string>");
    expect(plist).toMatch(/<key>CHEF_DAEMON_MANAGED<\/key>\s*<string>1<\/string>/);

    if (process.platform === "darwin")
      await withDirectory("chef-plist-", async (directory) => {
        const file = path.join(directory, "dev.chef.daemon.plist");
        await writeFile(file, plist);
        await execute("plutil", ["-lint", file]);
      });
  });

  test("the first env file keeps the installing shell's PATH so the service finds git and gh", () => {
    const content = initialEnvFile({ PATH: "/opt/homebrew/bin:/usr/bin" });

    expect(content).toContain("PATH=/opt/homebrew/bin:/usr/bin\n");
    expect(withEnvFile(undefined, { A: "1" })).toEqual({ A: "1" });
  });
});

describe("daemon lock", () => {
  test("a lock left with this process's PID is stale, as after a container restart", () =>
    withDirectory("chef-lock-", async (directory) => {
      const lock = path.join(directory, "daemon.lock");
      await writeFile(lock, String(process.pid));
      const release = await Effect.runPromise(acquireLock(lock));

      expect(Option.isSome(release)).toBe(true);
      expect(await readFile(lock, "utf8")).toBe(String(process.pid));

      if (Option.isSome(release)) await Effect.runPromise(release.value);
    }));

  test("a lock whose PID now belongs to a process that isn't a daemon is stale", () =>
    withDirectory("chef-lock-", async (directory) => {
      const lock = path.join(directory, "daemon.lock");
      const minuteAgo = new Date(Date.now() - 60_000);
      await writeFile(lock, String(process.ppid));
      await utimes(lock, minuteAgo, minuteAgo);

      const refused = await Effect.runPromise(acquireLock(lock, () => Promise.resolve(true)));

      expect(Option.isNone(refused)).toBe(true);

      const release = await Effect.runPromise(acquireLock(lock, () => Promise.resolve(false)));

      expect(Option.isSome(release)).toBe(true);
      expect(await readFile(lock, "utf8")).toBe(String(process.pid));
    }));
});
