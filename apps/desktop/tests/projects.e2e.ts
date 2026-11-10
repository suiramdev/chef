import { execFile, execFileSync } from "node:child_process";
import { once } from "node:events";
import { constants, writeFileSync } from "node:fs";
import { access, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { createServer, type RequestListener } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

import { test, expect } from "@playwright/test";
import { Effect, Schema } from "effect";
import { type Locator, type Page } from "playwright";

import { withDesktop } from "./desktop-fixture";
import { runEffect } from "./effect-runner";

function isErrno(cause: unknown): cause is NodeJS.ErrnoException {
  return cause instanceof Error && Object.hasOwn(cause, "code");
}

function initializeRepository(directory: string): void {
  execFileSync("git", ["init", "--initial-branch=main", directory]);
}

async function executablePath(binary: string): Promise<string> {
  const filename = process.platform === "win32" ? `${binary}.exe` : binary;

  for (const directory of (process.env.PATH ?? "").split(path.delimiter)) {
    const candidate = path.join(directory, filename);

    const executable = await Effect.runPromise(
      Effect.isSuccess(Effect.tryPromise(() => access(candidate, constants.X_OK))),
    );

    if (executable) return candidate;
  }

  throw new Error(`The desktop test requires a real ${binary} executable`);
}

async function openSourceControl(window: Page, service?: string) {
  await window.getByRole("link", { name: "Settings", exact: true }).click();
  await window.getByRole("link", { name: "Source control", exact: true }).click();

  if (service) await window.getByRole("link", { name: service, exact: true }).click();
}

const hostingService = (window: Page, title: string) =>
  window
    .getByRole("list", { name: "Hosting services", exact: true })
    .getByRole("listitem")
    .filter({ has: window.getByRole("link", { name: new RegExp(`^${title}`) }) });

const e2eTools = path.resolve(__dirname, "..", "..", "..", ".e2e", "tools", "bin");

async function e2eToolPath(binary: "tea" | "fj"): Promise<string | null> {
  const candidate = path.join(e2eTools, binary);
  const pinned = await Effect.runPromise(
    Effect.isSuccess(Effect.tryPromise(() => access(candidate, constants.X_OK))),
  );

  if (pinned) return candidate;

  return executablePath(binary).catch(() => null);
}

test("legacy Project migrates its repository without changing name, identity or saved destination", async () => {
  await withDesktop(async (desktop) => {
    const name = `legacy-${"long-name-".repeat(14)}`;
    const repository = path.join(desktop.directory, name);
    const projectId = "8df477b4-1ab7-4a90-9cf3-df821db8d584";
    initializeRepository(repository);
    execFileSync(process.execPath, [
      "--input-type=module",
      "-e",
      `
      import { DatabaseSync } from 'node:sqlite';
      const [filename, id, name, repository] = process.argv.slice(1);
      const db = new DatabaseSync(filename);
      db.exec('CREATE TABLE machine(singleton INTEGER PRIMARY KEY, id TEXT NOT NULL); CREATE TABLE projects(id TEXT PRIMARY KEY, name TEXT NOT NULL, repository_path TEXT NOT NULL, git_directory TEXT NOT NULL); CREATE UNIQUE INDEX projects_git_directory ON projects(git_directory); CREATE TABLE navigation(singleton INTEGER PRIMARY KEY, project_id TEXT REFERENCES projects(id));');
      db.prepare('INSERT INTO machine VALUES (1, ?)').run('legacy-machine');
      db.prepare('INSERT INTO projects VALUES (?, ?, ?, ?)').run(id, name, repository, repository + '/.git');
      db.prepare('INSERT INTO navigation VALUES (1, ?)').run(id);
      db.close();
    `,
      path.join(desktop.dataDirectory, "chef.sqlite"),
      projectId,
      name,
      repository,
    ]);

    let window = await desktop.launch();

    await expect(window).toHaveURL(new RegExp(`#/settings/projects/${projectId}$`));
    await expect(window.getByRole("heading", { name, exact: true, level: 1 })).toBeVisible();
    await expect(
      window
        .getByRole("list", { name: "Project repositories" })
        .getByText(repository, { exact: true }),
    ).toBeVisible();

    await window.getByRole("link", { name: "General", exact: true }).click();

    await expect(window.getByTestId("machine-id")).toHaveText("legacy-machine");

    await desktop.close();
    await desktop.stopDaemon();
    window = await desktop.launch();

    await expect(window).toHaveURL(new RegExp(`#/settings/projects/${projectId}$`));
    await expect(window.getByRole("heading", { name, exact: true, level: 1 })).toBeVisible();
    await expect(
      window
        .getByRole("list", { name: "Project repositories" })
        .getByText(repository, { exact: true }),
    ).toBeVisible();
  });
});

async function pickSource(drawer: Locator, source: "Local" | "URL", value: string): Promise<void> {
  await drawer
    .getByRole("group", { name: "Repository source" })
    .getByRole("button", { name: source, exact: true })
    .click();

  await drawer.getByLabel(source === "Local" ? "Repository path" : "Git URL").fill(value);
  await drawer.getByRole("button", { name: "Add", exact: true }).click();
}

async function createLocalProject(window: Page, name: string, repository: string): Promise<void> {
  await window.evaluate(() => {
    location.hash = "/settings/projects";
  });

  await window.getByRole("button", { name: "New project", exact: true }).click();
  const drawer = window.getByRole("dialog", { name: "Add project", exact: true });
  await pickSource(drawer, "Local", repository);
  await drawer.getByLabel("Project name").fill(name);
  await drawer.getByRole("button", { name: "Create project", exact: true }).click();
}

async function attachLocalRepositories(
  window: Page,
  repositories: ReadonlyArray<string>,
): Promise<void> {
  await window.getByRole("button", { name: "Add repository", exact: true }).click();
  const drawer = window.getByRole("dialog", { name: "Edit project", exact: true });

  for (const repository of repositories) await pickSource(drawer, "Local", repository);

  await drawer
    .getByRole("button", {
      name:
        repositories.length === 1 ? "Add repository" : `Add ${repositories.length} repositories`,
      exact: true,
    })
    .click();

  await expect(drawer).toBeHidden();
}

test("local Projects retain renamed groups and multiple repositories without moving shared repositories", async () => {
  await withDesktop(async (desktop) => {
    const frontend = path.join(desktop.directory, "frontend");
    const backend = path.join(desktop.directory, "backend");
    const bare = path.join(desktop.directory, "bare.git");
    initializeRepository(frontend);
    initializeRepository(backend);
    await mkdir(path.join(frontend, "src"));
    execFileSync("git", ["init", "--bare", bare]);
    let window = await desktop.launch();

    for (const invalidPath of [
      path.join(desktop.directory, "missing"),
      desktop.directory,
      bare,
      path.join(frontend, ".git"),
    ]) {
      await createLocalProject(window, "Invalid group", invalidPath);
      const drawer = window.getByRole("dialog", { name: "Add project", exact: true });

      await expect(drawer.getByRole("alert")).toBeVisible();
      await expect(
        drawer.getByRole("list", { name: "Selected repositories" }).getByRole("listitem"),
      ).toBeFocused();

      await drawer.getByRole("button", { name: "Close", exact: true }).click();
      await window.reload();
    }

    await createLocalProject(window, "Product", frontend);

    await expect(
      window.getByRole("heading", { name: "Product", level: 1, exact: true }),
    ).toBeVisible();

    const projectUrl = window.url();
    await attachLocalRepositories(window, [backend, path.join(frontend, "src")]);
    let repositories = window.getByRole("list", { name: "Project repositories" });

    await expect(repositories.getByRole("listitem")).toHaveCount(2);
    await expect(repositories.getByText(frontend, { exact: true })).toBeVisible();
    await expect(repositories.getByText(backend, { exact: true })).toBeVisible();

    await window.getByRole("button", { name: "Edit project", exact: true }).click();
    const edit = window.getByRole("dialog", { name: "Edit project", exact: true });
    await edit.getByLabel("Project name").fill("Product renamed");
    await edit.getByRole("button", { name: "Save changes", exact: true }).click();

    await expect(edit).toBeHidden();
    await expect(
      window.getByRole("heading", { name: "Product renamed", level: 1, exact: true }),
    ).toBeVisible();

    await expect(window).toHaveURL(projectUrl);

    await createLocalProject(window, "Other group", frontend);

    await expect(
      window.getByRole("heading", { name: "Other group", level: 1, exact: true }),
    ).toBeVisible();

    await expect(
      window
        .getByRole("list", { name: "Project repositories" })
        .getByText(frontend, { exact: true }),
    ).toBeVisible();

    await window.getByRole("link", { name: "Projects", exact: true }).click();
    await window
      .getByRole("list", { name: "Projects" })
      .getByRole("link", { name: "Product renamed", exact: true })
      .click();

    await expect(
      window.getByRole("list", { name: "Project repositories" }).getByRole("listitem"),
    ).toHaveCount(2);

    await desktop.close();
    await desktop.stopDaemon();
    window = await desktop.launch();

    await expect(window).toHaveURL(projectUrl);
    await expect(
      window.getByRole("heading", { name: "Product renamed", level: 1, exact: true }),
    ).toBeVisible();

    repositories = window.getByRole("list", { name: "Project repositories" });

    await expect(repositories.getByRole("listitem")).toHaveCount(2);
    await expect(repositories.getByText(frontend, { exact: true })).toBeVisible();
    await expect(repositories.getByText(backend, { exact: true })).toBeVisible();

    await window.getByRole("link", { name: "Projects", exact: true }).click();
    await window
      .getByRole("list", { name: "Projects" })
      .getByRole("link", { name: "Other group", exact: true })
      .click();

    await expect(
      window
        .getByRole("list", { name: "Project repositories" })
        .getByText(frontend, { exact: true }),
    ).toBeVisible();
  });
});

function commitFixture(directory: string, readme: string): void {
  initializeRepository(directory);
  writeFileSync(path.join(directory, "README.txt"), readme);
  execFileSync("git", ["-C", directory, "add", "README.txt"]);
  execFileSync("git", [
    "-C",
    directory,
    "-c",
    "user.name=Chef test",
    "-c",
    "user.email=test@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "-c",
    "core.hooksPath=/dev/null",
    "commit",
    "-m",
    "Fixture",
  ]);
}

test("Git drawer clones several repositories into the Project folder without overwriting files or leaving partial clones", async () => {
  await withDesktop(async (desktop) => {
    const api = path.join(desktop.directory, "api");
    const web = path.join(desktop.directory, "web");
    const projectFolder = path.join(desktop.projectsDirectory, "cloned-product");
    commitFixture(api, "API fixture\n");
    commitFixture(web, "Web fixture\n");
    await mkdir(path.join(projectFolder, "api"), { recursive: true });
    await writeFile(path.join(projectFolder, "api", "keep.txt"), "Do not replace\n");
    const window = await desktop.launch();

    await window.getByRole("button", { name: "Add project", exact: true }).click();
    let drawer = window.getByRole("dialog", { name: "Add project", exact: true });
    await pickSource(drawer, "URL", pathToFileURL(web).href);
    await pickSource(
      drawer,
      "URL",
      pathToFileURL(path.join(desktop.directory, "missing.git")).href,
    );

    await drawer.getByLabel("Project name").fill("Broken product");
    await drawer.getByRole("button", { name: "Create project", exact: true }).click();

    await expect(drawer.getByRole("alert")).toBeVisible();
    await expect(
      drawer.getByRole("list", { name: "Selected repositories" }).getByRole("listitem").nth(1),
    ).toBeFocused();

    await expect(
      access(path.join(desktop.projectsDirectory, "broken-product")),
    ).rejects.toMatchObject({ code: "ENOENT" });

    await drawer.getByRole("button", { name: "Close", exact: true }).click();
    await window.reload();

    await window.getByRole("button", { name: "Add project", exact: true }).click();
    drawer = window.getByRole("dialog", { name: "Add project", exact: true });
    await pickSource(drawer, "URL", pathToFileURL(api).href);
    await pickSource(drawer, "URL", pathToFileURL(web).href);
    await drawer.getByLabel("Project name").fill("Cloned product");
    await drawer.getByRole("button", { name: "Create project", exact: true }).click();

    await expect(drawer).toBeHidden();
    await expect(
      window.getByRole("heading", { name: "Cloned product", level: 1, exact: true }),
    ).toBeVisible();

    const repositories = window.getByRole("list", { name: "Project repositories" });

    await expect(repositories.getByRole("listitem")).toHaveCount(2);
    await expect(
      repositories.getByText(path.join(projectFolder, "api-2"), { exact: true }),
    ).toBeVisible();

    await expect(
      repositories.getByText(path.join(projectFolder, "web"), { exact: true }),
    ).toBeVisible();

    expect(await readFile(path.join(projectFolder, "api", "keep.txt"), "utf8")).toBe(
      "Do not replace\n",
    );

    expect(await readFile(path.join(projectFolder, "api-2", "README.txt"), "utf8")).toBe(
      "API fixture\n",
    );

    expect(await readFile(path.join(projectFolder, "web", "README.txt"), "utf8")).toBe(
      "Web fixture\n",
    );

    expect(
      execFileSync(
        "git",
        ["-C", path.join(projectFolder, "api-2"), "symbolic-ref", "--short", "HEAD"],
        { encoding: "utf8" },
      ).trim(),
    ).toBe("main");
  });
});

test("daemon shutdown finishes active clone cleanup before releasing its lock", async () => {
  test.skip(process.platform !== "linux", "Observes real Git process groups with Linux ps");
  await withDesktop(async (desktop) => {
    const source = path.join(desktop.directory, "source");
    const interrupted = path.join(desktop.projectsDirectory, "interrupted-clone");
    const lock = path.join(desktop.dataDirectory, "daemon.lock");
    commitFixture(source, "Recovered clone\n");

    const server = createServer();
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const { port } = Schema.decodeUnknownSync(Schema.Struct({ port: Schema.Number }))(
      server.address(),
    );

    let daemonPid: number | undefined;
    let cloneGroupId: number | undefined;
    const processes = () =>
      execFileSync("ps", ["-eo", "pid=,ppid=,pgid=,stat=,args="], { encoding: "utf8" })
        .split("\n")
        .flatMap((line) => {
          const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line);

          return match
            ? [
                {
                  pid: Number(match[1]),
                  parentId: Number(match[2]),
                  groupId: Number(match[3]),
                  state: match[4] ?? "",
                  command: match[5] ?? "",
                },
              ]
            : [];
        });

    const remoteUrl = `http://127.0.0.1:${port}/repository.git`;
    const reservedDirectory = path.join(interrupted, "repository");

    await runEffect(
      Effect.tryPromise({
        try: async () => {
          let window = await desktop.launch();
          daemonPid = Number(await readFile(lock, "utf8"));
          await window.getByRole("button", { name: "Add project", exact: true }).click();
          let drawer = window.getByRole("dialog", { name: "Add project", exact: true });
          await pickSource(drawer, "URL", remoteUrl);
          await drawer.getByLabel("Project name").fill("Interrupted clone");
          await Promise.all([
            once(server, "request", { signal: AbortSignal.timeout(10_000) }),
            drawer.getByRole("button", { name: "Create project", exact: true }).click(),
          ]);

          const clone = processes().find(
            (child) =>
              child.parentId === daemonPid &&
              /^(?:\S*\/)?git clone /.test(child.command) &&
              child.command.includes(remoteUrl) &&
              child.command.endsWith(reservedDirectory),
          );

          if (!clone || clone.groupId !== clone.pid)
            throw new Error("Expected the daemon's real isolated Git clone process");

          cloneGroupId = clone.groupId;
          process.kill(daemonPid, "SIGTERM");

          await expect
            .poll(() =>
              access(lock).then(
                () => false,
                (error: NodeJS.ErrnoException) => {
                  if (error.code === "ENOENT") return true;
                  throw error;
                },
              ),
            )
            .toBe(true);

          expect(
            processes().filter(
              (child) => child.groupId === cloneGroupId && !child.state.startsWith("Z"),
            ),
          ).toEqual([]);

          await expect(access(interrupted)).rejects.toMatchObject({ code: "ENOENT" });
          await expect.poll(() => processes().some((child) => child.pid === daemonPid)).toBe(false);

          daemonPid = undefined;
          cloneGroupId = undefined;
          await desktop.close();
          window = await desktop.launch();

          await window.getByRole("button", { name: "Add project", exact: true }).click();
          drawer = window.getByRole("dialog", { name: "Add project", exact: true });
          await pickSource(drawer, "URL", pathToFileURL(source).href);
          await drawer.getByLabel("Project name").fill("Recovered project");
          await drawer.getByRole("button", { name: "Create project", exact: true }).click();

          await expect(
            window.getByRole("heading", { name: "Recovered project", level: 1, exact: true }),
          ).toBeVisible();

          expect(
            await readFile(
              path.join(desktop.projectsDirectory, "recovered-project", "source", "README.txt"),
              "utf8",
            ),
          ).toBe("Recovered clone\n");
        },
        catch: (error) => error,
      }).pipe(
        Effect.ensuring(
          Effect.gen(function* () {
            for (const pid of [cloneGroupId === undefined ? undefined : -cloneGroupId, daemonPid]) {
              if (pid !== undefined)
                yield* Effect.try({
                  try: () => process.kill(pid, "SIGKILL"),
                  catch: (error) => error,
                }).pipe(
                  Effect.asVoid,
                  Effect.catch((error) =>
                    isErrno(error) && error.code === "ESRCH" ? Effect.void : Effect.fail(error),
                  ),
                );
            }

            server.closeAllConnections();
            yield* Effect.promise(
              () =>
                new Promise<void>((resolve, reject) =>
                  server.close((error) => (error ? reject(error) : resolve())),
                ),
            );
          }).pipe(Effect.orDie),
        ),
      ),
    );
  });
});

