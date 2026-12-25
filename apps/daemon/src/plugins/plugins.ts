import { createHash } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import { dirname, extname, join, resolve, sep } from "node:path";

import type { Database, StoredPlugin } from "@chef/database";
import {
  daemonPartProblem,
  type InstalledPlugin,
  type PluginDaemonPart,
  PluginManifest,
  versionProblem,
} from "@chef/domain";
import type { PluginAccess } from "@chef/plugin-sdk/daemon";
import { sdkVersion } from "@chef/plugin-sdk/version";
import { Option, Result, Schema } from "effect";
import { log } from "evlog";
import { satisfies, validRange } from "semver";

import type { DaemonPartFile } from "./daemon-part";
import type { DaemonParts } from "./daemon-parts";
import { errorMessage, PluginError } from "./errors";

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

function sdkProblem(sdk: string): string | null {
  if (validRange(sdk) === null) return `Its SDK version, ${sdk}, isn't a valid range.`;

  return satisfies(sdkVersion, sdk)
    ? null
    : `It needs version ${sdk} of the plug-in SDK, and this Chef has ${sdkVersion}.`;
}

const inside = (directory: string, file: string) => file.startsWith(`${directory}${sep}`);

export class Plugins {
  constructor(
    private readonly database: Pick<
      Database,
      "plugins" | "savePlugins" | "pluginsWithData" | "deletePluginData"
    >,
    private readonly daemonParts?: DaemonParts,
  ) {}

  async list(): Promise<ReadonlyArray<InstalledPlugin>> {
    const withData = await this.database.pluginsWithData();

    return Promise.all(
      (await this.database.plugins()).map(async (plugin) => ({
        ...(await this.describe(plugin)),
        hasData: withData.has(plugin.id),
      })),
    );
  }

  async startDaemonParts(): Promise<void> {
    if (!this.daemonParts) return;

    const wanted = await Promise.all(
      (await this.database.plugins()).map((plugin) => this.daemonPart(plugin)),
    );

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
    for (const { id } of (await this.database.plugins()).filter((item) => item.source === source)) {
      this.daemonParts?.forget(id);
      await this.database.deletePluginData(id);
      log.info({ action: "plugin_data_deleted", id });
    }
  }

  async setEnabled(id: string, enabled: boolean): Promise<ReadonlyArray<InstalledPlugin>> {
    const plugins = await this.database.plugins();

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
    const plugins = await this.database.plugins();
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

    await this.startDaemonParts();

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
