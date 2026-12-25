import { createHash } from "node:crypto";
import { readdir, readFile, realpath } from "node:fs/promises";
import { dirname, extname, join, resolve, sep } from "node:path";

import type { Database, StoredPlugin } from "@chef/database";
import { type InstalledPlugin, type PluginDaemonPart, PluginManifest } from "@chef/domain";
import { sdkVersion } from "@chef/plugin-sdk/version";
import { Option, Result, Schema } from "effect";
import { log } from "evlog";
import { satisfies, validRange } from "semver";

import type { DaemonPartFile } from "./daemon-part";
import type { DaemonParts } from "./daemon-parts";
import { errorMessage, PluginError } from "./errors";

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

function sdkProblem(sdk: string): string | null {
  if (validRange(sdk) === null) return `Its SDK version, ${sdk}, isn't a valid range.`;

  return satisfies(sdkVersion, sdk)
    ? null
    : `It needs version ${sdk} of the plug-in SDK, and this Chef has ${sdkVersion}.`;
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
          },
        ]
      : [],
  );
}

const inside = (directory: string, file: string) => file.startsWith(`${directory}${sep}`);

export class Plugins {
  constructor(
    private readonly database: Pick<
      Database,
      "plugins" | "savePlugins" | "pluginsWithData" | "deletePluginData"
    >,
    private readonly daemonParts?: DaemonParts,
    private readonly bundledDirectory?: string,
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

  async startDaemonParts(): Promise<void> {
    if (!this.daemonParts) return;

    const wanted = await Promise.all((await this.known()).map((plugin) => this.daemonPart(plugin)));

    await this.daemonParts.sync(wanted.filter((part) => part !== undefined));
  }

  async deleteData(source: string): Promise<void> {
    for (const { id } of (await this.known()).filter((item) => item.source === source)) {
      this.daemonParts?.forget(id);
      await this.database.deletePluginData(id);
      log.info({ action: "plugin_data_deleted", id });
    }
  }

  async setEnabled(id: string, enabled: boolean): Promise<ReadonlyArray<InstalledPlugin>> {
    const plugins = await this.known();

    if (!plugins.some((plugin) => plugin.id === id))
      throw new PluginError("This plug-in isn't installed anymore. Refresh the list.");

    await this.database.savePlugins(
      plugins.map((plugin) => (plugin.id === id ? { ...plugin, enabled } : plugin)),
    );

    log.info({ action: "plugin_toggled", id, enabled });
    await this.startDaemonParts();

    return this.list();
  }

  async setOrder(ids: ReadonlyArray<string>): Promise<ReadonlyArray<InstalledPlugin>> {
    const plugins = await this.known();
    const place = (id: string) => (ids.includes(id) ? ids.indexOf(id) : ids.length);

    await this.database.savePlugins(
      plugins.toSorted((left, right) => place(left.id) - place(right.id)),
    );

    log.info({ action: "plugins_reordered", ids });
    await this.startDaemonParts();

    return this.list();
  }

  async assertInstallable({ source, root }: PluginPackage): Promise<void> {
    const manifest = await manifestOf(root);

    if (!manifest) return;

    if (Result.isFailure(manifest))
      throw new PluginError(
        `Its package.json has a "chef" section Chef can't read. ${manifest.failure.message}`,
      );

    const { id } = manifest.success;
    const taken = (await this.known()).find(
      (plugin) => plugin.id === id && plugin.source !== source,
    );

    if (taken && isBundled(taken))
      throw new PluginError(`A plug-in that comes with Chef already uses the id "${id}".`);

    if (taken)
      throw new PluginError(
        `Another plug-in already uses the id "${id}": ${taken.source}. Remove it first.`,
      );
  }

  async sync(
    packages: ReadonlyArray<PluginPackage>,
    installed?: string,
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

      const enabled = source === installed || (known?.id === id && known.enabled);

      found.set(id, { id, source, root, enabled });
    }

    const kept = stored.flatMap(({ id }) => found.get(id) ?? []);
    const plugins = [...kept, ...[...found.values()].filter((plugin) => !kept.includes(plugin))];

    if (JSON.stringify(plugins) !== JSON.stringify(stored))
      await this.database.savePlugins(plugins);

    await this.startDaemonParts();

    return this.list();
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

    if (!plugin?.enabled || app === undefined)
      throw new PluginError(`${id} isn't on, or has no interface part.`);

    const entry = await this.entry(plugin.root, app, "interface");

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

  private async entry(root: string, path: string, part: "interface" | "daemon") {
    const directory = await realpath(root);
    const file = await realpath(resolve(directory, path)).catch(() => undefined);

    if (file === undefined) throw new PluginError(`Its ${part} file, ${path}, doesn't exist.`);

    if (!inside(directory, file))
      throw new PluginError(`Its ${part} file, ${path}, is outside the package.`);

    return { file, content: await readFile(file) };
  }

  private async daemonPart({
    id,
    root,
    enabled,
  }: StoredPlugin): Promise<DaemonPartFile | undefined> {
    const manifest = enabled ? await manifestOf(root) : undefined;

    if (!manifest || Result.isFailure(manifest)) return undefined;

    const { name = id, sdk, daemon } = manifest.success;

    if (daemon === undefined || sdkProblem(sdk) !== null) return undefined;

    return this.entry(root, daemon, "daemon").then(
      ({ file, content }) => ({ id, name, file, digest: digestOf(content) }),
      () => undefined,
    );
  }

  private async describe(stored: StoredPlugin): Promise<InstalledPlugin> {
    const { id, root } = stored;
    const plugin = {
      ...stored,
      name: id,
      version: null,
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
    const described = {
      ...plugin,
      name,
      version,
      daemon: daemon === undefined ? undefined : (this.daemonParts?.state(id) ?? stopped),
    };

    if (problem !== null) return { ...described, problem };

    const [interfacePart, daemonPart] = await Promise.allSettled([
      app === undefined ? undefined : this.entry(root, app, "interface"),
      daemon === undefined ? undefined : this.entry(root, daemon, "daemon"),
    ]);

    const broken = [interfacePart, daemonPart].find((part) => part.status === "rejected");

    return {
      ...described,
      digest:
        interfacePart.status === "fulfilled" && interfacePart.value
          ? digestOf(interfacePart.value.content)
          : null,
      problem: broken ? errorMessage(broken.reason) : null,
    };
  }
}