test("Settings probes genuine available and missing tools without depending on user forge accounts", async () => {
  await withDesktop(async (desktop) => {
    const binaries = path.join(desktop.directory, "bin");
    await mkdir(binaries);
    const git = await executablePath("git");
    await symlink(git, path.join(binaries, "git"));
    const window = await desktop.launch({
      PATH: binaries,
      CHEF_TOOLS_PATH_ONLY: "1",
      CHEF_NODE_EXECUTABLE: process.execPath,
    });

    await openSourceControl(window);

    await expect(
      window
        .getByRole("article", { name: "git", exact: true })
        .getByText("Installed", { exact: true }),
    ).toBeVisible();

    for (const { provider, title } of [
      { provider: "github", title: "GitHub" },
      { provider: "gitlab", title: "GitLab" },
      { provider: "gitea", title: "Gitea / Codeberg" },
      { provider: "forgejo", title: "Forgejo" },
    ] as const) {
      const status = await window.evaluate(
        (provider) => globalThis.window.chef.request({ type: "forge-status", provider }),
        provider,
      );

      expect(status).toMatchObject({
        type: "forge-status",
        status: { cli: "missing", signIns: [] },
      });

      const service = hostingService(window, title);

      await expect(service).toContainText(/isn.t installed/);
      await expect(service).toContainText("Not installed");
    }

    await window.getByRole("link", { name: "GitHub", exact: true }).click();

    await expect(window.getByRole("heading", { name: "GitHub", level: 1 })).toBeVisible();
    await expect(window.getByRole("region", { name: "Hosts", exact: true })).toContainText(
      /gh isn.t installed/,
    );

    await window.getByRole("link", { name: "Models", exact: true }).click();
    await window.getByRole("link", { name: "Source control", exact: true }).click();

    await expect(window.getByRole("article", { name: "git", exact: true })).toBeVisible();
    await expect(window.getByText("Looking for installed tools…", { exact: true })).toHaveCount(0);

    await rm(path.join(binaries, "git"));
    await window.getByRole("button", { name: "Refresh source control", exact: true }).click();

    await expect(
      window
        .getByRole("article", { name: "git", exact: true })
        .getByText("Not installed", { exact: true }),
    ).toBeVisible();

    await symlink(git, path.join(binaries, "git"));
    await window.getByRole("button", { name: "Refresh source control", exact: true }).click();

    await expect(
      window
        .getByRole("article", { name: "git", exact: true })
        .getByText("Installed", { exact: true }),
    ).toBeVisible();
  });
});

