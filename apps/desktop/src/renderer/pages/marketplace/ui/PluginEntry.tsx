import { pluginState } from "@chef/client-runtime/marketplace-entries";
import type { MarketplacePlugin, PiExtensionCatalog } from "@chef/domain";
import { Link } from "@tanstack/react-router";

import { pluginIcon } from "../config/icons";
import { entryKey, installPlugin, updatePlugins } from "../model/actions";
import { useMarketplaceStore } from "../model/store";
import { EntryAction, EntryIcon, EntryRow } from "./MarketplaceLayout";

export function PluginEntry({
  plugin,
  plugins,
}: {
  plugin: MarketplacePlugin;
  plugins: PiExtensionCatalog | undefined;
}) {
  const { pkg, installed } = pluginState(plugin, plugins);
  const update = pkg?.updateAvailable ?? false;
  const busy = useMarketplaceStore(
    (state) =>
      state.running.has(entryKey("plugin", plugin.slug)) ||
      (update && state.running.has("plugins:update")),
  );

  return (
    <EntryRow
      media={<EntryIcon icon={pluginIcon(plugin.slug)} />}
      name={plugin.slug}
      description={plugin.summary}
      link={(children, className) => (
        <Link to="/marketplace/plugins/$slug" params={{ slug: plugin.slug }} className={className}>
          {children}
        </Link>
      )}
    >
      {plugins && (
        <EntryAction
          name={plugin.slug}
          installed={installed}
          update={update}
          busy={busy}
          onInstall={() => void installPlugin(plugin)}
          onUpdate={() => pkg && void updatePlugins([pkg.source], plugin.slug)}
        />
      )}
    </EntryRow>
  );
}
