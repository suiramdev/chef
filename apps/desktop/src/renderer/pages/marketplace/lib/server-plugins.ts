import type { InstalledPlugin } from "@chef/domain";

const npm = /^npm:(?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*(?:@[\w.^~*+-]+)?$/i;
const scp = /^git@[a-z0-9][a-z0-9.-]*:[\w~][\w./~@-]*$/i;
const shorthand = /^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}\/[\w~][\w./~@-]*$/i;

function remoteUrl(source: string): boolean {
  const url = URL.canParse(source) ? new URL(source) : undefined;

  if (!url?.hostname || url.password !== "") return false;

  return url.protocol === "https:"
    ? url.username === ""
    : url.protocol === "ssh:" && ["", "git"].includes(url.username);
}

export function installableHere(source: string): boolean {
  if (/\s/.test(source)) return false;

  if (source.startsWith("npm:")) return npm.test(source);

  const git = source.startsWith("git:") ? source.slice("git:".length) : source;

  return scp.test(git) || remoteUrl(git) || (git !== source && shorthand.test(git));
}

export type PluginOffer = {
  readonly plugin: InstalledPlugin;
  readonly servers: ReadonlyArray<string>;
};

export function pluginOffers(
  servers: ReadonlyArray<{
    readonly name: string;
    readonly plugins: ReadonlyArray<InstalledPlugin>;
  }>,
  installed: ReadonlyArray<Pick<InstalledPlugin, "id">>,
): ReadonlyArray<PluginOffer> {
  const offers = new Map<string, PluginOffer>();

  for (const { name, plugins } of servers)
    for (const plugin of plugins) {
      if (!plugin.enabled || plugin.digest === null || !installableHere(plugin.source)) continue;

      if (installed.some(({ id }) => id === plugin.id)) continue;
      const known = offers.get(`${plugin.id} ${plugin.source}`);

      offers.set(`${plugin.id} ${plugin.source}`, {
        plugin: known?.plugin ?? plugin,
        servers: [...(known?.servers ?? []), name],
      });
    }

  return [...offers.values()];
}
