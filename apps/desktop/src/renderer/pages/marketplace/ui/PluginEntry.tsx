import { pluginState } from "@chef/client-runtime/marketplace-entries";
import type { MarketplacePlugin, PiExtensionCatalog } from "@chef/domain";

import { entryKey, installPlugin } from "../model/actions";
import { useMarketplaceStore } from "../model/store";
import { EntryAction } from "./MarketplaceLayout";
import { PluginEntryView } from "./PluginEntryView";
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
    <PluginEntryView
      slug={plugin.slug}
      name={name}
      example={plugin.example === true}
      summary={plugin.summary}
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
    </PluginEntryView>
  );
}
