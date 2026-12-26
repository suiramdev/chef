import { pluginState } from "@chef/client-runtime/marketplace-entries";
import type { MarketplacePlugin, PackagePart } from "@chef/domain";
import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import { Spinner } from "@chef/ui/components/spinner";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconArrowUpCircle } from "@pixilui/icons/react/arrow-up-circle";
import { IconGuardrail } from "@pixilui/icons/react/guardrail";
import { Link } from "@tanstack/react-router";

import { pluginIcon } from "../config/icons";
import { entryKey, installPlugin } from "../model/actions";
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
import { PluginStatus } from "./PluginChanges";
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
    <DetailPage
      back={
        <Link to="/marketplace/plugins">
          <BackLabel>Plug-ins</BackLabel>
        </Link>
      }
      media={<EntryIcon icon={pluginIcon(plugin.slug)} large />}
      name={name}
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
                onClick={() => update.start([pkg.source], name)}
              >
                <IconArrowUpCircle data-icon="inline-start" aria-hidden="true" />
                {updating ? "Updating…" : "Update"}
              </Button>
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
      facts={[
        ...(pkg?.version ? ([["Installed", pkg.version]] as const) : []),
        ...(plugin.parts
          ? ([["Changes", plugin.parts.map((part) => partLabels[part]).join(", ")]] as const)
          : []),
        ["Made by", plugin.author],
        ["License", plugin.license],
        ["Source", plugin.source],
      ]}
    >
      <DetailSection title="What it does">
        <p className="text-sm">{plugin.description}</p>
      </DetailSection>
      {chefPlugin && (
        <EntrySection title="In Chef" layout="list">
          <EntryRow
            layout="list"
            media={<EntryIcon icon={pluginIcon(plugin.slug)} />}
            name={chefPlugin.name}
            description={
              <PluginStatus plugin={chefPlugin} summary={chefPlugin.enabled ? "On" : "Off"} />
            }
          >
            <NewPartsButton plugin={chefPlugin} />
            <InterfacePluginSwitch plugin={chefPlugin} />
          </EntryRow>
        </EntrySection>
      )}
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
          A plug-in can read your files, run commands on this computer and change anything in Chef,
          including approvals.
        </AlertDescription>
      </Alert>
    </DetailPage>
  );
}
