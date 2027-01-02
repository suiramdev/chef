import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";

import type { Database } from "@chef/database";
import {
  npmPageSource,
  type PluginCatalog,
  type PluginPackage as InstalledPackage,
  type PluginUpdate,
} from "@chef/domain";
import { Effect, Option, Schema } from "effect";
import { log } from "evlog";

import { PluginError, PluginPackageError } from "./errors";
import { isPinned, PackageManager, remoteSource, samePackage } from "./package-manager";
import type { PluginChanges } from "./plugin-changes";
import { assertBuilt, Plugins, type PluginPackage } from "./plugins";

export interface PluginPackagesOptions {
  readonly dataDirectory: string;
  readonly database: Pick<
    Database,
    | "pluginPackages"
    | "addPluginPackage"
    | "removePluginPackage"
    | "plugins"
    | "savePlugins"
    | "pluginsWithData"
    | "deletePluginData"
  >;
  readonly plugins?: Plugins;
  readonly pluginChanges?: PluginChanges;
}

export const normalizeSource = (input: string): string => {
  const link = input.trim();
  const source = npmPageSource(link) ?? link;

  if (/^https?:\/\/(www\.)?npmjs\.com(\/|$)/i.test(source))
    throw new PluginPackageError(
      "This npmjs.com link isn't a package's page. Enter npm: followed by the package's name.",
      "source",
    );

  if (remoteSource.test(source)) return source;

  const path =
    source === "~" || source.startsWith("~/") ? join(homedir(), source.slice(1)) : source;

  if (!isAbsolute(path))
    throw new PluginPackageError(
      "Enter the full path to the folder, starting with / or ~/.",
      "source",
    );

  return resolve(path);
};

const PackageManifest = Schema.fromJsonString(
  Schema.Struct({
    version: Schema.optional(Schema.String),
    chef: Schema.optional(Schema.Unknown),
  }),
);

const decodeManifest = Schema.decodeUnknownOption(PackageManifest);

const readManifest = (root: string): typeof PackageManifest.Type => {
  const path = join(root, "package.json");

  return existsSync(path)
    ? Option.getOrElse(decodeManifest(readFileSync(path, "utf8")), () => ({}))
    : {};
};

const missingTool = (message: string): string | undefined => {
  const tool = /spawn (npm|git)(?:\.cmd)? ENOENT/.exec(message)?.[1];

  if (!tool) return undefined;

  return tool === "git"
    ? "Git isn't available on the PATH of the computer running Chef. Install Git, then try again."
    : "npm isn't available on the PATH of the computer running Chef. Install Node.js, which includes npm, then try again.";
};

const explain = (cause: unknown): string => {
  const message = cause instanceof Error ? cause.message : String(cause);

  return missingTool(message) ?? message;
};

export class PluginPackages {
  readonly directory: string;

  private readonly manager: PackageManager;
  private queue: Promise<unknown> = Promise.resolve();
  private updates = new Set<string>();
  private checkedAt: string | null = null;
  private changes = 0;
  private readonly plugins: Plugins;

  constructor(private readonly options: PluginPackagesOptions) {
    this.plugins = options.plugins ?? new Plugins(options.database);
    this.directory = join(options.dataDirectory, "plugin-packages");
    this.manager = new PackageManager(this.directory);
  }

  get revision(): number {
    return this.changes;
  }

  catalog(installed?: string): Promise<PluginCatalog> {
    return this.readCatalog(installed).finally(() => this.options.pluginChanges?.publish());
  }

  private async readCatalog(installed: string | undefined): Promise<PluginCatalog> {
    const sources = await this.options.database.pluginPackages();
    const plugins = await this.plugins.sync(
      sources.flatMap((source) => this.pluginPackage(source) ?? []),
      installed,
    );

    const packages = sources.map((source): InstalledPackage => {
      const root = this.manager.root(source);

      return {
        source,
        local: !remoteSource.test(source),
        version: (root === undefined ? undefined : readManifest(root).version) ?? null,
        pinned: isPinned(source),
        updateAvailable: this.updates.has(source),
      };
    });

    this.options.pluginChanges?.record(
      "packages",
      { packages },
      { first: this.changes > 0 ? "changed" : "known" },
    );

    return { packages, plugins, updatesCheckedAt: this.checkedAt };
  }

  install(input: string): Promise<PluginCatalog> {
    return this.serial(async () => {
      const source = normalizeSource(input);

      if (!remoteSource.test(source) && !existsSync(source))
        throw new PluginPackageError(`Nothing exists at ${source}.`, "source");

      const sources = await this.options.database.pluginPackages();
      const replaced = this.replacedBy(sources, source);

      await this.manager.install(source).catch((cause: unknown) => {
        log.warn({ action: "plugin_package_install_failed", source, error: explain(cause) });

        throw new PluginPackageError(`Couldn't install ${source}. ${explain(cause)}`, "source");
      });

      await this.assertInstallable(source, { added: !sources.includes(source), replaced });
      await this.options.database.addPluginPackage(source, replaced);
      this.changes += 1;

      for (const entry of [source, ...replaced]) this.updates.delete(entry);

      log.info({ action: "plugin_package_installed", source, replaced });

      return this.catalog(source);
    });
  }

