import { listNames, matches, pluginState } from "@chef/client-runtime/marketplace-entries";
import { packageName } from "@chef/client-runtime/pi-package-name";
import type {
  InstalledPlugin as InterfacePlugin,
  MarketplacePlugin,
  PiExtensionCatalog,
  PiExtensionEntry,
  PiPackage,
} from "@chef/domain";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { Spinner } from "@chef/ui/components/spinner";
import { Switch } from "@chef/ui/components/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconArrowUpCircle } from "@pixilui/icons/react/arrow-up-circle";
import { IconClipboard } from "@pixilui/icons/react/clipboard";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconFolderOpen } from "@pixilui/icons/react/folder-open";
import { IconInspect } from "@pixilui/icons/react/inspect";
import { IconMore } from "@pixilui/icons/react/more";
import { IconReorder } from "@pixilui/icons/react/reorder";
import { IconSearchCode } from "@pixilui/icons/react/search-code";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { syncPlugins, useInspector } from "../../../shared/plugins";
import { pluginIcon } from "../config/icons";
import type { SectionSearch } from "../lib/search";
import { toggleInterfacePlugin, togglePlugin } from "../model/actions";
import { ready, useMarketplaceStore } from "../model/store";
import { AddPluginDialog } from "./AddPluginDialog";
import { EntryIcon, EntryRow, EntrySection, Loaded, UpdateNotice } from "./MarketplaceLayout";
import { MarketplacePage, NothingFound } from "./MarketplacePage";
import {
  DaemonSafeModeNotice,
  PluginChangesDialog,
  PluginStatus,
  SafeModeNotice,
} from "./PluginChanges";
import { PluginEntry } from "./PluginEntry";
import { PluginOrderDialog } from "./PluginOrderDialog";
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
  navigator.clipboard.writeText(source).then(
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
  const plugins = ready(useMarketplaceStore((state) => state.plugins));

  if (view.status !== "ready") return null;

  const add = (
    <Button type="button" variant="outline" onClick={() => setAdding(true)}>
      <IconAdd data-icon="inline-start" aria-hidden="true" />
      Add plug-in
    </Button>
  );

  return (
    <>
      <MarketplacePage
        section="plugins"
        search={search}
        installedCount={plugins && rowsOf(plugins).length}
        add={add}
        browse={(catalog) => (
          <>
            <EntrySection title="All plug-ins" count={catalog.plugins.length}>
              {catalog.plugins.map((plugin) => (
                <PluginEntry key={plugin.slug} plugin={plugin} plugins={plugins} />
              ))}
            </EntrySection>
            <p className="text-sm text-muted-foreground">
              Looking for something else? Add any Chef plug-in or Pi package from npm, Git or a
              folder with Add plug-in.
            </p>
          </>
        )}
        installed={(query) => <InstalledPlugins query={query} />}
      />
      {adding && <AddPluginDialog onClose={() => setAdding(false)} />}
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
        <UpdateNotice
          title={`Updates for ${names}`}
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={updating}
              onClick={() =>
                update.start(
                  updates.map((pkg) => pkg.source),
                  names,
                )
              }
            >
              {updating && <Spinner data-icon="inline-start" aria-hidden />}
              {updating ? "Updating…" : updates.length === 1 ? "Update" : "Update all"}
            </Button>
          }
        >
          Updating reloads the open conversations that use them.
        </UpdateNotice>
      )}
      {update.dialog}
      {noneAdded && (
        <div>
          <div className="mb-2 flex justify-end gap-1">
            <ListActions catalog={catalog} />
          </div>
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            No plug-ins yet. Install one from Browse, or add your own.
          </p>
        </div>
      )}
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
    <>
      {catalog.packages.length > 0 && (
        <Button type="button" variant="ghost" size="sm" disabled={checking} onClick={check}>
          {checking && <Spinner data-icon="inline-start" aria-hidden />}
          {checking
            ? "Checking…"
            : catalog.updatesCheckedAt
              ? `Checked ${checkedAgo(catalog.updatesCheckedAt)} · Check now`
              : "Check for updates"}
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => {
          refreshPlugins();
          void syncPlugins();
        }}
      >
        Refresh
      </Button>
      <FoldersMenu catalog={catalog} />
    </>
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
    <EntryRow
      layout="list"
      media={<EntryIcon icon={pluginIcon(entry?.slug)} />}
      name={name}
      badges={
        <>
          {pkg?.local && <Badge variant="outline">Local</Badge>}
          {pkg?.updateAvailable && <Badge variant="secondary">Update available</Badge>}
          {pkg?.pinned && <PinnedBadge pkg={pkg} />}
        </>
      }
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
      link={
        entry &&
        ((children, className) => (
          <Link to="/marketplace/plugins/$slug" params={{ slug: entry.slug }} className={className}>
            {children}
          </Link>
        ))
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
    </EntryRow>
  );
}

