import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile, realpath } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, resolve, sep } from "node:path";

import type { Database, StoredPlugin } from "@chef/database";
import {
  daemonPartProblem,
  type InstalledPlugin,
  type PackagePart,
  type PluginDaemonPart,
  PluginManifest,
  type PluginPart,
  type PluginUpdate,
  versionProblem,
} from "@chef/domain";
import type { PluginAccess } from "@usechef/plugin-sdk/daemon";
import { scanCode } from "@usechef/plugin-sdk/scan";
import { splitTarget } from "@usechef/plugin-sdk/targets";
import { Option, Result, Schema } from "effect";
import { log } from "evlog";

import type { DaemonPartFile } from "./daemon-part";
import type { DaemonParts } from "./daemon-parts";
import { errorMessage, PluginError } from "./errors";
import type { FolderWatch } from "./folder-watch";
import type { PluginChanges } from "./plugin-changes";
import { sdkProblem } from "./sdk-version";

export interface PluginCall {
  readonly id: string;
  readonly method: string;
  readonly input: string;
  readonly version?: string | undefined;
}

export interface PluginPackage {
  readonly source: string;
  readonly root: string;
}

const Package = Schema.fromJsonString(
  Schema.Struct({
    version: Schema.optional(Schema.String),
    pi: Schema.optional(Schema.Unknown),
    chef: Schema.optional(Schema.Unknown),
  }),
);

const decodePackage = Schema.decodeUnknownOption(Package);

const decodeManifest = Schema.decodeUnknownResult(PluginManifest);

