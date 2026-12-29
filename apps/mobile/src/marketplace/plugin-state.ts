import { pluginState } from "@chef/client-runtime/marketplace-entries";
import {
  daemonPartProblem,
  type DaemonSafeMode,
  type InstalledPlugin,
  type MarketplacePlugin,
  type PackagePart,
  type PiExtensionCatalog,
  type PiExtensionEntry,
  type PiPackage,
} from "@chef/domain";

type Pill = { readonly label: string; readonly tone: "neutral" | "warn" | "bad" };

export type PluginRow = {
  readonly id: string;
  readonly plugin: InstalledPlugin | null;
  readonly pkg: PiPackage | null;
};

export const pluginOf = (
  catalog: PiExtensionCatalog | undefined,
  pkg: PiPackage | null,
): InstalledPlugin | null =>
  (pkg && catalog?.plugins?.find((plugin) => plugin.source === pkg.source)) ?? null;

export function unlistedPlugins(
  catalog: PiExtensionCatalog | undefined,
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

export const partNames: Record<PackagePart, string> = {
  daemon: "Local service",
  pi: "Pi extension",
  app: "Interface",
};

export function partsOf(
  plugin: InstalledPlugin | null,
  extensions: ReadonlyArray<PiExtensionEntry>,
  listed: ReadonlyArray<PackagePart> = [],
): ReadonlyArray<PackagePart> {
  const unread = plugin !== null && plugin.problem !== null;
  const has: Record<PackagePart, boolean> = {
    daemon: plugin?.daemon !== undefined || (unread && listed.includes("daemon")),
    pi: extensions.length > 0,
    app:
      plugin !== null &&
      (plugin.digest !== null ||
        plugin.newParts?.includes("app") === true ||
        (unread && listed.includes("app"))),
  };

  return (["daemon", "pi", "app"] as const).filter((part) => has[part]);
}

export type PartRow = {
  readonly part: PackagePart;
  readonly value: string;
  readonly detail: string;
};

export function partRow(
  part: PackagePart,
  {
    plugin,
    extensions,
    allOff,
    server,
  }: {
    readonly plugin: InstalledPlugin | null;
    readonly extensions: ReadonlyArray<PiExtensionEntry>;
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

  if (part === "pi")
    return extensions.length > 0 && extensions.every((extension) => !extension.enabled)
      ? { part, value: "Off", detail: "Agents don’t load it." }
      : {
          part,
          value: "Works here",
          detail: `Agents on ${server} use it, also when you write from this phone.`,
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

export function accessNote(parts: ReadonlyArray<PackagePart>): string {
  const unknown = parts.length === 0;

  return [
    "Plug-ins run with full access on the server.",
    unknown
      ? "A local service part starts as soon as it’s on, and new conversations load a Pi extension."
      : null,
    parts.includes("daemon") ? "This one’s local service part starts as soon as it’s on." : null,
    parts.includes("pi") ? "New conversations load its Pi extension." : null,
  ]
    .filter(Boolean)
    .join(" ");
}

export function removalText(
  plugin: InstalledPlugin | null,
  extensions: ReadonlyArray<PiExtensionEntry>,
): string {
  const parts = partsOf(plugin, extensions);

  return [
    parts.includes("daemon") ? "Its local service part stops at once." : null,
    parts.includes("app") ? "Its interface goes away from the desktop app." : null,
    parts.includes("pi") || parts.length === 0 ? "New conversations won’t load it." : null,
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
