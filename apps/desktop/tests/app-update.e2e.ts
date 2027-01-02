import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { cp, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { type DesktopFixture, openFooterLink, withDesktop } from "./desktop-fixture";

const version = "9.8.7";
const packageName = `Chef-${process.platform}-${process.arch}`;
const archiveName = `${packageName}.${process.platform === "linux" ? "tar.gz" : "zip"}`;
const windows = process.env.SystemRoot ?? "C:\\Windows";
const releaseExample = path.resolve(process.cwd(), "../../releases/0.2.0");

const infoPlist = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>Chef</string>
<key>CFBundleIdentifier</key><string>dev.chef.update-test</string>
<key>CFBundlePackageType</key><string>APPL</string>
</dict></plist>
`;

async function buildUpdate(directory: string): Promise<Buffer> {
  const relaunched = path.join(directory, "relaunched");
  const script = `#!/bin/sh\necho ${version} > "${relaunched}"\n`;
  const source = path.join(directory, "update", packageName);
  const archive = path.join(directory, "update", archiveName);

  if (process.platform === "darwin") {
    const app = path.join(source, "Chef.app");

    await mkdir(path.join(app, "Contents/MacOS"), { recursive: true });
    await writeFile(path.join(app, "Contents/Info.plist"), infoPlist);
    await writeFile(path.join(app, "Contents/MacOS/Chef"), script, { mode: 0o755 });
    execFileSync("codesign", ["--force", "--sign", "-", app]);
    execFileSync("ditto", ["-c", "-k", "--keepParent", app, archive]);
  } else if (process.platform === "win32") {
    const program = path.join(directory, "update", "Chef.cs");

    await mkdir(source, { recursive: true });
    await writeFile(
      program,
      `class Chef { static void Main() { System.IO.File.WriteAllText(@"${relaunched}", "${version}\\n"); } }`,
    );

    execFileSync(path.join(windows, "Microsoft.NET/Framework64/v4.0.30319/csc.exe"), [
      "/nologo",
      "/target:winexe",
      `/out:${path.join(source, "Chef.exe")}`,
      program,
    ]);

    execFileSync(path.join(windows, "System32/tar.exe"), [
      "-a",
      "-cf",
      archive,
      "-C",
      path.dirname(source),
      packageName,
    ]);
  } else {
    await mkdir(source, { recursive: true });
    await writeFile(path.join(source, "Chef"), script, { mode: 0o755 });
    execFileSync("tar", ["-czf", archive, "-C", path.dirname(source), packageName]);
  }

  return readFile(archive);
}

