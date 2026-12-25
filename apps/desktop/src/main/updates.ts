import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { Schema } from "effect";
import { app, ipcMain, net } from "electron";

import {
  applyUpdate,
  clearStagedUpdates,
  findInstallation,
  replaceAfterExit,
  restartAfterExit,
  stageUpdate,
  type Installation,
} from "./install-update";
import { decodeRelease, isNewerVersion, type Release, releaseFile } from "./release-feed";

type UpdateProgress = { readonly error: string | null } & (
  | { readonly status: "disabled" | "idle" | "checking" }
  | {
      readonly status: "available";
      readonly version: string;
      readonly manual: boolean;
      readonly url: string;
    }
  | { readonly status: "downloading"; readonly version: string; readonly percent: number }
  | { readonly status: "ready"; readonly version: string }
);

export type AppUpdate = UpdateProgress & { readonly currentVersion: string };

export type UpdatedRelease = {
  readonly version: string;
  readonly url: string;
  readonly thumbnail: string;
  readonly alt: string;
};

export type Updates = { readonly cancelInstall: () => void };

const publishedReleases = "https://github.com/suiramdev/chef/releases";
const checkInterval = 4 * 60 * 60 * 1000;
const checkTimeout = 30_000;

const UpdateRecord = Schema.Struct({
  version: Schema.String,
  failed: Schema.optional(Schema.String),
});

const decodeRecord = Schema.decodeUnknownSync(Schema.fromJsonString(UpdateRecord));

function releasesUrl(): string | null {
  if (!app.isPackaged) return null;
  if (process.env.CHEF_UPDATE_URL) return process.env.CHEF_UPDATE_URL;

  return app.getVersion().startsWith("0.0.0") ? null : publishedReleases;
}

async function latestRelease(releases: string): Promise<Release> {
  const response = await net.fetch(`${releases}/latest/download/release.json`, {
    cache: "no-store",
    signal: AbortSignal.timeout(checkTimeout),
  });

  if (!response.ok) throw new Error(`The release feed answered ${response.status}`);

  return decodeRelease(await response.text());
}

async function bundledRelease(releases: string): Promise<UpdatedRelease | null> {
  const directory = path.join(process.resourcesPath, "release");

  const files = await Promise.all([
    readFile(path.join(directory, "thumbnail.png"), "base64"),
    readFile(path.join(directory, "notes.md"), "utf8"),
  ]).catch(() => null);

  if (!files) return null;
  const [thumbnail, notes] = files;
  const version = app.getVersion();

  return {
    version,
    url: `${releases}/tag/v${version}`,
    thumbnail: `data:image/png;base64,${thumbnail}`,
    alt: /^!\[([^\]]*)\]/.exec(notes)?.[1] ?? "",
  };
}

export async function startUpdates(options: {
  readonly file: string;
  readonly dataDirectory: string;
  readonly publish: (update: AppUpdate) => void;
  readonly stopDaemon: () => Promise<void>;
}): Promise<Updates> {
  const currentVersion = app.getVersion();
  const releases = releasesUrl();
  let update: AppUpdate = { currentVersion, status: "disabled", error: null };
  let updated: UpdatedRelease | null = null;
  let installation: Installation | null = null;
  let staged: string | null = null;
  let archive: { url: string; sha256: string } | null = null;
  let installing = false;
  let record: typeof UpdateRecord.Type = { version: currentVersion };

  const publish = (progress: UpdateProgress) => {
    update = { currentVersion, ...progress };
    options.publish(update);
  };

  const save = (next: typeof UpdateRecord.Type) => {
    record = next;

    return writeFile(options.file, JSON.stringify(next)).catch((error: Error) =>
      console.warn("Could not save the state of updates:", error.message),
    );
  };

  const receive = (release: Release) => {
    const file = releaseFile(process.platform, process.arch);
    const sha256 = release.files[file];

    if (!releases || !sha256 || !isNewerVersion(release.version, currentVersion)) {
      publish({ status: "idle", error: null });

      return;
    }

    archive = { url: `${releases}/download/v${release.version}/${file}`, sha256 };
    publish({
      status: "available",
      version: release.version,
      manual: !installation || record.failed === release.version,
      url: `${releases}/tag/v${release.version}`,
      error: null,
    });
  };

  const check = async () => {
    if (!releases || (update.status !== "idle" && update.status !== "available")) return;
    const wasIdle = update.status === "idle";

    if (wasIdle) publish({ status: "checking", error: null });
    const checking = update;

    await latestRelease(releases).then(
      (release) => {
        if (update === checking) receive(release);
      },
      (error: Error) => {
        console.warn("Could not check for updates:", error.message);

        if (update === checking && wasIdle)
          publish({ status: "idle", error: "Chef couldn’t check for updates. Try again later." });
      },
    );
  };

  const download = async () => {
    if (update.status !== "available" || update.manual || !archive || !installation) return;
    const available = update;
    const { version } = available;

    publish({ status: "downloading", version, percent: 0, error: null });

    await stageUpdate(installation, {
      ...archive,
      onPercent: (percent) => {
        if (update.status === "downloading" && update.percent !== percent)
          publish({ status: "downloading", version, percent, error: null });
      },
    }).then(
      (directory) => {
        staged = directory;
        publish({ status: "ready", version, error: null });
      },
      (error: Error) => {
        console.warn("Could not download the update:", error.message);
        publish({ ...available, error: "The update couldn’t be downloaded. Try again." });
      },
    );
  };

  const install = async (): Promise<void> => {
    if (update.status !== "ready" || !installation || !staged) return restartAfterExit();
    const { version } = update;

    if (process.platform === "win32") {
      await options.stopDaemon();

      return replaceAfterExit(installation, staged, {
        file: options.file,
        content: JSON.stringify({ ...record, failed: version }),
      });
    }

    await applyUpdate(installation, staged).then(options.stopDaemon, async (error: Error) => {
      console.warn("Could not install the update:", error.message);
      await save({ ...record, failed: version });
    });

    restartAfterExit();
  };

  ipcMain.handle("chef:app-update", () => update);
  ipcMain.handle("chef:updated-release", () => updated);
  ipcMain.on("chef:check-for-app-update", () => void check());
  ipcMain.on("chef:acknowledge-updated-release", () => {
    if (!updated) return;
    updated = null;
    void save({ ...record, version: currentVersion });
  });

  ipcMain.on("chef:apply-app-update", () => {
    if (update.status === "ready") {
      installing = true;
      app.quit();
    } else void download();
  });

  app.on("will-quit", (event) => {
    if (!installing) return;
    event.preventDefault();
    void install().catch((error: Error) => {
      console.warn("Could not finish the update:", error.message);
      restartAfterExit();
    });
  });

  if (releases) {
    const stored = await readFile(options.file, "utf8")
      .then(decodeRecord)
      .catch(() => null);

    if (stored) record = stored;
    const cameFromOlder = stored
      ? isNewerVersion(currentVersion, stored.version)
      : existsSync(path.join(options.dataDirectory, "chef.sqlite"));

    if (cameFromOlder) updated = await bundledRelease(releases);
    if (!updated && stored?.version !== currentVersion)
      await save({ ...record, version: currentVersion });

    installation = await findInstallation();

    if (installation)
      await clearStagedUpdates(installation).catch((error: Error) =>
        console.warn("Could not remove the previous update:", error.message),
      );

    publish({ status: "idle", error: null });
    void check();
    setInterval(() => void check(), checkInterval);
  }

  return {
    cancelInstall: () => {
      installing = false;
    },
  };
}
