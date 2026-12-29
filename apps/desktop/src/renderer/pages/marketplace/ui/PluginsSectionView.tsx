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
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconAi } from "@pixilui/icons/react/ai";
import { IconArrowUpCircle } from "@pixilui/icons/react/arrow-up-circle";
import { IconClipboard } from "@pixilui/icons/react/clipboard";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconFolderOpen } from "@pixilui/icons/react/folder-open";
import { IconInspect } from "@pixilui/icons/react/inspect";
import { IconMore } from "@pixilui/icons/react/more";
import { IconReorder } from "@pixilui/icons/react/reorder";
import { IconSearchCode } from "@pixilui/icons/react/search-code";
import { IconSettings } from "@pixilui/icons/react/settings";
import { Link } from "@tanstack/react-router";
import type { ReactElement, ReactNode } from "react";

import { pluginIcon } from "../config/icons";
import { EntryIcon, EntryRow, NothingInstalled, UpdateNotice } from "./MarketplaceLayout";

export function AddPluginButtons({ onAdd, onCreate }: { onAdd(): void; onCreate(): void }) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" onClick={onAdd}>
        <IconAdd data-icon="inline-start" aria-hidden="true" />
        Add plug-in
      </Button>
      <Button type="button" onClick={onCreate}>
        <IconAi data-icon="inline-start" aria-hidden="true" />
        Create a plug-in
      </Button>
    </div>
  );
}

export function OtherPluginsHint() {
  return (
    <p className="text-sm text-muted-foreground">
      Looking for something else? Add any Chef plug-in or Pi package from npm, Git or a folder with
      Add plug-in.
    </p>
  );
}

export function PluginUpdatesNotice({
  names,
  several,
  updating,
  onUpdate,
}: {
  names: string;
  several: boolean;
  updating: boolean;
  onUpdate(): void;
}) {
  return (
    <UpdateNotice
      title={`Updates for ${names}`}
      action={
        <Button type="button" variant="outline" size="sm" disabled={updating} onClick={onUpdate}>
          {updating && <Spinner data-icon="inline-start" aria-hidden />}
          {updating ? "Updating…" : several ? "Update all" : "Update"}
        </Button>
      }
    >
      Updating reloads the open conversations that use them.
    </UpdateNotice>
  );
}

export function NoPluginsAdded({ actions }: { actions: ReactNode }) {
  return (
    <div>
      <div className="mb-2 flex justify-end gap-1">{actions}</div>
      <NothingInstalled>
        No plug-ins yet. Install one from Browse, create one with an agent, or add your own.
      </NothingInstalled>
    </div>
  );
}

export function PluginListActions({
  checkable,
  checking,
  checked,
  onCheck,
  onRefresh,
  children,
}: {
  checkable: boolean;
  checking: boolean;
  checked: string | undefined;
  onCheck(): void;
  onRefresh(): void;
  children: ReactNode;
}) {
  return (
    <>
      {checkable && (
        <Button type="button" variant="ghost" size="sm" disabled={checking} onClick={onCheck}>
          {checking && <Spinner data-icon="inline-start" aria-hidden />}
          {checking
            ? "Checking…"
            : checked === undefined
              ? "Check for updates"
              : `Checked ${checked} · Check now`}
        </Button>
      )}
      <Button type="button" variant="ghost" size="sm" onClick={onRefresh}>
        Refresh
      </Button>
      {children}
    </>
  );
}

export function PinnedBadgeView({ version }: { version: string | null }) {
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

export function InstalledPluginView({
  slug,
  name,
  example,
  local,
  outdated,
  pinned,
  description,
  children,
}: {
  slug: string | undefined;
  name: string;
  example: boolean;
  local: boolean;
  outdated: boolean;
  pinned?: ReactNode;
  description: ReactNode;
  children: ReactNode;
}) {
  return (
    <EntryRow
      layout="list"
      media={<EntryIcon icon={pluginIcon(slug)} />}
      name={name}
      badges={
        <>
          {example && <Badge variant="outline">Example</Badge>}
          {local && <Badge variant="outline">Local</Badge>}
          {outdated && <Badge variant="secondary">Update available</Badge>}
          {pinned}
        </>
      }
      description={description}
      link={
        slug === undefined
          ? undefined
          : (label, className) => (
              <Link to="/marketplace/plugins/$slug" params={{ slug }} className={className}>
                {label}
              </Link>
            )
      }
    >
      {children}
    </EntryRow>
  );
}

export function NewPartsButtonView({
  name,
  busy,
  onTurnOn,
}: {
  name: string;
  busy: boolean;
  onTurnOn(): void;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={busy}
      aria-label={`Turn on the new part of ${name}`}
      onClick={onTurnOn}
    >
      Turn on new part
    </Button>
  );
}

export function FoldersMenuView({
  onInspect,
  onReorder,
  onShowExtensions,
  onShowSettings,
}: {
  onInspect(): void;
  onReorder?(): void;
  onShowExtensions(): void;
  onShowSettings(): void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button type="button" variant="ghost" size="icon-sm" aria-label="More plug-in actions" />
        }
      >
        <IconMore aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuItem onClick={onInspect}>
          <IconInspect aria-hidden="true" />
          Inspect interface
        </DropdownMenuItem>
        {onReorder && (
          <DropdownMenuItem onClick={onReorder}>
            <IconReorder aria-hidden="true" />
            Change order…
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onShowExtensions}>
          <IconFolderOpen aria-hidden="true" />
          Show extensions folder
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onShowSettings}>
          <IconFolderOpen aria-hidden="true" />
          Show Pi settings folder
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function PluginMenuView({
  name,
  packageName,
  folderLabel,
  busy,
  settingsLink,
  onUpdate,
  onShowChanges,
  onShowFolder,
  onCopySource,
  onRemove,
}: {
  name: string;
  packageName: string | undefined;
  folderLabel: string;
  busy: boolean;
  settingsLink?: ReactElement;
  onUpdate?(): void;
  onShowChanges?(): void;
  onShowFolder?(): void;
  onCopySource?(): void;
  onRemove?(): void;
}) {
  return (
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
        {onUpdate && (
          <>
            <DropdownMenuItem disabled={busy} onClick={onUpdate}>
              <IconArrowUpCircle aria-hidden="true" />
              Update {packageName}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        {settingsLink && (
          <DropdownMenuItem render={settingsLink}>
            <IconSettings aria-hidden="true" />
            Settings
          </DropdownMenuItem>
        )}
        {onShowChanges && (
          <DropdownMenuItem onClick={onShowChanges}>
            <IconSearchCode aria-hidden="true" />
            Show what it changes
          </DropdownMenuItem>
        )}
        {onShowFolder && (
          <DropdownMenuItem onClick={onShowFolder}>
            <IconFolderOpen aria-hidden="true" />
            {folderLabel}
          </DropdownMenuItem>
        )}
        {onCopySource && (
          <DropdownMenuItem onClick={onCopySource}>
            <IconClipboard aria-hidden="true" />
            Copy source
          </DropdownMenuItem>
        )}
        {onRemove && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={onRemove}>
              <IconDelete aria-hidden="true" />
              Remove…
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
