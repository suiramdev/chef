import type { DaemonSafeMode, InstalledPlugin } from "@chef/domain";
import type { Json } from "@chef/plugin-sdk/app";
import { toast } from "sonner";
import { create } from "zustand";

import { desktop, type SafeMode } from "../api";
import { type Additions, Contributions, mergeAdditions, noAdditions } from "./contributions";
import { liveData } from "./live-data";
import { applyOverrides, type Override, Registrations } from "./overrides";
import { errorMessage } from "./plugin-errors";
import { PluginAgentAvatar } from "./PluginAgentAvatar";
import { shareModules, unavailableModules } from "./shared-modules";
import { applyStyles, ownStyleSheet, styleSheet } from "./styles";

export type RunningPlugin = {
  readonly id: string;
  readonly name: string;
  readonly overrides: ReadonlyArray<Override>;
  readonly adds: ReadonlyArray<string>;
  readonly problem: string | null;
};

type PluginHostState = {
  readonly ready: boolean;
  readonly drawing: number;
  readonly safeMode: SafeMode | null;
  readonly daemonSafeMode: DaemonSafeMode | null;
  readonly running: ReadonlyArray<RunningPlugin>;
  readonly additions: Additions;
};

type Instance = {
  readonly id: string;
  readonly name: string;
  readonly digest: string;
  readonly registrations: Registrations;
  readonly contributions: Contributions;
  readonly styles: ReadonlyArray<CSSStyleSheet>;
  readonly global: boolean;
  readonly listeners: PluginListeners;
  dispose(): void;
};

export const usePluginHost = create<PluginHostState>()(() => ({
  ready: false,
  drawing: 0,
  safeMode: null,
  daemonSafeMode: null,
  running: [],
  additions: noAdditions,
}));

type PluginListeners = ReadonlyMap<string, ReadonlyArray<(data: Json) => void>>;

const startLimit = 3000;

let instances: ReadonlyArray<Instance> = [];

let queue: Promise<void> = Promise.resolve();

function reportFailure(id: string, name: string, address: string, cause: unknown): void {
  const message = errorMessage(cause);

  console.error(`Plug-in ${id} failed at ${address}:`, cause);
  toast.error(`${name} failed`, { id: `plugin:${id}`, description: message });
  usePluginHost.setState(({ running }) => ({
    running: running.map((plugin) =>
      plugin.id === id ? { ...plugin, problem: `It failed: ${message}` } : plugin,
    ),
  }));
}

async function loadInstance(plugin: InstalledPlugin, digest: string): Promise<Instance> {
  const url = `chef-plugin://${plugin.id}/${digest}/app.js`;
  const response = await fetch(url);
  const code = await response.text();

  if (!response.ok) throw new Error(code);

  await shareModules(code, plugin.id);

  const { run } = await import("virtual:chef-shared-modules");
  const module = await run(url).catch(async (cause: unknown) => {
    const missing = unavailableModules(code);

    throw missing.length > 0
      ? new Error(
          `It imports ${missing.join(", ")}, which Chef doesn’t provide. Bundle it with the plug-in.`,
          { cause },
        )
      : cause;
  });

  if (typeof module.default !== "function")
    throw new Error("Its interface file has no default export. Export definePlugin(…).");

  const controller = new AbortController();
  const disposers: Array<() => void> = [];
  const fail = (part: string, cause: unknown) => reportFailure(plugin.id, plugin.name, part, cause);

  const registrations = new Registrations(fail);
  const contributions = new Contributions(plugin, fail);
  const own: CSSStyleSheet[] = [];
  const global: CSSStyleSheet[] = [];

  const listeners = new Map<string, Array<(data: Json) => void>>();

  const dispose = () => {
    controller.abort();

    for (const disposer of disposers.toReversed())
      try {
        disposer();
      } catch (cause) {
        console.error(`Plug-in ${plugin.id} failed while stopping:`, cause);
      }
  };

  try {
    await module.default({
      ...registrations.api,
      ...contributions.api,
      ...liveData(plugin.id),
      AgentAvatar: PluginAgentAvatar,
      styles: (css) => void own.push(ownStyleSheet(css, url, plugin.id)),
      globalStyles: (css) => void global.push(styleSheet(css, url)),
      pluginId: plugin.id,
      signal: controller.signal,
      call: async (name: string, input?: unknown) =>
        JSON.parse(await desktop.callPlugin(plugin.id, name, JSON.stringify(input ?? null))),
      on: (name: string, listener: (data: Json) => void) =>
        void listeners.set(name, [...(listeners.get(name) ?? []), listener]),
      onDispose: (disposer) => void disposers.push(disposer),
    });
  } catch (cause) {
    dispose();

    throw cause;
  }

  return {
    id: plugin.id,
    name: plugin.name,
    digest,
    registrations,
    contributions,
    styles: [...global, ...own],
    global: global.length > 0,
    listeners,
    dispose,
  };
}