test("Source Control lists CLI sign-ins and keeps disabled hosts out of the picker after daemon restart", async () => {
  await withDesktop(async (desktop) => {
    for (const cli of ["gh", "glab"]) {
      await runEffect(
        Effect.try({
          try: () => execFileSync(cli, ["--version"]),
          catch: () => new Error(`The desktop test requires a real ${cli} executable`),
        }),
      );
    }

    const api = createServer((request, response) => {
      const pathname = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
      response.setHeader("content-type", "application/json");

      if (pathname === "/api/v4/user") {
        response.end(JSON.stringify({ id: 1, username: "ada" }));
      } else if (pathname === "/api/v4/projects") {
        response.end(
          JSON.stringify([
            {
              name: "engine",
              path_with_namespace: "ada/engine",
              web_url: "https://gitlab.fixture.test/ada/engine",
              namespace: { full_path: "ada", avatar_url: null },
            },
          ]),
        );
      } else {
        response.statusCode = 404;
        response.end(JSON.stringify({ message: "Unknown fixture endpoint" }));
      }
    });

    api.listen(0, "127.0.0.1");
    await once(api, "listening");

    await runEffect(
      Effect.tryPromise({
        try: async () => {
          const { port } = Schema.decodeUnknownSync(Schema.Struct({ port: Schema.Number }))(
            api.address(),
          );

          await mkdir(path.join(desktop.directory, "gh"));
          await writeFile(
            path.join(desktop.directory, "gh", "hosts.yml"),
            "ghe.invalid:\n  users:\n    bob:\n      oauth_token: gho_fixture\n  oauth_token: gho_fixture\n  user: bob\n",
          );

          await mkdir(path.join(desktop.directory, "glab"));
          await writeFile(
            path.join(desktop.directory, "glab", "config.yml"),
            `hosts:\n  gitlab.fixture.test:\n    token: glpat-fixture00000000000\n    api_protocol: http\n    api_host: 127.0.0.1:${port}\n`,
            { mode: 0o600 },
          );

          let window = await desktop.launch();
          await openSourceControl(window);

          await expect(hostingService(window, "GitLab")).toContainText(
            "Signed in to gitlab.fixture.test as ada",
          );

          await expect(hostingService(window, "GitHub")).toContainText("ghe.invalid");

          const hosts = (forge: string) =>
            window.getByRole("list", { name: `${forge} hosts`, exact: true }).getByRole("listitem");

          await window.getByRole("link", { name: "GitLab", exact: true }).click();

          await expect(hosts("GitLab")).toHaveCount(1);
          await expect(hosts("GitLab")).toContainText("gitlab.fixture.test");
          await expect(hosts("GitLab")).toContainText("ada");

          await window.getByRole("link", { name: "GitHub", exact: true }).click();

          await expect(hosts("GitHub")).toHaveCount(1);
          await expect(hosts("GitHub")).toContainText("ghe.invalid");

          const openPicker = async () => {
            await window.evaluate(() => {
              location.hash = "#/";
            });

            await window.getByRole("button", { name: "Add project", exact: true }).click();

            return window.getByRole("dialog", { name: "Add project", exact: true });
          };

          let drawer = await openPicker();

          await drawer.getByRole("button", { name: "GitLab", exact: true }).click();

          await expect(
            drawer.getByRole("button", { name: "ada/engine", exact: true }),
          ).toBeVisible();

          await drawer.getByRole("button", { name: "Close", exact: true }).click();
          await openSourceControl(window, "GitLab");
          const browse = window.getByRole("switch", {
            name: "Show gitlab.fixture.test in the repository picker",
          });

          await browse.click();

          await expect(browse).not.toBeChecked();

          await desktop.close();
          await desktop.stopDaemon();
          window = await desktop.launch();
          await openSourceControl(window, "GitLab");

          await expect(
            window.getByRole("switch", {
              name: "Show gitlab.fixture.test in the repository picker",
            }),
          ).not.toBeChecked();

          drawer = await openPicker();

          await drawer.getByRole("button", { name: "GitLab", exact: true }).click();

          await expect(
            drawer.getByRole("button", { name: "Add by URL instead", exact: true }),
          ).toBeVisible();

          await expect(drawer.getByRole("button", { name: "ada/engine", exact: true })).toHaveCount(
            0,
          );
        },
        catch: (error) => error,
      }).pipe(
        Effect.ensuring(
          Effect.promise(async () => {
            api.closeAllConnections();
            await new Promise<void>((resolve, reject) =>
              api.close((error) => (error ? reject(error) : resolve())),
            );
          }),
        ),
      ),
    );
  });
});