export function NewPartsButton({ plugin }: { plugin: InterfacePlugin }) {
  const busy = useMarketplaceStore((state) => state.running.has("plugins:toggle"));

  if (!plugin.newParts || plugin.newParts.length === 0) return null;

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={busy}
      aria-label={`Turn on the new part of ${plugin.name}`}
      onClick={() => void toggleInterfacePlugin(plugin.id, plugin.name, true)}
    >
      Turn on new part
    </Button>
  );
}

export function InterfacePluginSwitch({ plugin }: { plugin: InterfacePlugin }) {
  const busy = useMarketplaceStore((state) => state.running.has("plugins:toggle"));

  return (
    <Switch
      aria-label={`Enable ${plugin.name}`}
      checked={plugin.enabled}
      disabled={busy}
      onCheckedChange={(enabled) => void toggleInterfacePlugin(plugin.id, plugin.name, enabled)}
    />
  );
}

export function PluginSwitch({ extension }: { extension: PiExtensionEntry }) {
  const busy = useMarketplaceStore((state) => state.running.has("plugins:toggle"));

  return (
    <Switch
      aria-label={`Enable ${extension.name}`}
      checked={extension.enabled}
      disabled={busy}
      onCheckedChange={(enabled) => void togglePlugin(extension.path, extension.name, enabled)}
    />
  );
}

function PinnedBadge({ pkg }: { pkg: PiPackage }) {
  const version = pinnedVersion(pkg);

  return (
    <Tooltip>
      <TooltipTrigger render={<Badge variant="outline" />}>
        Pinned{version ? ` ${version}` : ""}
      </TooltipTrigger>
      <TooltipContent>
        Pinned, so Chef doesn’t check it for updates. Reinstall without a version to follow new
        releases.
      </TooltipContent>
    </Tooltip>
  );
}

function FoldersMenu({ catalog }: { catalog: PiExtensionCatalog }) {
  const [ordering, setOrdering] = useState(false);
  const plugins = catalog.plugins ?? [];

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="More plug-in actions"
            />
          }
        >
          <IconMore aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuItem onClick={() => useInspector.getState().start()}>
            <IconInspect aria-hidden="true" />
            Inspect interface
          </DropdownMenuItem>
          {plugins.length > 1 && (
            <DropdownMenuItem onClick={() => setOrdering(true)}>
              <IconReorder aria-hidden="true" />
              Change order…
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => void reveal(catalog.directory)}>
            <IconFolderOpen aria-hidden="true" />
            Show extensions folder
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => void reveal(catalog.agentDirectory)}>
            <IconFolderOpen aria-hidden="true" />
            Show Pi settings folder
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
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

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`More actions for ${name}`}
            />
          }
        >
          <IconMore aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {pkg?.updateAvailable && (
            <>
              <DropdownMenuItem
                disabled={busy}
                onClick={() => update.start([pkg.source], plugin?.name ?? packageName(pkg.source))}
              >
                <IconArrowUpCircle aria-hidden="true" />
                Update {packageName(pkg.source)}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          {plugin && (
            <DropdownMenuItem onClick={() => setShowing(true)}>
              <IconSearchCode aria-hidden="true" />
              Show what it changes
            </DropdownMenuItem>
          )}
          {location && (
            <DropdownMenuItem onClick={() => void reveal(location)}>
              <IconFolderOpen aria-hidden="true" />
              {desktop.folderLabel()}
            </DropdownMenuItem>
          )}
          {pkg && (
            <DropdownMenuItem onClick={() => void copySource(pkg.source)}>
              <IconClipboard aria-hidden="true" />
              Copy source
            </DropdownMenuItem>
          )}
          {pkg && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={() => setRemoving(true)}>
                <IconDelete aria-hidden="true" />
                Remove…
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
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
