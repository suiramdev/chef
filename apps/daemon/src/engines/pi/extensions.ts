import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";

import type { Database } from "@chef/database";
import {
  npmPageSource,
  PluginManifest,
  type PiExtensionCatalog,
  type PiExtensionEntry,
  type PiPackage,
  type PluginUpdate,
} from "@chef/domain";
import type * as PiSdk from "@earendil-works/pi-coding-agent";
import { Option, Schema } from "effect";
import { log } from "evlog";

import { PluginError } from "../../plugins/errors";
import type { PluginChanges } from "../../plugins/plugin-changes";
import { assertBuilt, Plugins, type PluginPackage } from "../../plugins/plugins";
import { loadPiSdk, openPiDirectory } from "./sdk";

export class PiExtensionError extends Error {
  constructor(
    message: string,
    readonly field?: "path" | "source",
  ) {
    super(message);
  }
}

export interface PiExtensionsOptions {
  readonly dataDirectory: string;
  readonly database: Pick<
    Database,
    | "piExtensions"
    | "setPiExtensionEnabled"
    | "piPackages"
    | "addPiPackage"
    | "removePiPackage"
    | "plugins"
    | "savePlugins"
    | "pluginsWithData"
    | "deletePluginData"
  >;
  readonly plugins?: Plugins;
  readonly pluginChanges?: PluginChanges;
}

export type PiPackageSetting = string | { readonly source: string; readonly extensions: string[] };

export interface PiExtensionSettings {
  readonly extensions: ReadonlyArray<string>;
  readonly packages: ReadonlyArray<PiPackageSetting>;
}

const posix = (path: string) => (sep === "/" ? path : path.replaceAll(sep, "/"));

const remote = /^(npm:|git:|https?:\/\/|ssh:\/\/|git@)/;

export const normalizePiSource = (input: string): string => {
  const link = input.trim();
  const source = npmPageSource(link) ?? link;

  if (/^https?:\/\/(www\.)?npmjs\.com(\/|$)/i.test(source))
    throw new PiExtensionError(
      "This npmjs.com link isn't a package's page. Enter npm: followed by the package's name.",
      "source",
    );

  if (remote.test(source)) return source;

  const path =
    source === "~" || source.startsWith("~/") ? join(homedir(), source.slice(1)) : source;

  if (!isAbsolute(path))
    throw new PiExtensionError(
      "Enter the full path to the folder, starting with / or ~/.",
      "source",
    );

  return resolve(path);
};

