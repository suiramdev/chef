import type { MarketplacePlugin } from "@chef/domain";
import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import { Spinner } from "@chef/ui/components/spinner";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconArrowUpCircle } from "@pixilui/icons/react/arrow-up-circle";
import { IconGuardrail } from "@pixilui/icons/react/guardrail";
import { Link } from "@tanstack/react-router";

import { pluginIcon } from "../config/icons";
import { pluginState } from "../lib/entries";
import { entryKey, installPlugin, updatePlugins } from "../model/actions";
import { ready, useMarketplaceStore } from "../model/store";
import {
  BackLabel,
  DetailPage,
  DetailSection,
  EntryIcon,
  EntryRow,
  EntrySection,
} from "./MarketplaceLayout";
import { MissingEntry } from "./MissingEntry";
import { PluginMenu, PluginSwitch } from "./PluginsSection";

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
  const updating = running.has("plugins:update");
  const installing = running.has(entryKey("plugin", plugin.slug));

  return (
    <DetailPage
      back={
        <Link to="/marketplace/plugins">
          <BackLabel>Plug-ins</BackLabel>
        </Link>
      }
      media={<EntryIcon icon={pluginIcon(plugin.slug)} large />}
      name={plugin.slug}
      badges={plugin.origin.type === "builtin" && <Badge variant="secondary">Built-in</Badge>}
      summary={plugin.summary}
      actions={
        plugins && (
          <>
            {!installed && (
              <Button
                type="button"
                disabled={installing}
                onClick={() => void installPlugin(plugin)}
              >
                {installing ? (
                  <Spinner data-icon="inline-start" aria-hidden />
                ) : (
                  <IconAdd data-icon="inline-start" aria-hidden="true" />
                )}
                {installing ? "Installing…" : "Install"}
              </Button>
            )}
            {pkg?.updateAvailable && (
              <Button
                type="button"
                disabled={updating}
                onClick={() => void updatePlugins([pkg.source], plugin.slug)}
              >
                <IconArrowUpCircle data-icon="inline-start" aria-hidden="true" />
                {updating ? "Updating…" : "Update"}
              </Button>
            )}
            {pkg && (
              <PluginMenu
                name={plugin.slug}
                pkg={pkg}
                location={extensions[0]?.path ?? null}
                busy={updating}
              />
            )}
          </>
        )
      }
      facts={[
        ...(pkg?.version ? ([["Installed", pkg.version]] as const) : []),
        ["Made by", plugin.author],
        ["License", plugin.license],
        ["Source", plugin.origin.type === "builtin" ? "Comes with Chef" : plugin.origin.source],
      ]}
    >
      <DetailSection title="What it does">
        <p className="text-sm">{plugin.description}</p>
      </DetailSection>
      {extensions.length > 0 && (
        <EntrySection title="Extensions in this plug-in" layout="list">
          {extensions.map((extension) => (
            <EntryRow
              key={extension.path}
              layout="list"
              media={<EntryIcon icon={pluginIcon()} />}
              name={extension.name}
              description={
                extension.enabled
                  ? "Loads in every new conversation"
                  : "Off: conversations don’t load it"
              }
            >
              <PluginSwitch extension={extension} />
            </EntryRow>
          ))}
        </EntrySection>
      )}
      <Alert role="note">
        <IconGuardrail aria-hidden="true" />
        <AlertTitle>Runs with your permissions</AlertTitle>
        <AlertDescription>
          A plug-in can read your files and run commands on this computer.
        </AlertDescription>
      </Alert>
    </DetailPage>
  );
}
