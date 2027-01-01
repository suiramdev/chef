import { pluginState } from "@chef/client-runtime/marketplace-entries";
import type { MarketplacePlugin, PluginPart } from "@chef/domain";

import { entryKey, installPlugin } from "../model/actions";
import { ready, useMarketplaceStore } from "../model/store";
import { InstallEntryButton } from "./MarketplaceLayout";
import { MissingEntry } from "./MissingEntry";
import { PluginStatus } from "./PluginChanges";
import { PluginDetailsView, PluginInChef, UpdatePluginButton } from "./PluginDetailsView";
import { InterfacePluginSwitch, NewPartsButton, PluginMenu } from "./PluginsSection";
import { usePluginUpdate } from "./UpdatePluginsDialog";

const partLabels: Record<PluginPart, string> = {
  app: "Chef’s interface",
  daemon: "Chef’s local service",
};

export function MarketplacePluginDetails({ slug }: { slug: string }) {
  return (
    <MissingEntry section="plugins">
      {(catalog) => {
        const plugin = catalog.plugins.find((item) => item.slug === slug);

        return plugin && <Details key={slug} plugin={plugin} />;
      }}
    </MissingEntry>
  );
}

function Details({ plugin }: { plugin: MarketplacePlugin }) {
  const plugins = ready(useMarketplaceStore((state) => state.plugins));
  const running = useMarketplaceStore((state) => state.running);
  const { pkg, installed } = pluginState(plugin, plugins);
  const { name = plugin.slug } = plugin;
  const chefPlugin = pkg && plugins?.plugins?.find((item) => item.source === pkg.source);
  const update = usePluginUpdate();
  const updating = running.has("plugins:update");
  const installing = running.has(entryKey("plugin", plugin.slug));

  return (
    <PluginDetailsView
      name={name}
      example={plugin.example === true}
      summary={plugin.summary}
      description={plugin.description}
      version={pkg?.version ?? undefined}
      changes={plugin.parts?.map((part) => partLabels[part]).join(", ")}
      author={plugin.author}
      license={plugin.license}
      source={plugin.source}
      actions={
        plugins && (
          <>
            {!installed && (
              <InstallEntryButton
                installing={installing}
                onInstall={() => void installPlugin(plugin)}
              />
            )}
            {pkg?.updateAvailable && (
              <UpdatePluginButton
                updating={updating}
                onUpdate={() => update.start([pkg.source], name)}
              />
            )}
            {pkg && (
              <PluginMenu
                name={name}
                pkg={pkg}
                plugin={chefPlugin ?? null}
                location={chefPlugin?.root ?? null}
                busy={updating}
              />
            )}
            {update.dialog}
          </>
        )
      }
    >
      {chefPlugin && (
        <PluginInChef
          name={chefPlugin.name}
          status={<PluginStatus plugin={chefPlugin} summary={chefPlugin.enabled ? "On" : "Off"} />}
        >
          <NewPartsButton plugin={chefPlugin} />
          <InterfacePluginSwitch plugin={chefPlugin} />
        </PluginInChef>
      )}
    </PluginDetailsView>
  );
}
