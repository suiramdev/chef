import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { tmpdir } from "node:os";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";

import { app, net } from "electron";
import { constants, createWriteStream, promises as fs } from "original-fs";

import { spawnInBackground } from "./background-process";
import { windowsInstallScript } from "./windows-install-script";

const run = promisify(execFile);
const stagingPrefix = ".chef-update-";
const downloadTimeout = 60 * 60 * 1000;

export type Installation = { readonly app: string; readonly directory: string };

export type UpdateSource = {
  readonly url: string;
  readonly sha256: string;
  readonly onPercent: (percent: number) => void;
};

export async function findInstallation(): Promise<Installation | null> {
  const executable = path.dirname(process.execPath);

  const installation =
    process.platform === "darwin"
      ? {
          app: path.resolve(executable, "../.."),
          directory: path.resolve(executable, "../../.."),
        }
      : { app: executable, directory: executable };

  return Promise.all([
    fs.access(installation.app, constants.W_OK),
    canWriteTo(installation.directory),
  ]).then(
    () => installation,
    () => null,
  );
}

async function canWriteTo(directory: string): Promise<void> {
  if (process.platform === "win32")
    await fs.rmdir(await fs.mkdtemp(path.join(directory, stagingPrefix)));
  else await fs.access(directory, constants.W_OK);
}

export async function clearStagedUpdates({ directory }: Installation): Promise<void> {
  for (const entry of await fs.readdir(directory))
    if (entry.startsWith(stagingPrefix))
      await fs.rm(path.join(directory, entry), { recursive: true, force: true });
}

export async function stageUpdate(
  installation: Installation,
  source: UpdateSource,
): Promise<string> {
  const staging = await fs.mkdtemp(path.join(installation.directory, stagingPrefix));

  await unpack(installation, source, staging).catch(async (error: Error) => {
    await fs.rm(staging, { recursive: true, force: true });

    throw error;
  });

  return staging;
}

async function unpack(
  installation: Installation,
  source: UpdateSource,
  staging: string,
): Promise<void> {
  const archive = path.join(staging, "archive");
  const unpacked = path.join(staging, "new");

  await download(source, archive);
  await fs.mkdir(unpacked);

  if (process.platform === "darwin") {
    await run("ditto", ["-x", "-k", archive, unpacked]);
    await checkSignature(installation.app, path.join(unpacked, "Chef.app"));
  } else if (process.platform === "win32")
    await run(
      path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe"),
      ["-xf", archive, "-C", unpacked, "--strip-components=1"],
      { windowsHide: true },
    );
  else await run("tar", ["-xzf", archive, "-C", unpacked, "--strip-components=1"]);

  await fs.rm(archive);
}

export function restartAfterExit(): void {
  if (process.platform === "win32") {
    app.relaunch();
    app.exit();

    return;
  }

  spawn(
    "/bin/sh",
    [
      "-c",
      'while kill -0 "$0" 2>/dev/null; do sleep 0.1; done; exec "$@"',
      String(process.pid),
      process.execPath,
      ...process.argv.slice(1),
    ],
    { detached: true, stdio: "ignore" },
  ).unref();

  app.exit();
}

async function* chunks(body: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array> {
  const reader = body.getReader();
  let next = await reader.read();

  while (!next.done) {
    yield next.value;
    next = await reader.read();
  }
}

async function download(source: UpdateSource, destination: string): Promise<void> {
  const response = await net.fetch(source.url, { signal: AbortSignal.timeout(downloadTimeout) });

  if (!response.ok || !response.body) throw new Error(`The download answered ${response.status}`);
  const total = Number(response.headers.get("content-length"));
  const hash = createHash("sha256");
  let received = 0;

  const measure = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      hash.update(chunk);
      received += chunk.length;

      if (total > 0) source.onPercent(Math.min(100, Math.floor((received / total) * 100)));
      done(null, chunk);
    },
  });

  await pipeline(chunks(response.body), measure, createWriteStream(destination));

  if (hash.digest("hex") !== source.sha256)
    throw new Error("The download doesn't match its published checksum");
}

async function signingTeam(app: string): Promise<string | null> {
  const { stderr } = await run("codesign", ["--display", "--verbose=2", app]);
  const team = /^TeamIdentifier=(.+)$/m.exec(stderr)?.[1];

  return team && team !== "not set" ? team : null;
}

async function checkSignature(installed: string, update: string): Promise<void> {
  await run("codesign", ["--verify", "--deep", "--strict", update]);
  const team = await signingTeam(installed).catch(() => null);

  if (team && team !== (await signingTeam(update)))
    throw new Error("The update isn't signed by the developer of this app");
}

export async function replaceAfterExit(
  installation: Installation,
  staging: string,
  failure: { readonly file: string; readonly content: string },
): Promise<void> {
  const script = path.join(staging, "install.ps1");

  await fs.mkdir(path.join(staging, "old"));
  await fs.writeFile(script, windowsInstallScript);

  const helper = spawnInBackground(
    path.join(
      process.env.SystemRoot ?? "C:\\Windows",
      "System32/WindowsPowerShell/v1.0/powershell.exe",
    ),
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script],
    {
      cwd: tmpdir(),
      env: {
        ...process.env,
        CHEF_UPDATE_PID: String(process.pid),
        CHEF_UPDATE_APP: installation.app,
        CHEF_UPDATE_STAGING: staging,
        CHEF_UPDATE_EXECUTABLE: process.execPath,
        CHEF_UPDATE_ARGUMENTS: process.argv
          .slice(1)
          .map((argument) => `"${argument}"`)
          .join(" "),
        CHEF_UPDATE_FAILURE_FILE: failure.file,
        CHEF_UPDATE_FAILURE: failure.content,
      },
    },
  );

  await once(helper, "spawn");
  app.exit();
}

export async function applyUpdate(installation: Installation, staging: string): Promise<void> {
  const unpacked = path.join(staging, "new");
  const replaced = path.join(staging, "old");

  const moves =
    process.platform === "darwin"
      ? [{ from: path.join(unpacked, "Chef.app"), to: installation.app }]
      : (await fs.readdir(unpacked)).map((entry) => ({
          from: path.join(unpacked, entry),
          to: path.join(installation.app, entry),
        }));

  const undo: Array<() => Promise<void>> = [];

  const replace = async ({ from, to }: { from: string; to: string }) => {
    const kept = path.join(replaced, path.basename(to));

    const existed = await fs.rename(to, kept).then(
      () => true,
      (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return false;

        throw error;
      },
    );

    undo.push(async () => {
      await fs.rm(to, { recursive: true, force: true });

      if (existed) await fs.rename(kept, to);
    });

    await fs.rename(from, to);
  };

  const replaceAll = async () => {
    for (const move of moves) await replace(move);
  };

  await fs.mkdir(replaced);

  await replaceAll().catch(async (error: Error) => {
    for (const step of undo.toReversed()) await step();

    throw error;
  });
}