  remove(source: string, deleteData = false): Promise<PluginCatalog> {
    return this.serial(async () => {
      if (!(await this.options.database.pluginPackages()).includes(source))
        throw new PluginPackageError("This package isn't installed anymore.", "source");

      await this.manager.remove(source).catch((cause: unknown) => {
        throw new PluginPackageError(`Couldn't remove ${source}. ${explain(cause)}`, "source");
      });

      if (deleteData) await this.plugins.deleteData(source);

      await this.options.database.removePluginPackage(source);
      this.changes += 1;
      this.updates.delete(source);

      log.info({ action: "plugin_package_removed", source });

      return this.catalog();
    });
  }

  update(requested: ReadonlyArray<string>): Promise<PluginCatalog> {
    return this.serial(async () => {
      const sources = await this.options.database.pluginPackages();
      const failures: string[] = [];

      for (const source of requested.filter((entry) => sources.includes(entry))) {
        await this.manager.update(source).then(
          () => this.updates.delete(source),
          (cause: unknown) => failures.push(`${source}: ${explain(cause)}`),
        );
      }

      this.changes += 1;

      const catalog = await this.catalog();

      if (failures.length > 0)
        throw new PluginPackageError(
          `Some packages didn't update. ${failures.join(" ")}`,
          "source",
        );

      return catalog;
    });
  }

  async describeUpdates(requested: ReadonlyArray<string>): Promise<ReadonlyArray<PluginUpdate>> {
    const directory = await mkdtemp(join(tmpdir(), "chef-plugin-update-"));

    return this.describeDownloads(requested, directory).finally(() =>
      rm(directory, { recursive: true, force: true }),
    );
  }

  private async describeDownloads(
    requested: ReadonlyArray<string>,
    directory: string,
  ): Promise<ReadonlyArray<PluginUpdate>> {
    const sources = await this.options.database.pluginPackages();
    const downloads = new PackageManager(directory, { scripts: false });
    const updates: PluginUpdate[] = [];

    for (const source of requested.filter((entry) => sources.includes(entry))) {
      await downloads.install(source).catch((cause: unknown) => {
        throw new PluginPackageError(`Couldn't download ${source}. ${explain(cause)}`, "source");
      });

      const next = downloads.root(source);
      const update =
        next === undefined
          ? undefined
          : await this.plugins.describeUpdate(source, this.manager.root(source), next);

      if (update) updates.push(update);
    }

    return updates;
  }

  checkForUpdates(): Promise<PluginCatalog> {
    return this.serial(async () => {
      const sources = await this.options.database.pluginPackages();
      const available = await Promise.all(
        sources.map(async (source) =>
          (await this.manager.updateAvailable(source).catch((cause: unknown) => {
            throw new PluginPackageError(`Couldn't check for package updates. ${explain(cause)}`);
          }))
            ? [source]
            : [],
        ),
      );

      this.updates = new Set(available.flat());
      this.checkedAt = new Date().toISOString();

      return this.catalog();
    });
  }

  private pluginPackage(source: string): PluginPackage | undefined {
    const root = this.manager.root(source);

    return root === undefined ? undefined : { source, root };
  }

  private replacedBy(sources: ReadonlyArray<string>, source: string): ReadonlyArray<string> {
    return Effect.runSync(
      Effect.try({
        try: () => sources.filter((entry) => entry !== source && samePackage(entry, source)),
        catch: (cause) => new PluginPackageError(explain(cause), "source"),
      }),
    );
  }

  private async assertInstallable(
    source: string,
    { added, replaced }: { readonly added: boolean; readonly replaced: ReadonlyArray<string> },
  ): Promise<void> {
    const check = async () => {
      const found = this.pluginPackage(source);

      if (!found || readManifest(found.root).chef === undefined)
        throw new PluginError('It isn\'t a Chef plug-in: its package.json has no "chef" section.');

      await this.plugins.assertInstallable(found, replaced);

      if (remoteSource.test(source)) await assertBuilt(found.root);
    };

    await check().catch(async (cause: unknown) => {
      if (added) {
        await this.manager.remove(source);

        for (const previous of replaced)
          await this.manager.install(previous).catch((failure: unknown) => {
            log.warn({
              action: "plugin_package_restore_failed",
              source: previous,
              error: explain(failure),
            });
          });
      }

      throw cause instanceof PluginError
        ? new PluginPackageError(`Couldn't install ${source}. ${cause.message}`, "source")
        : cause;
    });
  }

  private serial<T>(run: () => Promise<T>): Promise<T> {
    const next = this.queue.then(run, run);

    this.queue = next.catch(() => undefined);

    return next;
  }
}
