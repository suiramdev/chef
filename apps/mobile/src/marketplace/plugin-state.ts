import { pluginState } from "@chef/client-runtime/marketplace-entries";
import {
  daemonPartProblem,
  type DaemonSafeMode,
  type InstalledPlugin,
  type MarketplacePlugin,
  type PluginCatalog,
  type PluginPackage,
  type PluginPart,
} from "@chef/domain";

type Pill = { readonly label: string; readonly tone: "neutral" | "warn" | "bad" };

export type PluginRow = {
  readonly id: string;
  readonly plugin: InstalledPlugin | null;
  readonly pkg: PluginPackage | null;
};

export const pluginOf = (
  catalog: PluginCatalog | undefined,
  pkg: PluginPackage | null,
): InstalledPlugin | null =>
  (pkg && catalog?.plugins?.find((plugin) => plugin.source === pkg.source)) ?? null;

export function unlistedPlugins(
  catalog: PluginCatalog | undefined,
  listed: ReadonlyArray<MarketplacePlugin>,
): ReadonlyArray<PluginRow> {
  const shown = new Set(listed.map((entry) => pluginState(entry, catalog).pkg));
  const packages = catalog?.packages ?? [];

  return [
    ...packages
      .filter((pkg) => !shown.has(pkg))
      .map((pkg) => ({ id: `package:${pkg.source}`, plugin: pluginOf(catalog, pkg), pkg })),
    ...(catalog?.plugins ?? [])
      .filter((plugin) => !packages.some((pkg) => pkg.source === plugin.source))
      .map((plugin) => ({ id: `plugin:${plugin.id}`, plugin, pkg: null })),
  ];
}

export function pluginProblem(plugin: InstalledPlugin, allOff: boolean): string | null {
  if (plugin.problem !== null || !plugin.enabled) return plugin.problem;

  if (!plugin.daemon || allOff || plugin.newParts?.includes("daemon")) return null;

  return plugin.daemon.problem ?? daemonPartProblem(plugin, { allOff });
}

export const examplePill: Pill = { label: "Example", tone: "neutral" };

export function pluginPill(
  plugin: InstalledPlugin | null,
  {
    allOff,
    updateAvailable,
  }: { readonly allOff: boolean; readonly updateAvailable: boolean | undefined },
): Pill {
  if (plugin && pluginProblem(plugin, allOff) !== null) return { label: "Problem", tone: "bad" };

  if (updateAvailable) return { label: "Update", tone: "warn" };

  if (plugin?.newParts?.length) return { label: "New part", tone: "warn" };

  if (plugin && (!plugin.enabled || (allOff && plugin.daemon)))
    return { label: "Off", tone: "neutral" };

  return { label: plugin?.bundled ? "Built-in" : "Added", tone: "neutral" };
}

export const partNames: Record<PluginPart, string> = {
  daemon: "Local service",
  app: "Interface",
};

export function partsOf(
  plugin: InstalledPlugin | null,
  listed: ReadonlyArray<PluginPart> = [],
): ReadonlyArray<PluginPart> {
  const unread = plugin !== null && plugin.problem !== null;
  const has: Record<PluginPart, boolean> = {
    daemon: plugin?.daemon !== undefined || (unread && listed.includes("daemon")),
    app:
      plugin !== null &&
      (plugin.digest !== null ||
        plugin.newParts?.includes("app") === true ||
        (unread && listed.includes("app"))),
  };

  return (["daemon", "app"] as const).filter((part) => has[part]);
}

export type PartRow = {
  readonly part: PluginPart;
  readonly value: string;
  readonly detail: string;
};

export function partRow(
  part: PluginPart,
  {
    plugin,
    allOff,
    server,
  }: {
    readonly plugin: InstalledPlugin | null;
    readonly allOff: boolean;
    readonly server: string;
  },
): PartRow {
  if (part === "app")
    return {
      part,
      value: "Desktop only",
      detail: "Its pages, tabs and buttons show in the desktop app, not on this phone.",
    };

  const problem = plugin && daemonPartProblem(plugin, { allOff });

  if (problem)
    return !plugin.enabled || allOff || plugin.newParts?.includes("daemon")
      ? { part, value: "Off", detail: problem }
      : { part, value: "Not running", detail: `It isn’t running on ${server}.` };

  const missed =
    plugin?.daemon?.overrides.filter((override) => override.status !== "on").length ?? 0;

  return {
    part,
    value: "Works here",
    detail:
      missed > 0
        ? `Runs on ${server}. ${missed} of its changes ${missed === 1 ? "is" : "are"} off in this version of Chef.`
        : `Runs on ${server}, so what it does also applies to this phone.`,
  };
}

export function newPartText({ newParts = [] }: InstalledPlugin): string {
  return [
    newParts.includes("daemon")
      ? "Its local service part is new, and runs on the server once you turn it on."
      : null,
    newParts.includes("app")
      ? "Its interface part is new. Once on, it shows in the desktop app."
      : null,
  ]
    .filter(Boolean)
    .join(" ");
}

export function accessNote(parts: ReadonlyArray<PluginPart>): string {
  const unknown = parts.length === 0;

  return [
    "Plug-ins run with full access on the server.",
    unknown ? "A local service part starts as soon as it’s on." : null,
    parts.includes("daemon") ? "This one’s local service part starts as soon as it’s on." : null,
  ]
    .filter(Boolean)
    .join(" ");
}

export function removalText(plugin: InstalledPlugin | null): string {
  const parts = partsOf(plugin);

  return [
    parts.includes("daemon") ? "Its local service part stops at once." : null,
    parts.includes("app") ? "Its interface goes away from the desktop app." : null,
    parts.length === 0 ? "Chef won’t load it anymore." : null,
    plugin?.hasData
      ? "The server keeps the data it saved; to delete it too, remove it from the desktop app."
      : null,
  ]
    .filter(Boolean)
    .join(" ");
}

export const safeModeText = ({ reason, plugin }: DaemonSafeMode, server: string): string =>
  reason === "requested"
    ? "Chef runs in safe mode there. Restart it normally to turn plug-ins back on."
    : `Chef on ${server} didn’t finish starting twice in a row${
        plugin ? `, the last time while starting “${plugin}”` : ""
      }. Turn off the plug-in you suspect, then turn the others back on.`;
