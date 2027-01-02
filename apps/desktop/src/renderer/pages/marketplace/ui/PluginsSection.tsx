import { listNames, matches, pluginState } from "@chef/client-runtime/marketplace-entries";
import { packageName } from "@chef/client-runtime/pi-package-name";
import type {
  InstalledPlugin as InterfacePlugin,
  MarketplacePlugin,
  PiExtensionCatalog,
  PiExtensionEntry,
  PiPackage,
} from "@chef/domain";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { writeClipboard } from "../../../shared/lib/clipboard";
import { syncPlugins, useInspector, usePluginHost } from "../../../shared/plugins";
import type { SectionSearch } from "../lib/search";
import { toggleInterfacePlugin, togglePlugin } from "../model/actions";
import { ready, useMarketplaceStore } from "../model/store";
import { AddPluginDialog } from "./AddPluginDialog";
import { CreatePluginDialog } from "./CreatePluginDialog";
import { EntrySection, EntrySwitch, Loaded } from "./MarketplaceLayout";
import { MarketplacePage, NothingFound } from "./MarketplacePage";
import {
  DaemonSafeModeNotice,
  PluginChangesDialog,
  PluginStatus,
  SafeModeNotice,
} from "./PluginChanges";
import { PluginEntry } from "./PluginEntry";
import { PluginOrderDialog } from "./PluginOrderDialog";
import {
  AddPluginButtons,
  FoldersMenuView,
  InstalledPluginView,
  NewPartsButtonView,
  NoPluginsAdded,
  OtherPluginsHint,
  PinnedBadgeView,
  PluginListActions,
  PluginMenuView,
  PluginUpdatesNotice,
} from "./PluginsSectionView";
import { RemovePluginDialog } from "./RemovePluginDialog";
import { ServerPlugins } from "./ServerPlugins";
import { usePluginUpdate } from "./UpdatePluginsDialog";

type Row = {
  readonly key: string;
  readonly name: string;
  readonly extension: PiExtensionEntry | null;
  readonly plugin: InterfacePlugin | null;
  readonly pkg: PiPackage | null;
};

const packageOf = (catalog: PiExtensionCatalog, source: string | null) =>
  catalog.packages.find((pkg) => pkg.source === source) ?? null;

const nameOf = (catalog: PiExtensionCatalog, { source }: PiPackage) =>
  catalog.plugins?.find((plugin) => plugin.source === source)?.name ?? packageName(source);

const rowsOf = (catalog: PiExtensionCatalog): ReadonlyArray<Row> => [
  ...(catalog.plugins ?? []).map((plugin) => ({
    key: `plugin:${plugin.id}`,
    name: plugin.name,
    extension: null,
    plugin,
    pkg: packageOf(catalog, plugin.source),
  })),
  ...catalog.extensions.map((extension) => ({
    key: extension.path,
    name: extension.name,
    extension,
    plugin: null,
    pkg: packageOf(catalog, extension.source),
  })),
  ...catalog.packages
    .filter(
      (pkg) =>
        !catalog.extensions.some((extension) => extension.source === pkg.source) &&
        !catalog.plugins?.some((plugin) => plugin.source === pkg.source),
    )
    .map((pkg) => ({
      key: pkg.source,
      name: packageName(pkg.source),
      extension: null,
      plugin: null,
      pkg,
    })),
];

const origin = (pkg: PiPackage) =>
  pkg.local
    ? "Local folder"
    : pkg.source.startsWith("npm:")
      ? "npm"
      : /^(git:|ssh:\/\/|git@)/.test(pkg.source) || pkg.source.endsWith(".git")
        ? "Git"
        : "URL";

const reveal = (target: string) =>
  desktop.showInFolder(target).catch((cause: unknown) => toast.error(userMessage(cause)));

const copySource = (source: string) =>
  writeClipboard(source).then(
    () => toast.success("Copied the package source"),
    (cause: unknown) => toast.error(userMessage(cause)),
  );

const pinnedVersion = (pkg: PiPackage) => /.@([^/@]+)$/.exec(pkg.source)?.[1] ?? pkg.version;

const checkedAgo = (iso: string) => {
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000);

  if (minutes < 1) return "just now";

  if (minutes < 60) return `${minutes} min ago`;

  const hours = Math.round(minutes / 60);

  if (hours < 24) return `${hours} h ago`;

  const days = Math.round(hours / 24);

  return days === 1 ? "yesterday" : `${days} days ago`;
};