async function withReleases(
  archive: Buffer,
  sha256: string,
  run: (url: string) => Promise<void>,
): Promise<void> {
  const server = createServer((request, response) => {
    if (request.url === "/latest/download/release.json")
      response.end(JSON.stringify({ version, files: { [archiveName]: sha256 } }));
    else if (request.url === `/download/v${version}/${archiveName}`)
      response.setHeader("content-length", archive.length).end(archive);
    else response.writeHead(404).end();
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();

  if (!(address instanceof Object)) throw new Error("Expected a TCP port");

  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

const digest = (archive: Buffer) => createHash("sha256").update(archive).digest("hex");

function installed(desktop: DesktopFixture) {
  const directory = path.join(desktop.directory, packageName);

  return process.platform === "darwin"
    ? {
        directory,
        executable: path.join(directory, "Chef.app/Contents/MacOS/Chef"),
        resources: path.join(directory, "Chef.app/Contents/Resources"),
      }
    : {
        directory,
        executable: path.join(directory, process.platform === "win32" ? "Chef.exe" : "Chef"),
        resources: path.join(directory, "resources"),
      };
}

test("an update whose notification was dismissed installs from Settings and restarts Chef", async () => {
  await withDesktop(async (desktop) => {
    const archive = await buildUpdate(desktop.directory);

    await withReleases(archive, digest(archive), async (url) => {
      let window = await desktop.launch({ CHEF_UPDATE_URL: url });
      const notice = () =>
        window.getByRole("listitem").filter({ hasText: `Chef ${version} is available` });

      await expect(notice().getByRole("button", { name: "Update", exact: true })).toBeVisible();

      await notice().getByRole("button", { name: "Close toast" }).click();

      await expect(notice()).toHaveCount(0);

      await desktop.close();

      window = await desktop.launch({ CHEF_UPDATE_URL: url });
      await openFooterLink(window, "Settings");
      const updates = window.getByRole("region", { name: "Updates", exact: true });

      await expect(updates.getByRole("status")).toHaveText(`Chef ${version} is available.`);
      await expect(notice()).toHaveCount(0);

      await updates.getByRole("button", { name: "Update", exact: true }).click();

      await expect(updates.getByRole("status")).toHaveText(
        `Chef ${version} is ready. Restart Chef to finish updating.`,
      );

      const exited = once(desktop.application().process(), "exit");

      await updates.getByRole("button", { name: "Restart to update", exact: true }).click();
      await exited;

      await expect
        .poll(
          () => readFile(path.join(desktop.directory, "relaunched"), "utf8").catch(() => undefined),
          { timeout: 30_000 },
        )
        .toBe(`${version}\n`);

      const replaced = await readFile(installed(desktop).executable);
      const encoding = process.platform === "win32" ? "utf16le" : "utf8";

      expect(replaced.includes(Buffer.from(version, encoding))).toBe(true);

      expect(await readdir(desktop.dataDirectory)).not.toContain("daemon.lock");
    });
  });
});

test("an update that doesn't match its checksum is refused and leaves Chef as it was", async () => {
  await withDesktop(async (desktop) => {
    const archive = await buildUpdate(desktop.directory);

    await withReleases(archive, "0".repeat(64), async (url) => {
      const { directory } = installed(desktop);
      const before = await readdir(directory);
      const window = await desktop.launch({ CHEF_UPDATE_URL: url });

      await window
        .getByRole("listitem")
        .filter({ hasText: `Chef ${version} is available` })
        .getByRole("button", { name: "Update", exact: true })
        .click();

      const failure = window
        .getByRole("listitem")
        .filter({ hasText: "The update couldn’t be downloaded." });

      await expect(failure.getByRole("button", { name: "Try again", exact: true })).toBeVisible();
      expect(await readdir(directory)).toEqual(before);
    });
  });
});

test("an updated Chef shows the release's thumbnail until the user reads the changelog", async () => {
  await withDesktop(async (desktop) => {
    const profile = path.join(desktop.dataDirectory, "profile");
    const environment = { CHEF_UPDATE_URL: "http://127.0.0.1:9/releases" };

    await cp(releaseExample, path.join(installed(desktop).resources, "release"), {
      recursive: true,
    });

    await mkdir(profile, { recursive: true });
    await writeFile(path.join(profile, "updates.json"), JSON.stringify({ version: "0.0.0-rc.1" }));

    let window = await desktop.launch(environment);
    const changelog = () => window.getByRole("listitem").filter({ hasText: "Chef is now on" });

    await expect(changelog().getByRole("img", { name: /^What’s new in 0\.2/ })).toBeVisible();
    await expect
      .poll(() =>
        changelog()
          .getByRole("img")
          .evaluate((image) => image instanceof HTMLImageElement && image.naturalWidth),
      )
      .toBe(1600);

    const opened = await desktop.captureExternalLinks(async (links) => {
      await changelog().getByRole("button", { name: "Read the changelog", exact: true }).click();

      await expect.poll(links).toHaveLength(1);
    });

    expect(opened).toEqual(["http://127.0.0.1:9/releases/tag/v0.0.0"]);
    await expect(changelog()).toHaveCount(0);

    await desktop.close();

    window = await desktop.launch(environment);
    await openFooterLink(window, "Settings");

    await expect(
      window.getByRole("region", { name: "Updates", exact: true }).getByRole("status"),
    ).toHaveText("Chef couldn’t check for updates. Try again later.");

    await expect(changelog()).toHaveCount(0);
  });
});
