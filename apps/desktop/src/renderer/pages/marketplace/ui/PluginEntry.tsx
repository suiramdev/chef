import { pluginState } from "@chef/client-runtime/marketplace-entries";
import type { MarketplacePlugin, PiExtensionCatalog } from "@chef/domain";
import { Link } from "@tanstack/react-router";

import { pluginIcon } from "../config/icons";
import { entryKey, installPlugin } from "../model/actions";
import { useMarketplaceStore } from "../model/store";
import { EntryAction, EntryIcon, EntryRow } from "./MarketplaceLayout";
import { usePluginUpdate } from "./UpdatePluginsDialog";

export function PluginEntry({
  plugin,
  plugins,
}: {
  plugin: MarketplacePlugin;
  plugins: PiExtensionCatalog | undefined;
}) {
  const { pkg, installed } = pluginState(plugin, plugins);
  const { name = plugin.slug } = plugin;
  const updating = usePluginUpdate();
  const update = pkg?.updateAvailable ?? false;
  const busy = useMarketplaceStore(
    (state) =>
      state.running.has(entryKey("plugin", plugin.slug)) ||
      (update && state.running.has("plugins:update")),
  );

  return (
    <EntryRow
      media={<EntryIcon icon={pluginIcon(plugin.slug)} />}
      name={name}
      description={plugin.summary}
      link={(children, className) => (
        <Link to="/marketplace/plugins/$slug" params={{ slug: plugin.slug }} className={className}>
          {children}
        </Link>
      )}
    >
      {plugins && (
        <EntryAction
          name={name}
          installed={installed}
          update={update}
          busy={busy}
          onInstall={() => void installPlugin(plugin)}
          onUpdate={() => pkg && updating.start([pkg.source], name)}
        />
      )}
      {updating.dialog}
    </EntryRow>
  );
}
