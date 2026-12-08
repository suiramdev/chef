import { IconArrowUpCircle } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowUpCircle";
import { IconClipboard } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconClipboard";
import { IconDotGrid1x3Horizontal } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDotGrid1x3Horizontal";
import { IconFolderOpen } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFolderOpen";
import { IconTrashCan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconTrashCan";
import type { PiExtensionCatalog, PiExtensionEntry, PiPackage } from "@chef/domain";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@chef/ui/components/alert-dialog";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { Skeleton } from "@chef/ui/components/skeleton";
import { Spinner } from "@chef/ui/components/spinner";
import { Switch } from "@chef/ui/components/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { useEnvironmentStore } from "../../../shared/model";
import { CommandError } from "./CommandError";
import { InstallPiPackageButton, InstallPiPackageDialog } from "./InstallPiPackageDialog";
import { packageName } from "./pi-package-name";
import { SettingsPage, SettingsRow, SettingsSection, settingsCard } from "./SettingsLayout";

type Load =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; catalog: PiExtensionCatalog };

type Row =
  | { kind: "extension"; extension: PiExtensionEntry; pkg: PiPackage | null }
  | { kind: "package"; pkg: PiPackage };

export function ExtensionsSettings() {
  const { view } = useDesktopState();

  if (view.status !== "ready") return null;

  return <ExtensionsCatalog />;
}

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

const listNames = (names: ReadonlyArray<string>) =>
  names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

const checkedAgo = (iso: string) => {
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000);

  if (minutes < 1) return "just now";

  if (minutes < 60) return `${minutes} min ago`;

  const hours = Math.round(minutes / 60);

  if (hours < 24) return `${hours} h ago`;

  const days = Math.round(hours / 24);

  return days === 1 ? "yesterday" : `${days} days ago`;
};