const isPinned = (source: string): boolean => {
  if (source.startsWith("npm:")) return /^npm:(@[^/]+\/)?[^@]+@.+$/.test(source);

  if (!remote.test(source)) return false;

  const path = source.replace(/^[a-z]+:\/\//, "").replace(/^git:/, "");

  return /@[^/@]+$/.test(path.slice(path.indexOf("/") + 1));
};

const PackageManifest = Schema.fromJsonString(
  Schema.Struct({
    name: Schema.optional(Schema.String),
    version: Schema.optional(Schema.String),
    pi: Schema.optional(Schema.Unknown),
    chef: Schema.optional(Schema.Unknown),
  }),
);

const decodeManifest = Schema.decodeUnknownOption(PackageManifest);
const decodePlugin = Schema.decodeUnknownOption(PluginManifest);

const readManifest = (root: string): typeof PackageManifest.Type => {
  const path = join(root, "package.json");

  return existsSync(path)
    ? Option.getOrElse(decodeManifest(readFileSync(path, "utf8")), () => ({}))
    : {};
};

const missingTool = (message: string): string | undefined => {
  const tool = /spawn (npm|git|bun|pnpm|yarn) ENOENT/.exec(message)?.[1];

  if (!tool) return undefined;

  return tool === "git"
    ? "Git isn't available on the PATH of the computer running Chef. Install Git, then try again."
    : `${tool} isn't available on the PATH of the computer running Chef. Install Node.js, which includes npm, then try again.`;
};

const explain = (cause: unknown): string => {
  const message = cause instanceof Error ? cause.message : String(cause);

  return missingTool(message) ?? message;
};

export class PiExtensions {
  readonly directory: string;

  private readonly agentDir: string;
  private queue: Promise<unknown> = Promise.resolve();
  private updates = new Set<string>();
  private checkedAt: string | null = null;
  private changes = 0;
  private readonly plugins: Plugins;

  constructor(private readonly options: PiExtensionsOptions) {
    this.plugins = options.plugins ?? new Plugins(options.database);
    const { agentDir } = openPiDirectory(options.dataDirectory);

    this.agentDir = agentDir;
    this.directory = join(agentDir, "extensions");
  }

  get revision(): number {
    return this.changes;
  }

  catalog(installed?: string): Promise<PiExtensionCatalog> {
    return this.readCatalog(installed).finally(() => this.options.pluginChanges?.publish());
  }

  private async readCatalog(installed: string | undefined): Promise<PiExtensionCatalog> {
    const sdk = await this.sdk();
    const sources = await this.options.database.piPackages();
    const { manager } = this.packages(sdk, sources);
    const plugins = await this.plugins.sync(
      sources.flatMap((source) => this.pluginPackage(manager, source) ?? []),
      installed,
    );

    const resolved = await this.packages(sdk, await this.piSources(sources)).manager.resolve(
      async () => "skip",
    );

    const extensions = await this.entries(resolved);

    const packages = sources.map((source): PiPackage => {
      const root = this.packageRoot(manager, source);
      const version = root === undefined ? undefined : readManifest(root).version;

      return {
        source,
        local: !remote.test(source),
        version: version ?? null,
        pinned: isPinned(source),
        updateAvailable: this.updates.has(source),
      };
    });

    this.options.pluginChanges?.record(
      "packages",
      { extensions, packages },
      { first: this.changes > 0 ? "changed" : "known" },
    );

    return {
      directory: this.directory,
      agentDirectory: this.agentDir,
      extensions,
      packages,
      plugins,
      updatesCheckedAt: this.checkedAt,
    };
  }

  async setEnabled(path: string, enabled: boolean): Promise<PiExtensionCatalog> {
    const target = resolve(path);
    const catalog = await this.catalog();
    const found = catalog.extensions.find((entry) => entry.path === target);

    if (!found)
      throw new PiExtensionError(
        "No Pi extension lives at this path anymore. Refresh the list and try again.",
        "path",
      );

    await this.options.database.setPiExtensionEnabled(target, enabled);
    this.changes += 1;

    log.info({ action: "pi_extension_toggled", name: found.name, enabled });

    return this.catalog();
  }

  install(input: string): Promise<PiExtensionCatalog> {
    return this.serial(async () => {
      const source = normalizePiSource(input);

      if (!remote.test(source) && !existsSync(source))
        throw new PiExtensionError(`Nothing exists at ${source}.`, "source");

      const sdk = await this.sdk();
      const sources = await this.options.database.piPackages();
      const replaced = this.samePackage(sdk, sources, source);
      const { manager } = this.packages(sdk, [
        ...sources.filter((entry) => !replaced.includes(entry)),
        source,
      ]);

      await manager.install(source).catch((cause: unknown) => {
        log.warn({ action: "pi_package_install_failed", source, error: explain(cause) });

        throw new PiExtensionError(`Couldn't install ${source}. ${explain(cause)}`, "source");
      });

      await this.assertInstallable(manager, source, {
        added: !sources.includes(source),
        replaced,
      });

      await this.options.database.addPiPackage(source, replaced);
      this.changes += 1;

      for (const entry of [source, ...replaced]) this.updates.delete(entry);

      log.info({ action: "pi_package_installed", source, replaced });

      return this.catalog(source);
    });
  }

  remove(source: string, deleteData = false): Promise<PiExtensionCatalog> {
    return this.serial(async () => {
      const sources = await this.options.database.piPackages();

      if (!sources.includes(source))
        throw new PiExtensionError("This package isn't installed anymore.", "source");

      const { manager } = this.packages(await this.sdk(), sources);

      await manager.remove(source).catch((cause: unknown) => {
        throw new PiExtensionError(`Couldn't remove ${source}. ${explain(cause)}`, "source");
      });

      if (deleteData) await this.plugins.deleteData(source);

      await this.options.database.removePiPackage(source);
      this.changes += 1;
      this.updates.delete(source);

      log.info({ action: "pi_package_removed", source });

      return this.catalog();
    });
  }

  update(requested: ReadonlyArray<string>): Promise<PiExtensionCatalog> {
    return this.serial(async () => {
      const sources = await this.options.database.piPackages();
      const { manager } = this.packages(await this.sdk(), sources);
      const failures: string[] = [];

      for (const source of requested.filter((entry) => sources.includes(entry))) {
        await manager.update(source).then(
          () => this.updates.delete(source),
          (cause: unknown) => failures.push(`${source}: ${explain(cause)}`),
        );
      }

      this.changes += 1;

      const catalog = await this.catalog();

      if (failures.length > 0)
        throw new PiExtensionError(`Some packages didn't update. ${failures.join(" ")}`, "source");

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
    const sdk = await this.sdk();
    const sources = await this.options.database.piPackages();
    const { manager } = this.packages(sdk, sources);
    const updates: PluginUpdate[] = [];

    const withoutInstallScripts = new sdk.DefaultPackageManager({
      cwd: directory,
      agentDir: directory,
      settingsManager: sdk.SettingsManager.inMemory(
        { npmCommand: ["npm", "--ignore-scripts"] },
        { projectTrusted: false },
      ),
    });

    for (const source of requested.filter((entry) => sources.includes(entry))) {
      await withoutInstallScripts.install(source).catch((cause: unknown) => {
        throw new PiExtensionError(`Couldn't download ${source}. ${explain(cause)}`, "source");
      });

      const next = this.packageRoot(withoutInstallScripts, source);
      const update =
        next === undefined
          ? undefined
          : await this.plugins.describeUpdate(source, this.packageRoot(manager, source), next);

      if (update) updates.push(update);
    }

    return updates;
  }

  checkForUpdates(): Promise<PiExtensionCatalog> {
    return this.serial(async () => {
      const sources = await this.options.database.piPackages();

      if (sources.length > 0) {
        const { manager } = this.packages(await this.sdk(), sources);
        const updates = await manager.checkForAvailableUpdates().catch((cause: unknown) => {
          throw new PiExtensionError(`Couldn't check for package updates. ${explain(cause)}`);
        });

        this.updates = new Set(updates.map((update) => update.source));
      }

      this.checkedAt = new Date().toISOString();

      return this.catalog();
    });
  }

  async sessionSettings(): Promise<PiExtensionSettings> {
    const disabled = new Set(
      [...(await this.extensionState())].flatMap(([path, enabled]) => (enabled ? [] : [path])),
    );

    const sources = await this.piSources(await this.options.database.piPackages());
    const extensions = [...disabled].map((path) => `-${posix(relative(this.agentDir, path))}`);

    if (disabled.size === 0 || sources.length === 0) return { extensions, packages: sources };

    const { manager } = this.packages(await this.sdk(), sources);
    const resolved = await manager.resolve(async () => "skip");

    return {
      extensions,
      packages: sources.flatMap((source) => this.packageSetting(source, resolved, disabled)),
    };
  }

  private pluginPackage(
    manager: PiSdk.DefaultPackageManager,
    source: string,
  ): PluginPackage | undefined {
    const root = this.packageRoot(manager, source);

    return root === undefined ? undefined : { source, root };
  }

  private async piSources(sources: ReadonlyArray<string>): Promise<ReadonlyArray<string>> {
    const chefOnly = await this.plugins.withoutPi(sources);

    return sources.filter((source) => !chefOnly.has(source));
  }

  private async assertInstallable(
    manager: PiSdk.DefaultPackageManager,
    source: string,
    { added, replaced }: { readonly added: boolean; readonly replaced: ReadonlyArray<string> },
  ): Promise<void> {
    const found = this.pluginPackage(manager, source);

    if (!found) return;

    const check = async () => {
      await this.plugins.assertInstallable(found, replaced);

      if (remote.test(source)) await assertBuilt(found.root);
    };

    await check().catch(async (cause: unknown) => {
      if (added) {
        await manager.remove(source);

        for (const previous of replaced)
          await manager.install(previous).catch((cause: unknown) => {
            log.warn({
              action: "pi_package_restore_failed",
              source: previous,
              error: explain(cause),
            });
          });
      }

      throw cause instanceof PluginError
        ? new PiExtensionError(`Couldn't install ${source}. ${cause.message}`, "source")
        : cause;
    });
  }

  private async extensionState(): Promise<ReadonlyMap<string, boolean>> {
    return new Map(
      (await this.options.database.piExtensions()).map((entry) => [
        resolve(entry.path),
        entry.enabled,
      ]),
    );
  }

  private packageSetting(
    source: string,
    resolved: PiSdk.ResolvedPaths,
    disabled: ReadonlySet<string>,
  ): ReadonlyArray<PiPackageSetting> {
    const off = resolved.extensions
      .filter((entry) => entry.metadata.origin === "package" && entry.metadata.source === source)
      .map((entry) => resolve(entry.path))
      .filter((path) => disabled.has(path));

    if (off.length === 0) return [source];

    if (!remote.test(source) && off.includes(resolve(source))) return [];

    return [{ source, extensions: off.map((path) => `-${posix(path)}`) }];
  }

  private samePackage(
    sdk: typeof PiSdk,
    sources: ReadonlyArray<string>,
    source: string,
  ): ReadonlyArray<string> {
    const { manager, settings } = this.packages(sdk, sources);

    manager.removeSourceFromSettings(source);

    const kept = new Set(settings.getGlobalSettings().packages ?? []);

    return sources.filter((entry) => entry !== source && !kept.has(entry));
  }

  private serial<T>(run: () => Promise<T>): Promise<T> {
    const next = this.queue.then(run, run);

    this.queue = next.catch(() => undefined);

    return next;
  }

  private sdk(): Promise<typeof PiSdk> {
    return loadPiSdk().catch((cause: unknown) => {
      throw new PiExtensionError(
        `Pi couldn't start, so its extensions can't be managed. ${cause instanceof Error ? cause.message : String(cause)}`,
      );
    });
  }

  private packages(
    sdk: typeof PiSdk,
    sources: ReadonlyArray<string>,
  ): { readonly manager: PiSdk.DefaultPackageManager; readonly settings: PiSdk.SettingsManager } {
    const settings = sdk.SettingsManager.inMemory(
      { packages: [...sources] },
      { projectTrusted: false },
    );

    return {
      settings,
      manager: new sdk.DefaultPackageManager({
        cwd: this.agentDir,
        agentDir: this.agentDir,
        settingsManager: settings,
      }),
    };
  }

  private packageRoot(manager: PiSdk.DefaultPackageManager, source: string): string | undefined {
    if (!remote.test(source)) return existsSync(source) ? source : undefined;

    return Option.getOrUndefined(
      Option.liftThrowable(() => manager.getInstalledPath(source, "user"))(),
    );
  }

  private async entries(resolved: PiSdk.ResolvedPaths): Promise<ReadonlyArray<PiExtensionEntry>> {
    const stored = await this.extensionState();

    return resolved.extensions
      .filter((entry) => entry.metadata.scope === "user" && !entry.path.startsWith("builtin:"))
      .map((entry): PiExtensionEntry => {
        const path = resolve(entry.path);
        const fromPackage = entry.metadata.origin === "package";

        return {
          name: fromPackage
            ? (this.pluginEntryName(path, entry.metadata, resolved) ??
              this.packageEntryName(path, entry.metadata))
            : this.folderEntryName(path),
          path,
          enabled: stored.get(path) ?? true,
          source: fromPackage ? entry.metadata.source : null,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  private folderEntryName(path: string): string {
    const [top = path] = relative(this.directory, path).split(sep);

    return top.replace(/\.(ts|js|mjs|cjs)$/i, "");
  }

  private pluginEntryName(
    path: string,
    { source, packageRoot, baseDir }: PiSdk.PathMetadata,
    { extensions }: PiSdk.ResolvedPaths,
  ): string | undefined {
    const root = packageRoot ?? baseDir;

    if (root === undefined) return undefined;

    const plugin = Option.getOrUndefined(decodePlugin(readManifest(root).chef));

    if (plugin === undefined) return undefined;

    const alone = extensions.filter((entry) => entry.metadata.source === source).length === 1;

    return `${plugin.name ?? plugin.id} (${alone ? "Pi extension" : relative(root, path).split(sep).join("/")})`;
  }

  private packageEntryName(path: string, metadata: PiSdk.PathMetadata): string {
    const file = basename(path, extname(path));

    if (file !== "index") return file;

    const root = metadata.packageRoot ?? metadata.baseDir;
    const name = root === undefined ? undefined : readManifest(root).name;
    const folder = basename(dirname(path));

    if (root !== undefined && dirname(path) !== resolve(root) && !["src", "dist"].includes(folder))
      return folder;

    return name === undefined ? folder : (name.split("/").pop() ?? name);
  }
}