export function MarketplacePlugins({ search }: { search: SectionSearch }) {
  const { view } = useDesktopState();
  const [adding, setAdding] = useState(false);
  const [creating, setCreating] = useState(false);
  const plugins = ready(useMarketplaceStore((state) => state.plugins));

  if (view.status !== "ready") return null;

  return (
    <>
      <MarketplacePage
        section="plugins"
        search={search}
        installedCount={plugins && rowsOf(plugins).length}
        add={<AddPluginButtons onAdd={() => setAdding(true)} onCreate={() => setCreating(true)} />}
        browse={(catalog) => (
          <>
            <EntrySection title="All plug-ins" count={catalog.plugins.length}>
              {catalog.plugins.map((plugin) => (
                <PluginEntry key={plugin.slug} plugin={plugin} plugins={plugins} />
              ))}
            </EntrySection>
            <OtherPluginsHint />
          </>
        )}
        installed={(query) => <InstalledPlugins query={query} />}
      />
      {adding && <AddPluginDialog onClose={() => setAdding(false)} />}
      {creating && <CreatePluginDialog onClose={() => setCreating(false)} />}
    </>
  );
}

function InstalledPlugins({ query }: { query: string }) {
  const plugins = useMarketplaceStore((state) => state.plugins);

  return (
    <Loaded
      resource={plugins}
      title="Couldn’t load plug-ins"
      retry={() => useMarketplaceStore.getState().refreshPlugins()}
    >
      {(catalog) => <InstalledList catalog={catalog} query={query} />}
    </Loaded>
  );
}

function InstalledList({ catalog, query }: { catalog: PiExtensionCatalog; query: string }) {
  const listed = ready(useMarketplaceStore((state) => state.catalog))?.plugins ?? [];
  const updating = useMarketplaceStore((state) => state.running.has("plugins:update"));
  const update = usePluginUpdate();

  const rows = rowsOf(catalog)
    .filter((row) => query === "" || matches(query, row.name, row.pkg?.source ?? ""))
    .map((row) => ({
      ...row,
      entry: listed.find((plugin) => {
        const { extensions, pkg } = pluginState(plugin, catalog);

        return (
          (row.extension !== null && extensions.includes(row.extension)) ||
          (pkg !== null && pkg === row.pkg)
        );
      }),
    }));

  const updates = catalog.packages.filter((pkg) => pkg.updateAvailable);
  const names = listNames(updates.map((pkg) => nameOf(catalog, pkg)));

  if (rows.length === 0 && query) return <NothingFound query={query} />;

  const groups = [
    {
      title: "From the Marketplace",
      rows: rows.filter((row) => row.entry),
    },
    {
      title: "Added by you",
      rows: rows.filter((row) => !row.entry && !row.plugin?.bundled),
    },
    {
      title: "Comes with Chef",
      rows: rows.filter((row) => row.plugin?.bundled),
    },
  ].filter((group) => group.rows.length > 0);

  const noneAdded = query === "" && rows.every((row) => row.plugin?.bundled);

  return (
    <>
      <SafeModeNotice />
      <DaemonSafeModeNotice />
      {updates.length > 0 && !query && (
        <PluginUpdatesNotice
          names={names}
          several={updates.length > 1}
          updating={updating}
          onUpdate={() =>
            update.start(
              updates.map((pkg) => pkg.source),
              names,
            )
          }
        />
      )}
      {update.dialog}
      {noneAdded && <NoPluginsAdded actions={<ListActions catalog={catalog} />} />}
      {groups.map((group, index) => (
        <EntrySection
          key={group.title}
          title={group.title}
          layout="list"
          action={index === 0 && !noneAdded && <ListActions catalog={catalog} />}
        >
          {group.rows.map((row) => (
            <InstalledPlugin key={row.key} row={row} entry={row.entry} updating={updating} />
          ))}
        </EntrySection>
      ))}
      {!query && <ServerPlugins catalog={catalog} />}
    </>
  );
}

function ListActions({ catalog }: { catalog: PiExtensionCatalog }) {
  const [checking, setChecking] = useState(false);
  const { changePlugins, refreshPlugins } = useMarketplaceStore.getState();

  const check = () => {
    setChecking(true);
    changePlugins(() => desktop.changePiPackages({ type: "check-pi-package-updates" }))
      .catch((cause: unknown) => toast.error(userMessage(cause)))
      .finally(() => setChecking(false));
  };

  return (
    <PluginListActions
      checkable={catalog.packages.length > 0}
      checking={checking}
      checked={catalog.updatesCheckedAt ? checkedAgo(catalog.updatesCheckedAt) : undefined}
      onCheck={check}
      onRefresh={() => {
        refreshPlugins();
        void syncPlugins();
      }}
    >
      <FoldersMenu catalog={catalog} />
    </PluginListActions>
  );
}