function ExtensionsCatalog() {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [running, setRunning] = useState<string | null>(null);
  const [installing, setInstalling] = useState(false);
  const [checking, setChecking] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [removing, setRemoving] = useState<PiPackage | null>(null);

  const refresh = useCallback(() => {
    desktop.piExtensionCatalog().then(
      (catalog) => setLoad({ status: "ready", catalog }),
      (cause: unknown) => setLoad({ status: "error", message: userMessage(cause) }),
    );
  }, []);

  const check = useCallback(() => {
    setChecking(true);
    desktop
      .changePiPackages({ type: "check-pi-package-updates" })
      .then(
        (catalog) => setLoad({ status: "ready", catalog }),
        (cause: unknown) => toast.error(userMessage(cause)),
      )
      .finally(() => setChecking(false));
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const changed = (catalog: PiExtensionCatalog) => {
    const environment = useEnvironmentStore.getState();

    setLoad({ status: "ready", catalog });

    for (const id of Object.keys(environment.accountModels)) environment.refreshAccountModels(id);

    for (const id of Object.keys(environment.accountProviders))
      environment.refreshAccountProviders(id);
  };

  async function toggle(extension: PiExtensionEntry, enabled: boolean) {
    setRunning(extension.path);

    try {
      changed(await desktop.setPiExtensionEnabled(extension.path, enabled));
    } catch (failure) {
      toast.error(userMessage(failure));
      refresh();
    } finally {
      setRunning(null);
    }
  }

  async function update(sources: ReadonlyArray<string>) {
    setUpdating(true);

    try {
      changed(await desktop.changePiPackages({ type: "update-pi-packages", sources }));

      toast.success(`Updated ${listNames(sources.map(packageName))}`);
    } catch (failure) {
      toast.error(userMessage(failure));
      refresh();
    } finally {
      setUpdating(false);
    }
  }

  const catalog = load.status === "ready" ? load.catalog : null;
  const updates = catalog?.packages.filter((pkg) => pkg.updateAvailable) ?? [];
  const install = <InstallPiPackageButton onClick={() => setInstalling(true)} />;

  return (
    <SettingsPage
      eyebrow="Capabilities"
      title="Extensions"
      description="Extensions add tools, commands and model providers to every new conversation. They run with your permissions; only install ones you trust."
      actions={
        catalog && (
          <>
            <Button type="button" variant="ghost" size="sm" onClick={refresh}>
              Refresh
            </Button>
            <FoldersMenu catalog={catalog} />
            {install}
          </>
        )
      }
    >
      <InstallPiPackageDialog
        open={installing}
        onOpenChange={setInstalling}
        onInstalled={changed}
      />
      {removing && (
        <RemovePackageDialog
          pkg={removing}
          extensions={
            catalog?.extensions.filter((extension) => extension.source === removing.source) ?? []
          }
          onClose={() => setRemoving(null)}
          onRemoved={changed}
        />
      )}
      {load.status === "error" ? (
        <Alert variant="destructive">
          <AlertTitle>Couldn’t load extensions</AlertTitle>
          <AlertDescription>{load.message}</AlertDescription>
          <AlertAction>
            <Button type="button" variant="outline" size="sm" onClick={refresh}>
              Try again
            </Button>
          </AlertAction>
        </Alert>
      ) : (
        <SettingsSection
          title="Installed"
          description="Each row is one extension. Files you add to the extensions folder also load."
          action={
            catalog && catalog.packages.length > 0 ? (
              <Button type="button" variant="link" size="sm" disabled={checking} onClick={check}>
                {checking && <Spinner data-icon="inline-start" aria-hidden />}
                {checking
                  ? "Checking…"
                  : catalog.updatesCheckedAt
                    ? `Checked ${checkedAgo(catalog.updatesCheckedAt)} · Check now`
                    : "Check for updates"}
              </Button>
            ) : undefined
          }
        >
          {catalog ? (
            <div className="space-y-3">
              {updates.length > 0 && (
                <Alert>
                  <IconArrowUpCircle aria-hidden="true" />
                  <AlertTitle>
                    Updates for {listNames(updates.map((pkg) => packageName(pkg.source)))}
                  </AlertTitle>
                  <AlertDescription>
                    Updating reloads open conversations that use them.
                  </AlertDescription>
                  <AlertAction>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={updating}
                      onClick={() => void update(updates.map((pkg) => pkg.source))}
                    >
                      {updating && <Spinner data-icon="inline-start" aria-hidden />}
                      {updates.length === 1 ? "Update" : "Update all"}
                    </Button>
                  </AlertAction>
                </Alert>
              )}
              <ExtensionList
                catalog={catalog}
                running={running}
                busy={updating}
                toggle={(extension, enabled) => void toggle(extension, enabled)}
                update={(pkg) => void update([pkg.source])}
                remove={setRemoving}
                install={install}
              />
            </div>
          ) : (
            <div className={settingsCard} aria-busy="true" aria-label="Loading extensions">
              {[0, 1].map((index) => (
                <div
                  key={index}
                  className="flex min-h-14 flex-col justify-center gap-1.5 px-4 py-3"
                >
                  <Skeleton className="h-3.5 w-32" />
                  <Skeleton className="h-3 w-64" />
                </div>
              ))}
            </div>
          )}
        </SettingsSection>
      )}
    </SettingsPage>
  );
}

function ExtensionList({
  catalog,
  running,
  busy,
  toggle,
  update,
  remove,
  install,
}: {
  catalog: PiExtensionCatalog;
  running: string | null;
  busy: boolean;
  toggle(extension: PiExtensionEntry, enabled: boolean): void;
  update(pkg: PiPackage): void;
  remove(pkg: PiPackage): void;
  install: React.ReactNode;
}) {
  const packages = new Map(catalog.packages.map((pkg) => [pkg.source, pkg]));
  const rows: Row[] = [
    ...catalog.extensions.map((extension): Row => ({
      kind: "extension",
      extension,
      pkg: extension.source === null ? null : (packages.get(extension.source) ?? null),
    })),
    ...catalog.packages
      .filter((pkg) => !catalog.extensions.some((extension) => extension.source === pkg.source))
      .map((pkg): Row => ({ kind: "package", pkg })),
  ];

  if (rows.length === 0)
    return (
      <div className={settingsCard}>
        <div className="flex min-h-14 items-center justify-between gap-3 px-4 py-3">
          <p className="text-sm text-muted-foreground">
            No extensions yet. Install a package to add one.
          </p>
          {install}
        </div>
      </div>
    );

  return (
    <ul aria-label="Installed extensions" className={settingsCard}>
      {rows.map((row) => {
        const pkg = row.pkg;
        const name = row.kind === "extension" ? row.extension.name : packageName(row.pkg.source);

        return (
          <li key={row.kind === "extension" ? row.extension.path : row.pkg.source}>
            <SettingsRow
              title={
                <span className="flex flex-wrap items-center gap-2">
                  <span className="break-all">{name}</span>
                  {row.kind === "extension" && row.extension.builtin && (
                    <Badge variant="secondary">Built-in</Badge>
                  )}
                  {pkg?.updateAvailable && <Badge variant="secondary">Update available</Badge>}
                  {pkg?.pinned && <PinnedBadge pkg={pkg} />}
                </span>
              }
              description={
                pkg
                  ? [
                      origin(pkg),
                      !pkg.pinned && pkg.version,
                      row.kind === "package" && "No extensions",
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  : row.kind === "extension" && row.extension.builtin
                    ? "Ships with Chef and updates with it. Turn it off to stop loading it."
                    : "Extensions folder"
              }
            >
              <RowMenu
                name={name}
                pkg={pkg}
                location={
                  row.kind === "extension" ? row.extension.path : pkg?.local ? pkg.source : null
                }
                busy={busy}
                update={() => pkg && update(pkg)}
                remove={() => pkg && remove(pkg)}
              />
              {row.kind === "extension" && (
                <Switch
                  aria-label={`Enable ${row.extension.name}`}
                  checked={row.extension.enabled}
                  disabled={running !== null}
                  onCheckedChange={(enabled) => toggle(row.extension, enabled)}
                />
              )}
            </SettingsRow>
          </li>
        );
      })}
    </ul>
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
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Extension folders" />
        }
      >
        <IconDotGrid1x3Horizontal aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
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
  );
}

function RowMenu({
  name,
  pkg,
  location,
  busy,
  update,
  remove,
}: {
  name: string;
  pkg: PiPackage | null;
  location: string | null;
  busy: boolean;
  update(): void;
  remove(): void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Actions for ${name}`} />
        }
      >
        <IconDotGrid1x3Horizontal aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {pkg?.updateAvailable && (
          <>
            <DropdownMenuItem disabled={busy} onClick={update}>
              <IconArrowUpCircle aria-hidden="true" />
              Update {packageName(pkg.source)}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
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
            <DropdownMenuItem variant="destructive" onClick={remove}>
              <IconTrashCan aria-hidden="true" />
              Remove package…
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function RemovePackageDialog({
  pkg,
  extensions,
  onClose,
  onRemoved,
}: {
  pkg: PiPackage;
  extensions: ReadonlyArray<PiExtensionEntry>;
  onClose(): void;
  onRemoved(catalog: PiExtensionCatalog): void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = packageName(pkg.source);
  const names = extensions.map((extension) => extension.name);

  const confirm = async () => {
    setPending(true);
    setError(null);

    try {
      onRemoved(await desktop.changePiPackages({ type: "remove-pi-package", source: pkg.source }));
      toast.success(`Removed ${name}`);
      onClose();
    } catch (cause) {
      setError(userMessage(cause));
      setPending(false);
    }
  };

  return (
    <AlertDialog open onOpenChange={(next) => !pending && !next && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {name}?</AlertDialogTitle>
          <AlertDialogDescription>
            {[
              names.length > 0 &&
                `Its ${names.length === 1 ? "extension" : `${names.length} extensions`}, ${listNames(names)}, stop loading. Open conversations that use them reload.`,
              pkg.local
                ? "Chef stops loading this folder; nothing in it is deleted."
                : "Chef deletes the package from its Pi folder.",
            ]
              .filter(Boolean)
              .join(" ")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <CommandError message={error} />}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            disabled={pending}
            onClick={() => void confirm()}
          >
            {pending && <Spinner data-icon="inline-start" aria-hidden />}
            Remove
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