const mediaTypes: Readonly<Record<string, string>> = {
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".json": "application/json",
  ".map": "application/json",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

const maximumFileBytes = 20 * 1024 * 1024;

const digestOf = (content: Uint8Array) =>
  createHash("sha256").update(content).digest("hex").slice(0, 16);

async function readPackage(root: string) {
  const text = await readFile(join(root, "package.json"), "utf8").catch(() => undefined);

  return Option.getOrUndefined(decodePackage(text));
}

async function manifestOf(root: string) {
  const { chef } = (await readPackage(root)) ?? {};

  return chef === undefined ? undefined : decodeManifest(chef);
}

const stopped: PluginDaemonPart = { running: false, problem: null, overrides: [] };

const pluginParts = ["app", "daemon"] as const;

const partsOf = (manifest: PluginManifest): ReadonlyArray<PluginPart> =>
  pluginParts.filter((part) => manifest[part] !== undefined);

const newPartsOf = (manifest: PluginManifest, { enabled, parts }: StoredPlugin) =>
  enabled && parts !== null ? partsOf(manifest).filter((part) => !parts.includes(part)) : [];

function withPartsOf(
  plugin: Omit<StoredPlugin, "parts">,
  manifest: PluginManifest | undefined,
  known: StoredPlugin["parts"],
): StoredPlugin {
  if (manifest === undefined) return { ...plugin, parts: known };
  const current = partsOf(manifest);

  return {
    ...plugin,
    parts: known === null ? current : current.filter((part) => known.includes(part)),
  };
}

const bundledSource = (id: string) => `bundled:${id}`;

const isBundled = ({ id, source }: StoredPlugin) => source === bundledSource(id);

async function readBundled(directory: string): Promise<ReadonlyArray<StoredPlugin>> {
  const roots = (await readdir(directory).catch(() => [])).map((name) => join(directory, name));
  const manifests = await Promise.all(
    roots.map(async (root) => ({ root, manifest: await manifestOf(root) })),
  );

  return manifests.flatMap(({ root, manifest }) =>
    manifest && Result.isSuccess(manifest)
      ? [
          {
            id: manifest.success.id,
            source: bundledSource(manifest.success.id),
            root,
            enabled: true,
            parts: null,
          },
        ]
      : [],
  );
}

const inside = (directory: string, file: string) => file.startsWith(`${directory}${sep}`);

async function readableManifest(root: string): Promise<PluginManifest | undefined> {
  const manifest = await manifestOf(root);

  return manifest && Result.isSuccess(manifest) ? manifest.success : undefined;
}

async function entryOf(root: string, path: string, part: "interface" | "daemon") {
  const directory = await realpath(root);
  const file = await realpath(resolve(directory, path)).catch(() => undefined);

  if (file === undefined) throw new PluginError(`Its ${part} file, ${path}, doesn't exist.`);

  if (!inside(directory, file))
    throw new PluginError(`Its ${part} file, ${path}, is outside the package.`);

  return { file, content: await readFile(file) };
}

export async function assertBuilt(root: string): Promise<void> {
  const manifest = await readableManifest(root);
  const missing = manifest
    ? partsOf(manifest).flatMap((part) => {
        const file = manifest[part];

        return file === undefined || existsSync(join(root, file)) ? [] : [file];
      })
    : [];

  if (missing.length > 0)
    throw new PluginError(
      `Its author published it without its built code: ${missing.join(" and ")} ${missing.length === 1 ? "is" : "are"} missing. Ask them to build the plug-in and include ${missing.length === 1 ? "that file" : "those files"}.`,
    );
}

type PackageContents = {
  readonly name: string;
  readonly version: string | null;
  readonly problem: string | null;
  readonly parts: ReadonlyArray<PackagePart>;
  readonly overrides: ReadonlyArray<string>;
};

async function contentsOf(root: string | undefined): Promise<PackageContents | undefined> {
  const found = root === undefined ? undefined : await readPackage(root);

  if (root === undefined || found?.chef === undefined) return undefined;

  const manifest = decodeManifest(found.chef);
  const pi: ReadonlyArray<PackagePart> = found.pi === undefined ? [] : ["pi"];
  const version = found.version ?? null;

  if (Result.isFailure(manifest))
    return {
      name: basename(root),
      version,
      problem: `Chef can't read the "chef" section of its package.json. ${manifest.failure.message}`,
      parts: pi,
      overrides: [],
    };

  const { id, name = id, sdk, app, daemon } = manifest.success;
  const files = [
    ...(app === undefined ? [] : [entryOf(root, app, "interface")]),
    ...(daemon === undefined ? [] : [entryOf(root, daemon, "daemon")]),
  ];

  const entries = await Promise.allSettled(files);
  const broken = entries.find((entry) => entry.status === "rejected");

  const overrides = entries.flatMap((entry) =>
    entry.status === "fulfilled"
      ? scanCode(entry.value.content.toString("utf8")).targets.map(
          ({ target }) => splitTarget(target).address,
        )
      : [],
  );

  return {
    name,
    version,
    problem: sdkProblem(sdk) ?? (broken ? errorMessage(broken.reason) : null),
    parts: [...partsOf(manifest.success), ...pi],
    overrides: [...new Set(overrides)],
  };
}

export class Plugins {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly database: Pick<
      Database,
      "plugins" | "savePlugins" | "pluginsWithData" | "deletePluginData"
    >,
    private readonly daemonParts?: DaemonParts,
    private readonly folders?: FolderWatch,
    private readonly bundledDirectory?: string,
    private readonly changes?: PluginChanges,
  ) {}

  private bundled: Promise<ReadonlyArray<StoredPlugin>> | undefined;

  private async known(): Promise<ReadonlyArray<StoredPlugin>> {
    this.bundled ??=
      this.bundledDirectory === undefined
        ? Promise.resolve([])
        : readBundled(this.bundledDirectory);

    const bundled = await this.bundled;
    const stored = await this.database.plugins();

    const kept = stored.flatMap((plugin): ReadonlyArray<StoredPlugin> => {
      const shipped = bundled.find(({ id }) => id === plugin.id);

      if (!isBundled(plugin)) return shipped ? [] : [plugin];

      return shipped ? [{ ...shipped, enabled: plugin.enabled }] : [];
    });

    return [...kept, ...bundled.filter(({ id }) => !kept.some((plugin) => plugin.id === id))];
  }

  async list(): Promise<ReadonlyArray<InstalledPlugin>> {
    const withData = await this.database.pluginsWithData();

    return Promise.all(
      (await this.known()).map(async (plugin) => ({
        ...(await this.describe(plugin)),
        hasData: withData.has(plugin.id),
      })),
    );
  }

  async startDaemonParts(): Promise<ReadonlyArray<InstalledPlugin>> {
    await this.syncDaemonParts();

    return this.recorded();
  }

  private async recorded(): Promise<ReadonlyArray<InstalledPlugin>> {
    const plugins = await this.list();

    this.changes?.record(
      "plugins",
      [
        plugins.map(({ hasData: _hasData, daemon, ...plugin }) => ({
          ...plugin,
          daemon: daemon !== undefined,
        })),
        this.daemonParts?.revision,
      ],
      { first: "known" },
    );

    return plugins;
  }

  private async syncDaemonParts(): Promise<void> {
    const plugins = await this.known();

    await this.watchFolders(plugins);

    if (!this.daemonParts) return;

    const wanted = await Promise.all(plugins.map((plugin) => this.daemonPart(plugin)));

    await this.daemonParts.sync(wanted.filter((part) => part !== undefined));
  }

  async call(
    { id, method, input, version }: PluginCall,
    allowed: (access: PluginAccess) => boolean,
  ): Promise<string | undefined> {
    if (!allowed("read")) return undefined;

    const running = this.daemonParts?.running(id);
    const mismatch = running && versionProblem(running.version, version ?? null);

    if (this.daemonParts && running && !mismatch)
      return this.daemonParts.call(id, method, input, allowed);

    const plugin = (await this.list()).find((item) => item.id === id);
    const problem =
      mismatch ||
      daemonPartProblem(plugin, { allOff: this.daemonParts?.safeMode != null, version }) ||
      "It isn’t running.";

    throw new PluginError(
      `${plugin?.name ?? id} isn’t available. ${problem}`,
      undefined,
      "plugin-unavailable",
    );
  }

  async deleteData(source: string): Promise<void> {
    for (const { id } of (await this.known()).filter((item) => item.source === source)) {
      this.daemonParts?.forget(id);
      await this.database.deletePluginData(id);
      log.info({ action: "plugin_data_deleted", id });
    }
  }

  setSafeMode(on: boolean): Promise<ReadonlyArray<InstalledPlugin>> {
    return this.change(async () => {
      await this.daemonParts?.setSafeMode(on);

      return this.recorded();
    });
  }

  setEnabled(id: string, enabled: boolean): Promise<ReadonlyArray<InstalledPlugin>> {
    return this.change(async () => {
      const plugins = await this.known();
      const changed = plugins.find((plugin) => plugin.id === id);

      if (!changed)
        throw new PluginError("This plug-in isn't installed anymore. Refresh the list.");

      const manifest = enabled ? await readableManifest(changed.root) : undefined;
      const next = withPartsOf(
        { ...changed, enabled },
        manifest,
        manifest === undefined ? changed.parts : null,
      );

      await this.database.savePlugins(
        plugins.map((plugin) => (plugin === changed ? next : plugin)),
      );

      log.info({ action: "plugin_toggled", id, enabled, parts: next.parts });

      return this.startDaemonParts();
    });
  }

  setOrder(ids: ReadonlyArray<string>): Promise<ReadonlyArray<InstalledPlugin>> {
    return this.change(async () => {
      const plugins = await this.known();
      const place = (id: string) => (ids.includes(id) ? ids.indexOf(id) : ids.length);

      await this.database.savePlugins(
        plugins.toSorted((left, right) => place(left.id) - place(right.id)),
      );

      log.info({ action: "plugins_reordered", ids });

      return this.startDaemonParts();
    });
  }

  async describeUpdate(
    source: string,
    currentRoot: string | undefined,
    nextRoot: string,
  ): Promise<PluginUpdate | undefined> {
    const current = await contentsOf(currentRoot);
    const next = await contentsOf(nextRoot);
    const name = next?.name ?? current?.name;

    if (name === undefined) return undefined;

    const without = <Item>(items: ReadonlyArray<Item> = [], others: ReadonlyArray<Item> = []) =>
      items.filter((item) => !others.includes(item));

    return {
      source,
      name,
      version: current?.version ?? null,
      nextVersion: next?.version ?? null,
      problem: next?.problem ?? null,
      addedParts: without(next?.parts, current?.parts),
      removedParts: without(current?.parts, next?.parts),
      addedOverrides: without(next?.overrides, current?.overrides),
      removedOverrides: without(current?.overrides, next?.overrides),
    };
  }

  async assertInstallable(
    { source, root }: PluginPackage,
    replaced: ReadonlyArray<string> = [],
  ): Promise<void> {
    const manifest = await manifestOf(root);

    if (!manifest) return;

    if (Result.isFailure(manifest))
      throw new PluginError(
        `Its package.json has a "chef" section Chef can't read. ${manifest.failure.message}`,
      );

    const { id } = manifest.success;
    const taken = (await this.known()).find(
      (plugin) => plugin.id === id && plugin.source !== source && !replaced.includes(plugin.source),
    );

    if (taken && isBundled(taken))
      throw new PluginError(`A plug-in that comes with Chef already uses the id "${id}".`);

    if (taken)
      throw new PluginError(
        `Another plug-in already uses the id "${id}": ${taken.source}. Remove it first.`,
      );
  }

  sync(
    packages: ReadonlyArray<PluginPackage>,
    installed?: string,
  ): Promise<ReadonlyArray<InstalledPlugin>> {
    return this.serial(() => this.syncPackages(packages, installed));
  }

  private async syncPackages(
    packages: ReadonlyArray<PluginPackage>,
    installed: string | undefined,
  ): Promise<ReadonlyArray<InstalledPlugin>> {
    const stored = await this.known();
    const found = new Map(stored.filter(isBundled).map((plugin) => [plugin.id, plugin]));

    for (const { source, root } of packages) {
      const known = stored.find((plugin) => plugin.source === source);
      const manifest = await manifestOf(root);

      const id =
        manifest && Result.isSuccess(manifest)
          ? manifest.success.id
          : manifest && known
            ? known.id
            : undefined;

      if (id === undefined) continue;

      if (found.has(id)) {
        log.warn({ action: "plugin_id_taken", id, source });

        continue;
      }

      const same = source !== installed && known?.id === id ? known : undefined;

      found.set(
        id,
        withPartsOf(
          { id, source, root, enabled: source === installed || same?.enabled === true },
          manifest && Result.isSuccess(manifest) ? manifest.success : undefined,
          same?.parts ?? null,
        ),
      );
    }

    const kept = stored.flatMap(({ id }) => found.get(id) ?? []);
    const plugins = [...kept, ...[...found.values()].filter((plugin) => !kept.includes(plugin))];

    if (JSON.stringify(plugins) !== JSON.stringify(stored))
      await this.database.savePlugins(plugins);

    return this.startDaemonParts();
  }

  async withoutPi(sources: ReadonlyArray<string>): Promise<ReadonlySet<string>> {
    const plugins = await this.known();
    const chefOnly = await Promise.all(
      sources.map(async (source) => {
        const root = plugins.find((plugin) => plugin.source === source)?.root ?? source;
        const found = await readPackage(root);

        return found?.chef !== undefined && found.pi === undefined ? [source] : [];
      }),
    );

    return new Set(chefOnly.flat());
  }

  async file(
    id: string,
    digest: string,
    path: string,
  ): Promise<{ readonly mediaType: string; readonly content: string }> {
    const plugin = (await this.known()).find((item) => item.id === id);
    const manifest = plugin && (await manifestOf(plugin.root));
    const app = manifest && Result.isSuccess(manifest) ? manifest.success.app : undefined;

    if (
      !plugin?.enabled ||
      app === undefined ||
      (plugin.parts !== null && !plugin.parts.includes("app"))
    )
      throw new PluginError(`${id} isn't on, or has no interface part.`);

    const entry = await entryOf(plugin.root, app, "interface");

    if (digestOf(entry.content) !== digest)
      throw new PluginError(`${id} changed on disk. Refresh the list of plug-ins.`);

    const directory = dirname(entry.file);
    const file =
      path === "app.js"
        ? entry.file
        : await realpath(resolve(directory, path)).catch(() => undefined);

    if (file === undefined || !(file === entry.file || inside(directory, file)))
      throw new PluginError(`${id} has no file at ${path}.`);

    const content = file === entry.file ? entry.content : await readFile(file);

    if (content.length > maximumFileBytes) throw new PluginError(`${path} is larger than 20 MB.`);

    return {
      mediaType: mediaTypes[extname(file)] ?? "application/octet-stream",
      content: content.toString("base64"),
    };
  }

  private change<T>(run: () => Promise<T>): Promise<T> {
    return this.serial(run).finally(() => this.changes?.publish());
  }

  private serial<T>(run: () => Promise<T>): Promise<T> {
    const next = this.queue.then(run, run);

    this.queue = next.catch(() => undefined);

    return next;
  }

  private async watchFolders(plugins: ReadonlyArray<StoredPlugin>): Promise<void> {
    if (!this.folders) return;

    const files = await Promise.all(
      plugins
        .filter(({ source, enabled }) => enabled && isAbsolute(source))
        .map(async ({ root }) => {
          const manifest = await readableManifest(root);

          return ["package.json", ...pluginParts.flatMap((part) => manifest?.[part] ?? [])].map(
            (file) => resolve(root, file),
          );
        }),
    );

    this.folders.watch(new Set(files.flat()));
  }

  private async daemonPart(plugin: StoredPlugin): Promise<DaemonPartFile | undefined> {
    const { id, root, enabled } = plugin;
    const manifest = enabled ? await readableManifest(root) : undefined;

    if (!manifest) return undefined;

    const { name = id, sdk, daemon } = manifest;

    if (
      daemon === undefined ||
      sdkProblem(sdk) !== null ||
      newPartsOf(manifest, plugin).includes("daemon")
    )
      return undefined;

    return entryOf(root, daemon, "daemon").then(
      async ({ file, content }) => ({
        id,
        name,
        version: (await readPackage(root))?.version ?? null,
        file,
        digest: digestOf(content),
      }),
      () => undefined,
    );
  }

  private async describe(stored: StoredPlugin): Promise<InstalledPlugin> {
    const { id, source, root, enabled } = stored;
    const plugin = {
      id,
      name: id,
      source,
      root,
      version: null,
      enabled,
      digest: null,
      bundled: isBundled(stored),
    };

    const manifest = await manifestOf(root);

    if (!manifest) return { ...plugin, problem: `Its folder, ${root}, isn't there anymore.` };

    const version = (await readPackage(root))?.version ?? null;

    if (Result.isFailure(manifest))
      return {
        ...plugin,
        version,
        problem: `Chef can't read the "chef" section of its package.json. ${manifest.failure.message}`,
      };

    const { name = id, sdk, app, daemon } = manifest.success;
    const problem = sdkProblem(sdk);
    const newParts = newPartsOf(manifest.success, stored);
    const described = {
      ...plugin,
      name,
      version,
      newParts: newParts.length > 0 ? newParts : undefined,
      daemon: daemon === undefined ? undefined : (this.daemonParts?.state(id) ?? stopped),
    };

    if (problem !== null) return { ...described, problem };

    const [interfacePart, daemonPart] = await Promise.allSettled([
      app === undefined ? undefined : entryOf(root, app, "interface"),
      daemon === undefined ? undefined : entryOf(root, daemon, "daemon"),
    ]);

    const broken = [interfacePart, daemonPart].find((part) => part.status === "rejected");

    return {
      ...described,
      digest:
        interfacePart.status === "fulfilled" && interfacePart.value && !newParts.includes("app")
          ? digestOf(interfacePart.value.content)
          : null,
      problem: broken ? errorMessage(broken.reason) : null,
    };
  }
}