test("background Project creations return their own identity without replacing the selected destination", async () => {
  await withDesktop(async (desktop) => {
    let window = await desktop.launch();
    await window.getByRole("button", { name: "Add project", exact: true }).click();
    const drawer = window.getByRole("dialog", { name: "Add project", exact: true });

    await expect(drawer.getByRole("group", { name: "Repository source" })).toBeVisible();

    await drawer.getByLabel("Project name").fill("Current work");
    await drawer.getByRole("button", { name: "Create project", exact: true }).click();

    await expect(
      window.getByRole("heading", { name: "Current work", level: 1, exact: true }),
    ).toBeVisible();

    const currentUrl = window.url();
    const created = await window.evaluate(async () =>
      Promise.all(
        ["Background A", "Background B"].map((name) =>
          globalThis.window.chef.request({ type: "create-project", name, sources: [] }),
        ),
      ),
    );

    for (const [index, response] of created.entries()) {
      expect(response.type).toBe("project-created");

      if (response.type !== "project-created")
        throw new Error("Expected an explicit created Project identity");

      expect(
        response.snapshot.projects.find((project) => project.id === response.projectId)?.name,
      ).toBe(index === 0 ? "Background A" : "Background B");
    }

    expect(
      created[0]?.type === "project-created" &&
        created[1]?.type === "project-created" &&
        created[0].projectId !== created[1].projectId,
    ).toBe(true);

    await expect(window).toHaveURL(currentUrl);

    await desktop.close();
    window = await desktop.launch();

    await expect(window).toHaveURL(currentUrl);
    await expect(
      window.getByRole("heading", { name: "Current work", level: 1, exact: true }),
    ).toBeVisible();

    await window.getByRole("link", { name: "Projects", exact: true }).click();
    const projects = window.getByRole("list", { name: "Projects" });

    await expect(projects.getByRole("link", { name: "Background A", exact: true })).toBeVisible();
    await expect(projects.getByRole("link", { name: "Background B", exact: true })).toBeVisible();
  });
});