function InstalledPlugin({
  row: { name, extension, plugin, pkg },
  entry,
  updating,
}: {
  row: Row;
  entry: MarketplacePlugin | undefined;
  updating: boolean;
}) {
  return (
    <InstalledPluginView
      slug={entry?.slug}
      name={name}
      example={entry?.example === true}
      local={pkg?.local ?? false}
      outdated={pkg?.updateAvailable ?? false}
      pinned={pkg?.pinned && <PinnedBadgeView version={pinnedVersion(pkg)} />}
      description={
        plugin && (pkg || plugin.bundled) ? (
          <PluginStatus
            plugin={plugin}
            summary={[
              plugin.digest && "Interface",
              plugin.daemon && "Local service",
              pkg && origin(pkg),
              plugin.version,
            ]
              .filter(Boolean)
              .join(" · ")}
          />
        ) : pkg ? (
          [origin(pkg), !pkg.pinned && pkg.version, !extension && "No extensions"]
            .filter(Boolean)
            .join(" · ")
        ) : (
          "Extensions folder"
        )
      }
    >
      <PluginMenu
        name={name}
        pkg={pkg}
        plugin={plugin}
        location={
          extension?.path ??
          (plugin?.bundled ? null : plugin?.root) ??
          (pkg?.local ? pkg.source : null)
        }
        busy={updating}
      />
      {plugin && <NewPartsButton plugin={plugin} />}
      {plugin && <InterfacePluginSwitch plugin={plugin} />}
      {extension && <PluginSwitch extension={extension} />}
    </InstalledPluginView>
  );
}

export function NewPartsButton({ plugin }: { plugin: InterfacePlugin }) {
  const busy = useMarketplaceStore((state) => state.running.has("plugins:toggle"));

  if (!plugin.newParts || plugin.newParts.length === 0) return null;

  return (
    <NewPartsButtonView
      name={plugin.name}
      busy={busy}
      onTurnOn={() => void toggleInterfacePlugin(plugin.id, plugin.name, true)}
    />
  );
}

export function InterfacePluginSwitch({ plugin }: { plugin: InterfacePlugin }) {
  const busy = useMarketplaceStore((state) => state.running.has("plugins:toggle"));

  return (
    <EntrySwitch
      name={plugin.name}
      enabled={plugin.enabled}
      busy={busy}
      onToggle={(enabled) => void toggleInterfacePlugin(plugin.id, plugin.name, enabled)}
    />
  );
}

export function PluginSwitch({ extension }: { extension: PiExtensionEntry }) {
  const busy = useMarketplaceStore((state) => state.running.has("plugins:toggle"));

  return (
    <EntrySwitch
      name={extension.name}
      enabled={extension.enabled}
      busy={busy}
      onToggle={(enabled) => void togglePlugin(extension.path, extension.name, enabled)}
    />
  );
}

function FoldersMenu({ catalog }: { catalog: PiExtensionCatalog }) {
  const [ordering, setOrdering] = useState(false);
  const plugins = catalog.plugins ?? [];

  return (
    <>
      <FoldersMenuView
        onInspect={() => useInspector.getState().start()}
        onReorder={plugins.length > 1 ? () => setOrdering(true) : undefined}
        onShowExtensions={() => void reveal(catalog.directory)}
        onShowSettings={() => void reveal(catalog.agentDirectory)}
      />
      {ordering && <PluginOrderDialog plugins={plugins} onClose={() => setOrdering(false)} />}
    </>
  );
}

export function PluginMenu({
  name,
  pkg,
  plugin = null,
  location,
  busy,
}: {
  name: string;
  pkg: PiPackage | null;
  plugin?: InterfacePlugin | null;
  location: string | null;
  busy: boolean;
}) {
  const [removing, setRemoving] = useState(false);
  const [showing, setShowing] = useState(false);
  const update = usePluginUpdate();
  const catalog = ready(useMarketplaceStore((state) => state.plugins));
  const hasSettings = usePluginHost((state) =>
    state.additions.sections.settings.some(({ pluginId }) => pluginId === plugin?.id),
  );

  return (
    <>
      <PluginMenuView
        name={name}
        packageName={pkg ? packageName(pkg.source) : undefined}
        folderLabel={desktop.folderLabel()}
        busy={busy}
        onUpdate={
          pkg?.updateAvailable
            ? () => update.start([pkg.source], plugin?.name ?? packageName(pkg.source))
            : undefined
        }
        settingsLink={
          plugin && hasSettings ? (
            <Link to="/settings/plugins/$pluginId" params={{ pluginId: plugin.id }} />
          ) : undefined
        }
        onShowChanges={plugin ? () => setShowing(true) : undefined}
        onShowFolder={location ? () => void reveal(location) : undefined}
        onCopySource={pkg ? () => void copySource(pkg.source) : undefined}
        onRemove={pkg ? () => setRemoving(true) : undefined}
      />
      {update.dialog}
      {showing && plugin && (
        <PluginChangesDialog plugin={plugin} onClose={() => setShowing(false)} />
      )}
      {removing && pkg && (
        <RemovePluginDialog
          pkg={pkg}
          plugin={catalog?.plugins?.find((item) => item.source === pkg.source) ?? null}
          extensions={
            catalog?.extensions.filter((extension) => extension.source === pkg.source) ?? []
          }
          onClose={() => setRemoving(false)}
        />
      )}
    </>
  );
}