async function load(plugins: ReadonlyArray<InstalledPlugin>, safeMode: SafeMode | null) {
  const problems = new Map<string, string>();
  const next: Instance[] = [];

  for (const plugin of plugins) {
    if (plugin.digest === null) continue;
    const current = instances.find((instance) => instance.id === plugin.id);

    if (current?.digest === plugin.digest) {
      next.push(current);

      continue;
    }

    try {
      next.push(await loadInstance(plugin, plugin.digest));
    } catch (cause) {
      console.error(`Plug-in ${plugin.id} didn’t start:`, cause);
      problems.set(
        plugin.id,
        current
          ? `Its new version didn’t start, so the previous one keeps running. ${errorMessage(cause)}`
          : `It didn’t start. ${errorMessage(cause)}`,
      );

      if (current) {
        next.push(current);
        toast.error(`${plugin.name} didn’t reload`, {
          id: `plugin:${plugin.id}`,
          description: `The previous version keeps running. ${errorMessage(cause)}`,
        });
      }
    }
  }

  const changed =
    next.length !== instances.length ||
    next.some((instance, index) => instance !== instances[index]);

  if (changed && instances.length + next.length > 0 && !canRedraw()) {
    for (const instance of next) if (!instances.includes(instance)) instance.dispose();

    toast.warning("Save your open files first", {
      id: "plugins:redraw",
      description: "Chef redraws its interface to apply this plug-in change.",
      duration: Number.POSITIVE_INFINITY,
      action: { label: "Apply", onClick: () => void syncPlugins() },
    });
  } else if (changed) {
    const catalog = next.length > 0 ? (await import("virtual:chef-seams")).default : {};
    const overrides = applyOverrides(
      next.map((instance) => instance.registrations),
      catalog,
    );

    const previous = instances;

    applyStyles(next.toReversed().flatMap(({ styles }) => styles));

    instances = next;
    usePluginHost.setState(({ drawing }) => ({
      drawing: drawing + 1,
      additions: mergeAdditions(next.map(({ contributions }) => contributions.additions)),
      running: next.map(({ id, name, contributions, global }, index) => ({
        id,
        name,
        overrides: overrides[index] ?? [],
        adds: [
          ...contributions.summaries,
          ...(global ? ["Has a stylesheet for the whole interface"] : []),
        ],
        problem: problems.get(id) ?? null,
      })),
    }));

    for (const instance of previous) if (!next.includes(instance)) instance.dispose();
  }

  usePluginHost.setState(({ running }) => ({
    ready: true,
    safeMode,
    running: plugins.flatMap(({ id, name }): RunningPlugin[] => {
      const known = running.find((plugin) => plugin.id === id);
      const problem = problems.get(id);

      if (!known) return problem ? [{ id, name, overrides: [], adds: [], problem }] : [];

      return [problem ? { ...known, problem } : known];
    }),
  }));
}

function confirmUnchanged(before: PluginHostState): void {
  if (before.ready && before.drawing === usePluginHost.getState().drawing) desktop.pluginsReady();
}

async function sync(): Promise<void> {
  const before = usePluginHost.getState();

  await desktop
    .interfacePlugins()
    .then(({ plugins, safeMode, daemonSafeMode }) => {
      usePluginHost.setState({ daemonSafeMode });

      return load(plugins, safeMode);
    })
    .catch((cause: unknown) => {
      console.error("Couldn’t load the plug-ins:", cause);
      usePluginHost.setState({ ready: true });
    });

  confirmUnchanged(before);
}

export function syncPlugins(): Promise<void> {
  queue = queue.then(sync);

  return queue;
}

function receive({ plugin, event, data }: { plugin: string; event: string; data: string }): void {
  for (const { id, listeners } of instances)
    if (id === plugin)
      for (const listener of listeners.get(event) ?? [])
        try {
          listener(JSON.parse(data));
        } catch (cause) {
          reportFailure(id, id, event, cause);
        }
}

export function startPlugins(): () => void {
  const late = setTimeout(() => usePluginHost.setState({ ready: true }), startLimit);

  void syncPlugins().finally(() => clearTimeout(late));

  const stop = [desktop.onPluginEvent(receive), desktop.onPluginsChanged(() => void syncPlugins())];

  return () => {
    for (const unsubscribe of stop) unsubscribe();
  };
}

const canRedraw = (): boolean =>
  window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
