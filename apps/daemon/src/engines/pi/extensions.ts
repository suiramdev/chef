import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";

import type { Database } from "@chef/database";
import type { PiExtensionCatalog, PiExtensionEntry, PiPackage } from "@chef/domain";
import type * as PiSdk from "@earendil-works/pi-coding-agent";
import { Option, Schema } from "effect";
import { log } from "evlog";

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
  readonly builtinDirectory?: string;
  readonly database: Pick<
    Database,
    "piExtensions" | "setPiExtensionEnabled" | "piPackages" | "addPiPackage" | "removePiPackage"
  >;
}

export type PiPackageSetting = string | { readonly source: string; readonly extensions: string[] };

export interface PiExtensionSettings {
  readonly extensions: ReadonlyArray<string>;
  readonly packages: ReadonlyArray<PiPackageSetting>;
}

const posix = (path: string) => (sep === "/" ? path : path.replaceAll(sep, "/"));

const remote = /^(npm:|git:|https?:\/\/|ssh:\/\/|git@)/;

export const normalizePiSource = (input: string): string => {
  const source = input.trim();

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
  }),
);

const decodeManifest = Schema.decodeUnknownOption(PackageManifest);

const readManifest = (root: string): { name?: string; version?: string; pi?: unknown } => {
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

const builtinKey = "chef-builtin:";

const builtinRoots = (directory: string): ReadonlyArray<string> =>
  existsSync(directory)
    ? readdirSync(directory, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => resolve(directory, entry.name))
        .filter((root) => readManifest(root).pi !== undefined)
        .sort()
    : [];

export function builtinExtensionsDirectory(from: string): string | undefined {
  for (let directory = from; ; directory = dirname(directory)) {
    const candidate = join(directory, "extensions");

    if (builtinRoots(candidate).length > 0) return candidate;

    if (dirname(directory) === directory) return undefined;
  }
}

export class PiExtensions {
  readonly directory: string;

  private readonly agentDir: string;
  private queue: Promise<unknown> = Promise.resolve();
  private updates = new Set<string>();
  private checkedAt: string | null = null;
  private changes = 0;

  constructor(private readonly options: PiExtensionsOptions) {
    const { agentDir } = openPiDirectory(options.dataDirectory);

    this.agentDir = agentDir;
    this.directory = join(agentDir, "extensions");
  }

  get revision(): number {
    return this.changes;
  }

  async catalog(): Promise<PiExtensionCatalog> {
    const sdk = await this.sdk();
    const sources = await this.options.database.piPackages();
    const { manager } = this.packages(sdk, [...this.builtins(), ...sources]);
    const resolved = await manager.resolve(async () => "skip");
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

    return {
      directory: this.directory,
      agentDirectory: this.agentDir,
      extensions,
      packages,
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

    await this.options.database.setPiExtensionEnabled(this.stateKey(target), enabled);
    this.changes += 1;

    log.info({ action: "pi_extension_toggled", name: found.name, enabled });

    return this.catalog();
  }

  install(input: string): Promise<PiExtensionCatalog> {
    return this.serial(async () => {
      const source = normalizePiSource(input);

      if (!remote.test(source) && !existsSync(source))
        throw new PiExtensionError(`Nothing exists at ${source}.`, "source");

      if (this.builtins().includes(source))
        throw new PiExtensionError("This extension already ships with Chef.", "source");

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

      await this.options.database.addPiPackage(source, replaced);
      this.changes += 1;

      for (const entry of [source, ...replaced]) this.updates.delete(entry);

      log.info({ action: "pi_package_installed", source, replaced });

      return this.catalog();
    });
  }

  remove(source: string): Promise<PiExtensionCatalog> {
    return this.serial(async () => {
      const sources = await this.options.database.piPackages();

      if (this.builtins().includes(source))
        throw new PiExtensionError(
          "Built-in extensions ship with Chef and can't be removed. Turn it off instead.",
          "source",
        );

      if (!sources.includes(source))
        throw new PiExtensionError("This package isn't installed anymore.", "source");

      const { manager } = this.packages(await this.sdk(), sources);

      await manager.remove(source).catch((cause: unknown) => {
        throw new PiExtensionError(`Couldn't remove ${source}. ${explain(cause)}`, "source");
      });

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

      if (failures.length > 0)
        throw new PiExtensionError(`Some packages didn't update. ${failures.join(" ")}`, "source");

      return this.catalog();
    });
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
    const state = await this.extensionState();
    const disabled = new Set([...state].flatMap(([path, enabled]) => (enabled ? [] : [path])));
    const builtins = this.builtins();
    const sources = [...builtins, ...(await this.options.database.piPackages())];
    const extensions = [...disabled].map((path) => `-${posix(relative(this.agentDir, path))}`);

    if ((disabled.size === 0 && builtins.length === 0) || sources.length === 0)
      return { extensions, packages: sources };

    const { manager } = this.packages(await this.sdk(), sources);
    const resolved = await manager.resolve(async () => "skip");

    for (const entry of resolved.extensions) {
      const path = resolve(entry.path);

      if (this.isBuiltin(entry.metadata, builtins) && !state.has(path)) disabled.add(path);
    }

    return {
      extensions,
      packages: sources.flatMap((source) => this.packageSetting(source, resolved, disabled)),
    };
  }

  private isBuiltin(metadata: PiSdk.PathMetadata, builtins: ReadonlyArray<string>): boolean {
    return metadata.origin === "package" && builtins.includes(metadata.source);
  }

  private async extensionState(): Promise<ReadonlyMap<string, boolean>> {
    return new Map(
      (await this.options.database.piExtensions()).map((entry) => [
        this.statePath(entry.path),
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

  private builtins(): ReadonlyArray<string> {
    const directory = this.options.builtinDirectory;

    return directory === undefined ? [] : builtinRoots(directory);
  }

  private stateKey(path: string): string {
    const directory = this.options.builtinDirectory;
    const inside = directory === undefined ? ".." : relative(resolve(directory), path);

    return inside.startsWith("..") || isAbsolute(inside) ? path : `${builtinKey}${posix(inside)}`;
  }

  private statePath(key: string): string {
    const directory = this.options.builtinDirectory;

    return key.startsWith(builtinKey) && directory !== undefined
      ? resolve(directory, key.slice(builtinKey.length))
      : resolve(key);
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
        cwd: this.directory,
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
    const builtins = this.builtins();

    return resolved.extensions
      .filter((entry) => entry.metadata.scope === "user" && !entry.path.startsWith("builtin:"))
      .map((entry): PiExtensionEntry => {
        const path = resolve(entry.path);
        const fromPackage = entry.metadata.origin === "package";
        const builtin = this.isBuiltin(entry.metadata, builtins);

        return {
          name: fromPackage
            ? this.packageEntryName(path, entry.metadata)
            : this.folderEntryName(path),
          path,
          enabled: stored.get(path) ?? !builtin,
          source: fromPackage ? entry.metadata.source : null,
          builtin,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  private folderEntryName(path: string): string {
    const [top = path] = relative(this.directory, path).split(sep);

    return top.replace(/\.(ts|js|mjs|cjs)$/i, "");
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
