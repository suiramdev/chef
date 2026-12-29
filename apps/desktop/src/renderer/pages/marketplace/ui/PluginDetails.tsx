import { pluginState } from "@chef/client-runtime/marketplace-entries";
import type { MarketplacePlugin, PackagePart } from "@chef/domain";

import { entryKey, installPlugin } from "../model/actions";
import { ready, useMarketplaceStore } from "../model/store";
import { InstallEntryButton } from "./MarketplaceLayout";
import { MissingEntry } from "./MissingEntry";
import { PluginStatus } from "./PluginChanges";
import {
  PluginDetailsView,
  PluginExtensionRow,
  PluginExtensions,
  PluginInChef,
  UpdatePluginButton,
} from "./PluginDetailsView";
import { InterfacePluginSwitch, NewPartsButton, PluginMenu, PluginSwitch } from "./PluginsSection";
import { usePluginUpdate } from "./UpdatePluginsDialog";

const partLabels: Record<PackagePart, string> = {
  app: "Chef’s interface",
  daemon: "Chef’s local service",
  pi: "Agents, in every new conversation",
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
  const { extensions, pkg, installed } = pluginState(plugin, plugins);
  const { name = plugin.slug } = plugin;
  const chefPlugin = pkg && plugins?.plugins?.find((item) => item.source === pkg.source);
  const update = usePluginUpdate();
  const updating = running.has("plugins:update");
  const installing = running.has(entryKey("plugin", plugin.slug));

  return (
    <PluginDetailsView
      slug={plugin.slug}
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
                location={extensions[0]?.path ?? chefPlugin?.root ?? null}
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
          slug={plugin.slug}
          name={chefPlugin.name}
          status={<PluginStatus plugin={chefPlugin} summary={chefPlugin.enabled ? "On" : "Off"} />}
        >
          <NewPartsButton plugin={chefPlugin} />
          <InterfacePluginSwitch plugin={chefPlugin} />
        </PluginInChef>
      )}
      {extensions.length > 0 && (
        <PluginExtensions>
          {extensions.map((extension) => (
            <PluginExtensionRow
              key={extension.path}
              name={extension.name}
              enabled={extension.enabled}
            >
              <PluginSwitch extension={extension} />
            </PluginExtensionRow>
          ))}
        </PluginExtensions>
      )}
    </PluginDetailsView>
  );
}
