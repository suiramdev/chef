import type { DaemonSafeMode, InstalledPlugin } from "@chef/domain";
import type { ChefDestination } from "@usechef/plugin-sdk/app";
import { toast } from "sonner";
import { create } from "zustand";

import { desktop, isPluginUnavailable, type PluginEvent, type SafeMode } from "../api";
import { actions } from "./actions";
import {
  type Addition,
  type Additions,
  Contributions,
  mergeAdditions,
  noAdditions,
} from "./contributions";
import { liveData } from "./live-data";
import { applyOverrides, type Override, Registrations } from "./overrides";
import { errorMessage } from "./plugin-errors";
import { PluginServers } from "./plugin-servers";
import { PluginAgentAvatar } from "./PluginAgentAvatar";
import { shareModules, unavailableModules } from "./shared-modules";
import { applyStyles, ownStyleSheet, styleSheet } from "./styles";

export type RunningPlugin = {
  readonly id: string;
  readonly name: string;
  readonly overrides: ReadonlyArray<Override>;
  readonly adds: ReadonlyArray<Addition>;
  readonly problem: string | null;
};

type PluginHostState = {
  readonly ready: boolean;
  readonly syncs: number;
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
  readonly version: string | null;
  readonly registrations: Registrations;
  readonly contributions: Contributions;
  readonly styles: ReadonlyArray<CSSStyleSheet>;
  readonly global: boolean;
  readonly servers: PluginServers;
  dispose(): void;
};

export const usePluginHost = create<PluginHostState>()(() => ({
  ready: false,
  syncs: 0,
  drawing: 0,
  safeMode: null,
  daemonSafeMode: null,
  running: [],
  additions: noAdditions,
}));

const startLimit = 3000;

let instances: ReadonlyArray<Instance> = [];

let queue: Promise<void> = Promise.resolve();

let chefPaths: ReadonlySet<string> = new Set();

const overriding = (all: ReadonlyArray<Instance>): ReadonlyArray<Instance> =>
  all.filter(({ registrations }) => registrations.all.length > 0);

const differ = (left: ReadonlyArray<Instance>, right: ReadonlyArray<Instance>): boolean =>
  left.length !== right.length || left.some((instance, index) => instance !== right[index]);

function pagePath(pluginId: string, id: string, path = ""): string {
  const page = usePluginHost
    .getState()
    .additions.pages.find((item) => item.pluginId === pluginId && item.id === id);

  return [
    page?.path ?? `/plugins/${pluginId}/${id}`,
    ...path.split("/").filter(Boolean).map(encodeURIComponent),
  ].join("/");
}

const hrefOf = (pluginId: string, destination: ChefDestination): string =>
  `#${
    destination.type === "mission"
      ? `/missions/${encodeURIComponent(destination.missionId)}`
      : destination.type === "page"
        ? pagePath(pluginId, destination.id, destination.path)
        : destination.type === "plugin-settings"
          ? `/settings/plugins/${pluginId}`
          : "/"
  }`;

function reportFailure(id: string, name: string, address: string, cause: unknown): void {
  const message = errorMessage(cause);

  if (isPluginUnavailable(cause)) {
    toast.warning(`${name} can’t do this`, { id: `plugin:${id}`, description: message });

    return;
  }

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

  const servers = new PluginServers(plugin, fail);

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
      ...liveData,
      ...actions,
      href: (destination) => hrefOf(plugin.id, destination),
      open: (destination) => {
        window.location.hash = hrefOf(plugin.id, destination);
      },
      AgentAvatar: PluginAgentAvatar,
      styles: (css) => void own.push(ownStyleSheet(css, url, plugin.id)),
      globalStyles: (css) => void global.push(styleSheet(css, url)),
      pluginId: plugin.id,
      signal: controller.signal,
      ...servers.api,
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
    version: plugin.version,
    registrations,
    contributions,
    styles: [...global, ...own],
    global: global.length > 0,
    servers,
    dispose,
  };
}

async function load(plugins: ReadonlyArray<InstalledPlugin>, safeMode: SafeMode | null) {
  const problems = new Map<string, string>();
  const next: Instance[] = [];

  for (const plugin of plugins) {
    if (plugin.digest === null) continue;
    const current = instances.find((instance) => instance.id === plugin.id);

    if (current?.digest === plugin.digest && current.version === plugin.version) {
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

  const changed = differ(next, instances);
  const redraws = differ(overriding(next), overriding(instances));

  const held = redraws && !canRedraw();

  if (!held) toast.dismiss("plugins:redraw");

  if (held) {
    for (const instance of next) if (!instances.includes(instance)) instance.dispose();

    toast.warning("Save your open files first", {
      id: "plugins:redraw",
      description: "Chef redraws its interface to apply this plug-in change.",
      duration: Number.POSITIVE_INFINITY,
      action: { label: "Apply", onClick: () => void syncPlugins() },
    });
  } else if (changed) {
    const catalog = overriding(next).length > 0 ? (await import("virtual:chef-seams")).default : {};
    const overrides = applyOverrides(
      next.map((instance) => instance.registrations),
      catalog,
    );

    const previous = instances;

    applyStyles(next.toReversed().flatMap(({ styles }) => styles));

    instances = next;
    usePluginHost.setState(({ drawing }) => ({
      drawing: redraws ? drawing + 1 : drawing,
      additions: mergeAdditions(
        next.map(({ contributions }) => contributions.additions),
        chefPaths,
      ),
      running: next.map(({ id, name, contributions, global }, index) => ({
        id,
        name,
        overrides: overrides[index] ?? [],
        adds: [
          ...contributions.all,
          ...(global ? [{ summary: "Has a stylesheet for the whole interface", area: null }] : []),
        ],
        problem: problems.get(id) ?? null,
      })),
    }));

    for (const instance of previous) if (!next.includes(instance)) instance.dispose();
  }

  usePluginHost.setState(({ running, syncs }) => ({
    ready: true,
    syncs: syncs + 1,
    safeMode,
    running: plugins.flatMap(({ id, name }): RunningPlugin[] => {
      const known = running.find((plugin) => plugin.id === id);
      const problem = problems.get(id);

      if (!known) return problem ? [{ id, name, overrides: [], adds: [], problem }] : [];

      return [problem ? { ...known, problem } : known];
    }),
  }));
}

async function sync(): Promise<void> {
  await desktop
    .interfacePlugins()
    .then(({ plugins, safeMode, daemonSafeMode }) => {
      usePluginHost.setState({ daemonSafeMode });

      return load(plugins, safeMode);
    })
    .catch((cause: unknown) => {
      console.error("Couldn’t load the plug-ins:", cause);
      usePluginHost.setState(({ syncs }) => ({ ready: true, syncs: syncs + 1 }));
    });
}

export function syncPlugins(): Promise<void> {
  queue = queue.then(sync);

  return queue;
}

function receive(event: PluginEvent): void {
  for (const { id, servers } of instances) if (id === event.plugin) servers.receive(event);
}

export function startPlugins(paths: ReadonlySet<string>): () => void {
  chefPaths = paths;
  const late = setTimeout(() => usePluginHost.setState({ ready: true }), startLimit);

  void syncPlugins().finally(() => clearTimeout(late));

  const stop = [desktop.onPluginEvent(receive), desktop.onPluginsChanged(() => void syncPlugins())];

  return () => {
    for (const unsubscribe of stop) unsubscribe();
  };
}

const canRedraw = (): boolean =>
  window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