const runCli = promisify(execFile);

for (const cli of ["tea", "fj"] as const) {
  const provider: "gitea" | "forgejo" = cli === "tea" ? "gitea" : "forgejo";
  const otherProvider: "gitea" | "forgejo" = cli === "tea" ? "forgejo" : "gitea";
  const title = cli === "tea" ? "Gitea / Codeberg" : "Forgejo";
  const otherTitle = cli === "tea" ? "Forgejo" : "Gitea / Codeberg";

  test(`${cli} isolates its provider, hosts and accounts across pagination, clone and daemon restart`, async () => {
    const executable = await e2eToolPath(cli);
    const tea = cli === "fj" ? await e2eToolPath("tea") : executable;
    test.skip(executable === null, `${cli} not installed: run scripts/e2e-tools.sh`);
    test.skip(tea === null, "tea not installed: run scripts/e2e-tools.sh");

    if (executable === null || tea === null) return;

    await withDesktop(async (desktop) => {
      const binaries = path.join(desktop.directory, "bin");
      await mkdir(binaries);
      await symlink(executable, path.join(binaries, cli));
      await symlink(await executablePath("git"), path.join(binaries, "git"));
      const environment: Record<string, string> = {
        PATH: binaries,
        CHEF_NODE_EXECUTABLE: process.execPath,
        HOME: path.join(desktop.directory, "home"),
        USERPROFILE: path.join(desktop.directory, "home"),
        XDG_CONFIG_HOME: path.join(desktop.directory, "config"),
        APPDATA: path.join(desktop.directory, "config"),
        XDG_DATA_HOME: path.join(desktop.directory, "share"),
        LOCALAPPDATA: path.join(desktop.directory, "share"),
        LANG: "en_US.UTF-8",
        LC_ALL: "en_US.UTF-8",
        LANGUAGE: "en_US",
        NO_PROXY: "127.0.0.1,localhost",
        no_proxy: "127.0.0.1,localhost",
      };

      const scheme = cli === "fj" ? "https" : "http";
      let tls: { key: Buffer; cert: Buffer } | undefined;

      if (cli === "fj") {
        const openssl = await executablePath("openssl");
        const ca = path.join(desktop.directory, "ca.pem");
        const caKey = path.join(desktop.directory, "ca.key");
        const key = path.join(desktop.directory, "server.key");
        const csr = path.join(desktop.directory, "server.csr");
        const cert = path.join(desktop.directory, "server.pem");
        execFileSync(openssl, [
          "req",
          "-x509",
          "-newkey",
          "rsa:2048",
          "-nodes",
          "-sha256",
          "-days",
          "1",
          "-keyout",
          caKey,
          "-out",
          ca,
          "-subj",
          "/CN=Chef fixture CA",
          "-addext",
          "basicConstraints=critical,CA:TRUE",
          "-addext",
          "keyUsage=critical,keyCertSign,cRLSign",
        ]);

        execFileSync(openssl, [
          "req",
          "-new",
          "-newkey",
          "rsa:2048",
          "-nodes",
          "-sha256",
          "-keyout",
          key,
          "-out",
          csr,
          "-subj",
          "/CN=Chef loopback fixture",
          "-addext",
          "subjectAltName=IP:127.0.0.1,DNS:localhost",
          "-addext",
          "basicConstraints=critical,CA:FALSE",
          "-addext",
          "keyUsage=critical,digitalSignature,keyEncipherment",
          "-addext",
          "extendedKeyUsage=serverAuth",
        ]);

        execFileSync(openssl, [
          "x509",
          "-req",
          "-in",
          csr,
          "-CA",
          ca,
          "-CAkey",
          caKey,
          "-CAcreateserial",
          "-out",
          cert,
          "-days",
          "1",
          "-sha256",
          "-copy_extensions",
          "copy",
        ]);

        environment.SSL_CERT_FILE = ca;
        tls = { key: await readFile(key), cert: await readFile(cert) };
      }

      const pageSize = cli === "tea" ? 100 : 50;
      const methods: string[] = [];
      let repositoryReply: "valid" | "malformed" | "empty" = "valid";
      const accounts = [
        { hostname: "127.0.0.1", login: "ada", token: "fixture-ada" },
        { hostname: "localhost", login: "grace", token: "fixture-grace" },
      ] as const;

      for (const account of accounts) {
        const source = path.join(desktop.directory, account.login);
        commitFixture(source, `${account.login} clone\n`);

        if (cli === "tea") {
          const bare = path.join(desktop.directory, `${account.login}.git`);
          execFileSync("git", ["clone", "--bare", source, bare]);
          execFileSync("git", ["-C", bare, "update-server-info"]);
        }
      }

      const apis = accounts.map((account) => {
        const cloneName = account.login === "grace" ? "compiler" : "engine-1";
        const gitPath = `/${account.login}/${cloneName}`;
        const user = {
          id: 1,
          login: account.login,
          avatar_url: null,
          created: null,
          html_url: null,
          last_login: null,
        };

        const repositoryMetadata = {
          archived_at: null,
          avatar_url: null,
          created_at: null,
          languages_url: null,
          mirror_updated: null,
          original_url: null,
          owner: user,
          ssh_url: null,
          updated_at: null,
          url: null,
        };

        const respond: RequestListener = (request, response) => {
          methods.push(request.method ?? "");
          const url = new URL(request.url ?? "/", `${scheme}://${request.headers.host}`);
          response.setHeader("content-type", "application/json");

          if (request.method !== "GET") {
            response.statusCode = 405;
            response.end(JSON.stringify({ message: "Read-only fixture" }));

            return;
          }

          if (
            cli === "tea" &&
            (url.pathname.startsWith(`${gitPath}/`) || url.pathname.startsWith(`${gitPath}.git/`))
          ) {
            const relative = url.pathname.slice(
              gitPath.length + (url.pathname.startsWith(`${gitPath}.git/`) ? 5 : 1),
            );

            const gitFile =
              /^(?:HEAD|info\/refs|objects\/info\/packs|objects\/[a-f0-9]{2}\/[a-f0-9]{38}|objects\/pack\/pack-[a-f0-9]{40}\.(?:pack|idx))$/;

            if (!gitFile.test(relative)) {
              response.statusCode = 404;
              response.end();

              return;
            }

            void readFile(path.join(desktop.directory, `${account.login}.git`, relative)).then(
              (bytes) => {
                response.setHeader("content-type", "application/octet-stream");
                response.end(bytes);
              },
              (cause: unknown) => {
                response.statusCode = isErrno(cause) && cause.code === "ENOENT" ? 404 : 500;
                response.end();
              },
            );

            return;
          }

          if (url.pathname === "/api/v1/version") {
            response.end(JSON.stringify({ version: "1.21.11" }));

            return;
          }

          if (
            request.headers.authorization !== `token ${account.token}` &&
            request.headers.authorization !== `Bearer ${account.token}`
          ) {
            response.statusCode = 401;
            response.end(JSON.stringify({ message: "Wrong fixture identity" }));

            return;
          }

          if (url.pathname === "/api/v1/user") {
            response.end(JSON.stringify(user));
          } else if (url.pathname === "/api/v1/user/repos") {
            if (repositoryReply === "malformed") {
              response.end(`{"message":"${account.token}",`);

              return;
            }

            const page = Number(url.searchParams.get("page"));
            const names =
              repositoryReply === "empty" || page > 2
                ? []
                : account.login === "grace"
                  ? ["compiler"]
                  : page === 1
                    ? Array.from({ length: pageSize }, (_, index) => `engine-${index + 1}`)
                    : ["engine-tail"];

            response.setHeader(
              "x-total-count",
              repositoryReply === "empty"
                ? "0"
                : account.login === "ada"
                  ? String(pageSize + 1)
                  : "1",
            );

            response.end(
              JSON.stringify(
                names.map((name, index) => ({
                  ...repositoryMetadata,
                  id: index + 1,
                  name,
                  full_name: `${account.login}/${name}`,
                  html_url: `${url.origin}/${account.login}/${name}`,
                  clone_url: `${url.origin}/${account.login}/${name}.git`,
                })),
              ),
            );
          } else if (
            url.pathname ===
            `/api/v1/repos/${account.login}/${account.login === "grace" ? "compiler" : "engine-1"}`
          ) {
            const name = account.login === "grace" ? "compiler" : "engine-1";
            response.end(
              JSON.stringify({
                ...repositoryMetadata,
                id: 1,
                name,
                full_name: `${account.login}/${name}`,
                html_url: `${url.origin}/${account.login}/${name}`,
                clone_url:
                  cli === "tea"
                    ? `${url.origin}${gitPath}.git`
                    : pathToFileURL(path.join(desktop.directory, account.login)).href,
              }),
            );
          } else {
            response.statusCode = 404;
            response.end(JSON.stringify({ message: "Unknown fixture endpoint" }));
          }
        };

        return tls ? createHttpsServer(tls, respond) : createServer(respond);
      });

      await runEffect(
        Effect.tryPromise({
          try: async () => {
            for (const api of apis) {
              api.listen(0, "127.0.0.1");
              await once(api, "listening");
            }

            const urls = apis.map((api, index) => {
              const { port } = Schema.decodeUnknownSync(Schema.Struct({ port: Schema.Number }))(
                api.address(),
              );

              return `${scheme}://${accounts[index]?.hostname}:${port}`;
            });

            if (cli === "tea") {
              const configDirectory = path.join(desktop.directory, "config", "tea");
              await mkdir(configDirectory, { recursive: true });
              await writeFile(
                path.join(configDirectory, "config.yml"),
                [
                  "logins:",
                  `  - {name: bob, url: "${urls[0]}", token: fixture-bob, user: bob, default: false}`,
                  `  - {name: ada, url: "${urls[0]}", token: fixture-ada, user: ada, default: true}`,
                  `  - {name: grace, url: "${urls[1]}", token: fixture-grace, user: grace, default: false}`,
                ].join("\n"),
                { mode: 0o600 },
              );
            } else {
              for (const [index, account] of accounts.entries()) {
                const url = urls[index];

                if (url === undefined) throw new Error("Fixture host has no API URL");
                await runCli(executable, ["--host", url, "auth", "add-token", account.token], {
                  cwd: desktop.directory,
                  env: { ...process.env, ...environment },
                  timeout: 10000,
                });
              }
            }

            if (cli === "fj") {
              execFileSync(process.execPath, [
                "--input-type=module",
                "-e",
                `
            import { DatabaseSync } from 'node:sqlite';
            const db = new DatabaseSync(process.argv[1]);
            db.exec("CREATE TABLE disabled_forge_hosts (provider TEXT NOT NULL, hostname TEXT NOT NULL, PRIMARY KEY (provider, hostname)); INSERT INTO disabled_forge_hosts VALUES ('gitea', 'localhost');");
            db.close();
          `,
                path.join(desktop.dataDirectory, "chef.sqlite"),
              ]);
            }

            let window = await desktop.launch(environment);

            for (const [requestedProvider, expectedCli, expectedSignIns] of [
              [provider, "installed", accounts.map(({ hostname, login }) => ({ hostname, login }))],
              [otherProvider, "missing", []],
            ] as const) {
              const status = await window.evaluate(
                (provider) => globalThis.window.chef.request({ type: "forge-status", provider }),
                requestedProvider,
              );

              expect(status).toMatchObject({
                type: "forge-status",
                status: { cli: expectedCli, signIns: expectedSignIns },
              });
            }

            const requestsBeforeOtherProvider = methods.length;
            const rejectedRepositories = await window.evaluate(
              (provider) =>
                globalThis.window.chef.request({
                  type: "forge-repositories",
                  query: { provider, hostname: "127.0.0.1", page: 1 },
                }),
              otherProvider,
            );

            expect(rejectedRepositories.type).toBe("error");

            const rejectedClone = await window.evaluate(
              ({ provider, url }) =>
                globalThis.window.chef.request({
                  type: "create-project",
                  name: "Wrong CLI",
                  sources: [{ type: "clone", provider, url }],
                }),
              { provider: otherProvider, url: `${urls[0]}/ada/engine-1` },
            );

            expect(rejectedClone.type).toBe("error");
            expect(methods.length).toBe(requestsBeforeOtherProvider);
            await expect(
              access(path.join(desktop.projectsDirectory, "wrong-cli")),
            ).rejects.toMatchObject({ code: "ENOENT" });

            const snapshot = await window.evaluate(() =>
              globalThis.window.chef.request({ type: "snapshot" }),
            );

            expect(snapshot).toMatchObject({ type: "snapshot", snapshot: { projects: [] } });

            if (cli === "fj") {
              expect(snapshot).toMatchObject({
                snapshot: {
                  disabledForgeHosts: [
                    { provider: "forgejo", hostname: "localhost" },
                    { provider: "gitea", hostname: "localhost" },
                  ],
                },
              });
            }

            const repositories = async (hostname: string, page: number) => {
              const response = await window.evaluate(
                (query) => globalThis.window.chef.request({ type: "forge-repositories", query }),
                { provider, hostname, page },
              );

              if (response.type !== "forge-repositories")
                throw new Error(`Expected repositories, received ${JSON.stringify(response)}`);

              return response.page;
            };

            const first = await repositories("127.0.0.1", 1);

            expect(first.account).toBe("ada");
            expect(first.repositories.map((repository) => repository.fullName).sort()).toEqual(
              Array.from({ length: pageSize }, (_, index) => `ada/engine-${index + 1}`).sort(),
            );

            expect(first.nextPage).toBe(2);

            const second = await repositories("127.0.0.1", 2);

            expect(second.account).toBe("ada");
            expect(second.repositories.map((repository) => repository.fullName)).toEqual([
              "ada/engine-tail",
            ]);

            expect(second.nextPage).toBeNull();

            const otherHost = await repositories("localhost", 1);

            expect(otherHost.account).toBe("grace");
            expect(otherHost.repositories.map((repository) => repository.fullName)).toEqual([
              "grace/compiler",
            ]);

            repositoryReply = "empty";
            const empty = await repositories("127.0.0.1", 1);

            expect(empty.repositories).toEqual([]);
            expect(empty.nextPage).toBeNull();

            repositoryReply = "malformed";
            const malformed = await window.evaluate(
              (provider) =>
                globalThis.window.chef.request({
                  type: "forge-repositories",
                  query: { provider, hostname: "127.0.0.1", page: 1 },
                }),
              provider,
            );

            expect(malformed.type).toBe("error");
            expect(JSON.stringify(malformed)).not.toContain("fixture-ada");

            repositoryReply = "valid";

            await openSourceControl(window);

            await expect(hostingService(window, otherTitle)).toContainText(/isn.t installed/);

            await window.getByRole("link", { name: title, exact: true }).click();
            const hosts = window
              .getByRole("list", { name: `${title} hosts`, exact: true })
              .getByRole("listitem");

            await expect(hosts).toHaveCount(2);
            await expect(hosts.filter({ hasText: "127.0.0.1" })).toContainText("ada");
            await expect(hosts.filter({ hasText: "localhost" })).toContainText("grace");

            await hosts
              .getByRole("switch", { name: "Show 127.0.0.1 in the repository picker", exact: true })
              .click();

            if (cli === "fj") {
              await symlink(tea, path.join(binaries, "tea"));
              const configDirectory = path.join(desktop.directory, "config", "tea");
              await mkdir(configDirectory, { recursive: true });
              await writeFile(
                path.join(configDirectory, "config.yml"),
                [
                  "logins:",
                  `  - {name: grace, url: "${urls[1]}", token: fixture-grace, user: grace, default: true}`,
                ].join("\n"),
                { mode: 0o600 },
              );

              await window
                .getByRole("button", { name: "Refresh source control", exact: true })
                .click();

              const teaHost = window.getByRole("list", {
                name: "Gitea / Codeberg hosts",
                exact: true,
              });

              const teaBrowse = teaHost.getByRole("switch", {
                name: "Show localhost in the repository picker",
                exact: true,
              });

              const fjBrowse = hosts.getByRole("switch", {
                name: "Show localhost in the repository picker",
                exact: true,
              });

              await window.getByRole("link", { name: "Gitea / Codeberg", exact: true }).click();

              await expect(teaHost).toContainText("grace");
              await expect(teaBrowse).not.toBeChecked();

              await window.getByRole("link", { name: "Forgejo", exact: true }).click();

              await expect(fjBrowse).not.toBeChecked();

              await fjBrowse.click();

              await expect(fjBrowse).toBeChecked();

              await window.getByRole("link", { name: "Gitea / Codeberg", exact: true }).click();

              await expect(teaBrowse).not.toBeChecked();
            }

            await desktop.close();
            await desktop.stopDaemon();
            window = await desktop.launch(environment);

            if (cli === "fj") {
              await openSourceControl(window);

              for (const [forge, enabled] of [
                ["Gitea / Codeberg", false],
                ["Forgejo", true],
              ] as const) {
                await window.getByRole("link", { name: forge, exact: true }).click();
                const browse = window
                  .getByRole("list", { name: `${forge} hosts`, exact: true })
                  .getByRole("switch", {
                    name: "Show localhost in the repository picker",
                    exact: true,
                  });

                if (enabled) await expect(browse).toBeChecked();
                else await expect(browse).not.toBeChecked();
              }

              await window.evaluate(() => {
                location.hash = "#/";
              });
            }

            await window.getByRole("button", { name: "Add project", exact: true }).click();
            const drawer = window.getByRole("dialog", { name: "Add project", exact: true });

            await drawer.getByRole("button", { name: otherTitle, exact: true }).click();

            await expect(
              drawer.getByRole("button", { name: "Add by URL instead", exact: true }),
            ).toBeVisible();

            await expect(
              drawer.getByRole("button", { name: "grace/compiler", exact: true }),
            ).toHaveCount(0);

            await drawer.getByRole("button", { name: title, exact: true }).click();

            await expect(
              drawer.getByRole("button", { name: "grace/compiler", exact: true }),
            ).toBeVisible();

            await expect(
              drawer.getByRole("button", { name: "ada/engine-1", exact: true }),
            ).toHaveCount(0);

            await drawer.getByRole("button", { name: "grace/compiler", exact: true }).click();
            const projectName = `${cli} routed clone`;
            await drawer.getByLabel("Project name").fill(projectName);
            await drawer.getByRole("button", { name: "Create project", exact: true }).click();

            await expect(
              window.getByRole("heading", { name: projectName, level: 1, exact: true }),
            ).toBeVisible();

            expect(
              await readFile(
                path.join(
                  desktop.projectsDirectory,
                  `${cli}-routed-clone`,
                  "compiler",
                  "README.txt",
                ),
                "utf8",
              ),
            ).toBe("grace clone\n");

            const cloned = await window.evaluate(() =>
              globalThis.window.chef.request({ type: "snapshot" }),
            );

            expect(cloned).toMatchObject({
              type: "snapshot",
              snapshot: {
                projects: [
                  {
                    name: projectName,
                    repositories: [
                      {
                        provider,
                        repositoryPath: path.join(
                          desktop.projectsDirectory,
                          `${cli}-routed-clone`,
                          "compiler",
                        ),
                      },
                    ],
                  },
                ],
              },
            });

            expect(methods.every((method) => method === "GET")).toBe(true);
          },
          catch: (error) => error,
        }).pipe(
          Effect.ensuring(
            Effect.promise(async () => {
              for (const api of apis) {
                if (!api.listening) continue;
                api.closeAllConnections();
                await new Promise<void>((resolve, reject) =>
                  api.close((error) => (error ? reject(error) : resolve())),
                );
              }
            }),
          ),
        ),
      );
    });
  });
}
