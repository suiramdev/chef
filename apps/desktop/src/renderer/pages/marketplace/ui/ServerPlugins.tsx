import { listNames } from "@chef/client-runtime/names";
import type { PiExtensionCatalog } from "@chef/domain";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@chef/ui/components/alert-dialog";
import { Button } from "@chef/ui/components/button";
import { Spinner } from "@chef/ui/components/spinner";
import { useState } from "react";

import { useDesktopState } from "../../../shared/api";
import { useServerPlugins } from "../../../shared/plugins";
import { pluginIcon } from "../config/icons";
import { type PluginOffer, pluginOffers } from "../lib/server-plugins";
import { entryKey, installPlugin } from "../model/actions";
import { useMarketplaceStore } from "../model/store";
import { EntryIcon, EntryRow, EntrySection } from "./MarketplaceLayout";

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
    <EntrySection title="On your servers" layout="list">
      {offers.map((offer) => (
        <Offer key={`${offer.plugin.id} ${offer.plugin.source}`} offer={offer} />
      ))}
    </EntrySection>
  );
}

function Offer({ offer: { plugin, servers } }: { offer: PluginOffer }) {
  const [asking, setAsking] = useState(false);
  const { name, source, version } = plugin;
  const installing = useMarketplaceStore((state) => state.running.has(entryKey("plugin", name)));

  return (
    <>
      <EntryRow
        layout="list"
        media={<EntryIcon icon={pluginIcon()} />}
        name={name}
        description={[
          `On ${listNames(servers)}. Install it here too to see its interface`,
          source,
          version,
        ]
          .filter(Boolean)
          .join(" · ")}
      >
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={`Install ${name} on this computer`}
          disabled={installing}
          onClick={() => setAsking(true)}
        >
          {installing && <Spinner data-icon="inline-start" aria-hidden />}
          {installing ? "Installing…" : "Install…"}
        </Button>
      </EntryRow>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Install {name} on this computer?</AlertDialogTitle>
            <AlertDialogDescription>
              Chef downloads it from <span className="break-all">{source}</span>, not from{" "}
              {listNames(servers)}. It runs with your permissions and can change anything in Chef,
              including approvals, so only install it if you trust it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              type="button"
              onClick={() => {
                setAsking(false);
                void installPlugin({ slug: name, source });
              }}
            >
              Install
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
