import { dirname, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import type { Database } from "@chef/database";
import type { AgentTool, ChefDaemon, PluginAccess } from "@usechef/plugin-sdk/daemon";
import { type PluginData, pluginData } from "@usechef/plugin-sdk/stable";
import { log } from "evlog";

import type { SecretStore } from "../shared/secrets";
import { errorMessage, PluginError } from "./errors";
import { loadModule } from "./load-module";
import { type CheckArguments, DaemonRegistrations } from "./overrides";
import { RunningWork } from "./work";

export interface DaemonPartFile {
  readonly id: string;
  readonly name: string;
  readonly version: string | null;
  readonly file: string;
  readonly digest: string;
}

export interface DaemonPartServices {
  readonly database: Pick<
    Database,
    "pluginData" | "pluginDataKeys" | "savePluginData" | "deletePluginData"
  >;
  readonly secrets: Pick<SecretStore, "seal" | "open">;
  readonly snapshot: () => Promise<Parameters<typeof pluginData>[1]>;
  readonly emit: (plugin: string, event: string, data: string) => void;
  readonly checkArguments: CheckArguments;
}

type Method = {
  readonly access: PluginAccess;
  readonly run: (input: unknown) => unknown;
};

const setupLimit = 5_000;
const stopLimit = 10_000;

const isSetup = (value: unknown): value is (chef: ChefDaemon) => unknown =>
  typeof value === "function";

function toJson(value: unknown, what: string): string {
  const text: string | undefined = JSON.stringify(value === undefined ? null : value);

  if (text === undefined) throw new TypeError(`${what} can't be saved as JSON.`);

  return text;
}

async function within<Value>(work: Promise<Value>, limit: number, late: string): Promise<Value> {
  const timer = Promise.withResolvers<never>();
  const timeout = setTimeout(() => timer.reject(new Error(late)), limit);

  try {
    return await Promise.race([work, timer.promise]);
  } finally {
    clearTimeout(timeout);
  }
}

export class DaemonPart {
  readonly registrations: DaemonRegistrations;
  readonly backgroundProblems = new Map<object, string>();

  private readonly running = new RunningWork();
  private readonly methods = new Map<string, Method>();
  readonly tools = new Map<string, AgentTool>();
  readonly skillFolders: string[] = [];
  private readonly backgrounds: Array<() => Promise<void>> = [];
  private readonly disposers: Array<() => unknown> = [];
  private readonly controller = new AbortController();
  private working: ReadonlyArray<Promise<void>> = [];
  private settingUp = true;
  private forgotten = false;

  private constructor(
    readonly part: DaemonPartFile,
    private readonly services: DaemonPartServices,
  ) {
    this.registrations = new DaemonRegistrations(part.name, this.running, services.checkArguments);
  }

  static async load(part: DaemonPartFile, services: DaemonPartServices): Promise<DaemonPart> {
    const loaded = new DaemonPart(part, services);
    const setUp = async () => {
      const { default: setup } = await loadModule(part.file);

      if (!isSetup(setup))
        throw new Error("Its daemon file has no default export. Export definePlugin(…).");

      await setup(loaded.api());
    };

    try {
      await within(
        setUp(),
        setupLimit,
        `It didn't finish setting up within ${setupLimit / 1000} seconds. Move slow work to chef.background.`,
      );
    } catch (cause) {
      await loaded.dispose();

      throw cause;
    }

    loaded.settingUp = false;

    return loaded;
  }

  startBackground(): void {
    if (this.controller.signal.aborted) return;
    this.working = this.backgrounds.map((run) => run());
  }

  async call(name: string, input: string, allowed: (access: PluginAccess) => boolean) {
    const method = this.methods.get(name);

    if (!method) throw new PluginError(`${this.part.name} has no method named ${name}.`);
    if (!allowed(method.access)) return undefined;

    const { until } = this.running.begin();

    try {
      return toJson(
        await until((async () => method.run(JSON.parse(input)))()),
        `What ${name} returned`,
      );
    } catch (cause) {
      if (cause instanceof PluginError) throw cause;

      log.warn({
        action: "plugin_method_failed",
        plugin: this.part.id,
        method: name,
        error: errorMessage(cause),
      });

      throw new PluginError(`${this.part.name} failed: ${errorMessage(cause)}`, { cause });
    }
  }

  async runTool(name: string, input: unknown, signal: AbortSignal): Promise<string> {
    const tool = this.tools.get(name);

    if (!tool) throw new PluginError(`${this.part.name} has no tool named ${name}.`);

    const { until } = this.running.begin();
    const output = await until((async () => tool.run(input, { signal }))());

    return typeof output === "string" ? output : toJson(output, `What ${name} returned`);
  }

  forget(): void {
    this.forgotten = true;
  }

  stopWork(): void {
    this.running.close();
  }

  async retire(): Promise<void> {
    await this.running.finished();
    await this.dispose();
  }

  private async dispose(): Promise<void> {
    this.controller.abort();

    const failed = (cause: unknown) =>
      log.warn({
        action: "plugin_stop_failed",
        plugin: this.part.id,
        error: errorMessage(cause),
      });

    const stop = async () => {
      await Promise.all(this.working);

      for (const disposer of this.disposers.toReversed())
        await (async () => disposer())().catch(failed);
    };

    await within(stop(), stopLimit, "It didn't stop in time.").catch(failed);
  }

  private registering(call: string): void {
    if (!this.settingUp)
      throw new Error(`chef.${call} only works while the plug-in is being set up.`);
  }

  private api(): ChefDaemon {
    const { id } = this.part;
    const { database, secrets, emit, snapshot } = this.services;
    const context = (name: string) => `plugin:${id}:${name}`;

    const read = async <Part extends keyof PluginData>(part: Part): Promise<PluginData[Part]> =>
      pluginData("local", await snapshot())[part];

    const saving = () => {
      if (this.forgotten) throw new Error("This plug-in's data was deleted.");
    };

    return {
      pluginId: id,
      signal: this.controller.signal,
      storage: {
        get: async (key) => {
          const value = await database.pluginData(id, "value", key);

          return value === undefined ? undefined : JSON.parse(value);
        },
        set: async (key, value) => {
          const text = toJson(value, key);

          saving();
          await database.savePluginData(id, "value", key, text);
        },
        delete: (key) => database.deletePluginData(id, { kind: "value", key }),
        keys: () => database.pluginDataKeys(id, "value"),
      },
      secrets: {
        get: async (name) => {
          const sealed = await database.pluginData(id, "secret", name);

          return sealed === undefined ? undefined : secrets.open(sealed, context(name));
        },
        set: async (name, value) => {
          const sealed = await secrets.seal(value, context(name));

          saving();
          await database.savePluginData(id, "secret", name, sealed);
        },
        delete: (name) => database.deletePluginData(id, { kind: "secret", key: name }),
      },
      missions: () => read("missions"),
      projects: () => read("projects"),
      agents: () => read("agents"),
      operation: (name, override) => {
        this.registering("operation");
        this.registrations.api.operation(name, override);
      },
      function: (address, override) => {
        this.registering("function");
        this.registrations.api.function(address, override);
      },
      method: (name, run, { access = "admin" } = {}) => {
        this.registering("method");

        if (this.methods.has(name)) throw new Error(`It has two methods named ${name}.`);
        this.methods.set(name, { access, run });
      },
      tool: (tool) => {
        this.registering("tool");

        if (!/^[a-z][a-z0-9_]{0,63}$/.test(tool.name))
          throw new Error(
            `${tool.name} can't name a tool. Use lowercase letters, digits and _, starting with a letter.`,
          );

        if (this.tools.has(tool.name)) throw new Error(`It has two tools named ${tool.name}.`);
        this.tools.set(tool.name, tool);
      },
      skills: (folder) => {
        this.registering("skills");
        this.skillFolders.push(
          folder instanceof URL || folder.startsWith("file:")
            ? fileURLToPath(folder)
            : resolve(dirname(this.part.file), folder),
        );
      },
      emit: (event, data) => emit(id, event, toJson(data, `The data of ${event}`)),
      background: (run, { everyMs } = {}) => {
        this.registering("background");
        this.backgrounds.push(() => this.work(run, everyMs));
      },
      onDispose: (disposer) => void this.disposers.push(disposer),
    };
  }

  private async work(run: (signal: AbortSignal) => unknown, everyMs?: number): Promise<void> {
    const { signal } = this.controller;

    do {
      try {
        await run(signal);
        this.backgroundProblems.delete(run);
      } catch (cause) {
        if (signal.aborted) return;
        this.backgroundProblems.set(run, `Its background work failed: ${errorMessage(cause)}`);
        log.warn({
          action: "plugin_background_failed",
          plugin: this.part.id,
          error: errorMessage(cause),
        });
      }

      if (everyMs !== undefined && !signal.aborted)
        await delay(everyMs, undefined, { signal, ref: false }).catch(() => undefined);
    } while (everyMs !== undefined && !signal.aborted);
  }
}
