import { createHash } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import { dirname, extname, join, resolve, sep } from "node:path";

import type { Database, StoredPlugin } from "@chef/database";
import { type InstalledPlugin, PluginManifest } from "@chef/domain";
import { sdkVersion } from "@chef/plugin-sdk/version";
import { Option, Result, Schema } from "effect";
import { log } from "evlog";
import { satisfies, validRange } from "semver";

export class PluginError extends Error {}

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

const inside = (directory: string, file: string) => file.startsWith(`${directory}${sep}`);

export class Plugins {
  constructor(private readonly database: Pick<Database, "plugins" | "savePlugins">) {}

  async list(): Promise<ReadonlyArray<InstalledPlugin>> {
    return Promise.all((await this.database.plugins()).map((plugin) => this.describe(plugin)));
  }

  async setEnabled(id: string, enabled: boolean): Promise<ReadonlyArray<InstalledPlugin>> {
    const plugins = await this.database.plugins();

    if (!plugins.some((plugin) => plugin.id === id))
      throw new PluginError("This plug-in isn't installed anymore. Refresh the list.");

    await this.database.savePlugins(
      plugins.map((plugin) => (plugin.id === id ? { ...plugin, enabled } : plugin)),
    );

    log.info({ action: "plugin_toggled", id, enabled });

    return this.list();
  }

  async setOrder(ids: ReadonlyArray<string>): Promise<ReadonlyArray<InstalledPlugin>> {
    const plugins = await this.database.plugins();
    const place = (id: string) => (ids.includes(id) ? ids.indexOf(id) : ids.length);

    await this.database.savePlugins(
      plugins.toSorted((left, right) => place(left.id) - place(right.id)),
    );

    log.info({ action: "plugins_reordered", ids });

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
    const taken = (await this.database.plugins()).find(
      (plugin) => plugin.id === id && plugin.source !== source,
    );

    if (taken)
      throw new PluginError(
        `Another plug-in already uses the id "${id}": ${taken.source}. Remove it first.`,
      );
  }

  async sync(
    packages: ReadonlyArray<PluginPackage>,
    installed?: string,
  ): Promise<ReadonlyArray<InstalledPlugin>> {
    const stored = await this.database.plugins();
    const found = new Map<string, StoredPlugin>();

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

    return this.list();
  }

  async withoutPi(sources: ReadonlyArray<string>): Promise<ReadonlySet<string>> {
    const plugins = await this.database.plugins();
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
    const plugin = (await this.database.plugins()).find((item) => item.id === id);
    const manifest = plugin && (await manifestOf(plugin.root));
    const app = manifest && Result.isSuccess(manifest) ? manifest.success.app : undefined;

    if (!plugin?.enabled || app === undefined)
      throw new PluginError(`${id} isn't on, or has no interface part.`);

    const entry = await this.entry(plugin.root, app);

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

  private async entry(root: string, app: string) {
    const directory = await realpath(root);
    const file = await realpath(resolve(directory, app)).catch(() => undefined);

    if (file === undefined) throw new PluginError(`Its interface file, ${app}, doesn't exist.`);

    if (!inside(directory, file))
      throw new PluginError(`Its interface file, ${app}, is outside the package.`);

    return { file, content: await readFile(file) };
  }

  private async describe({ id, source, root, enabled }: StoredPlugin): Promise<InstalledPlugin> {
    const plugin = { id, name: id, source, root, version: null, enabled, digest: null };
    const manifest = await manifestOf(root);

    if (!manifest) return { ...plugin, problem: `Its folder, ${root}, isn't there anymore.` };

    const version = (await readPackage(root))?.version ?? null;

    if (Result.isFailure(manifest))
      return {
        ...plugin,
        version,
        problem: `Chef can't read the "chef" section of its package.json. ${manifest.failure.message}`,
      };

    const { name = id, sdk, app } = manifest.success;
    const described = { ...plugin, name, version };

    if (validRange(sdk) === null)
      return { ...described, problem: `Its SDK version, ${sdk}, isn't a valid range.` };

    if (!satisfies(sdkVersion, sdk))
      return {
        ...described,
        problem: `It needs version ${sdk} of the plug-in SDK, and this Chef has ${sdkVersion}.`,
      };

    if (app === undefined) return { ...described, problem: null };

    return this.entry(root, app).then(
      ({ content }) => ({ ...described, digest: digestOf(content), problem: null }),
      (cause: unknown) => ({
        ...described,
        problem: cause instanceof Error ? cause.message : String(cause),
      }),
    );
  }
}
