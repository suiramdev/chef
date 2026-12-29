import { listNames } from "@chef/client-runtime/names";
import type { PiExtensionCatalog } from "@chef/domain";

import { useDesktopState } from "../../../shared/api";
import { useServerPlugins } from "../../../shared/plugins";
import { type PluginOffer, pluginOffers } from "../lib/server-plugins";
import { entryKey, installPlugin } from "../model/actions";
import { useMarketplaceStore } from "../model/store";
import { PluginOfferView, ServerPluginsView } from "./ServerPluginsView";

export function ServerPlugins({ catalog }: { catalog: PiExtensionCatalog }) {
  const { servers } = useDesktopState();
  const { found } = useServerPlugins(servers.map(({ info }) => info.id));
  const offers = pluginOffers(
    servers.flatMap(({ info }) => {
      const result = found.get(info.id);

      return result?.status === "ready" ? [{ name: info.name, plugins: result.plugins }] : [];
    }),
    catalog.plugins ?? [],
  );

  if (offers.length === 0) return null;

  return (
    <ServerPluginsView>
      {offers.map((offer) => (
        <Offer key={`${offer.plugin.id} ${offer.plugin.source}`} offer={offer} />
      ))}
    </ServerPluginsView>
  );
}

function Offer({ offer: { plugin, servers } }: { offer: PluginOffer }) {
  const { name, source, version } = plugin;
  const installing = useMarketplaceStore((state) => state.running.has(entryKey("plugin", name)));

  return (
    <PluginOfferView
      name={name}
      source={source}
      version={version}
      servers={listNames(servers)}
      installing={installing}
      onInstall={() => void installPlugin({ slug: name, source })}
    />
  );
}
