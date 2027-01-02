import { plural } from "@chef/client-runtime/plural";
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
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconArrowUp } from "@pixilui/icons/react/arrow-up";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconMore } from "@pixilui/icons/react/more";
import { IconPause } from "@pixilui/icons/react/pause";
import { IconPlay } from "@pixilui/icons/react/play";
import { IconRegenerate } from "@pixilui/icons/react/regenerate";
import type { ReactNode } from "react";

import { ProviderMark } from "../../../shared/ui/provider-logo";
import { SettingsCard, SettingsSection } from "./SettingsLayout";

export function ProviderAccountsView({
  updated,
  refreshing,
  onRefresh,
  dialogs,
  children,
}: {
  updated: string | null;
  refreshing: boolean;
  onRefresh(): void;
  dialogs?: ReactNode;
  children: ReactNode;
}) {
  return (
    <SettingsSection
      title="Accounts"
      description="Used from top to bottom. Chef returns to the first one when its quota resets."
      action={
        <div className="flex shrink-0 items-center gap-1 text-caption text-muted-foreground">
          {updated && <span>{updated}</span>}
          <WithTooltip label="Refresh usage">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="Refresh usage"
              aria-busy={refreshing}
              disabled={refreshing}
              onClick={onRefresh}
            >
              <IconRegenerate aria-hidden="true" />
            </Button>
          </WithTooltip>
        </div>
      }
    >
      <SettingsCard>{children}</SettingsCard>
      {dialogs}
    </SettingsSection>
  );
}

export function ProviderGroup({
  providerId,
  name,
  accounts,
  source,
  usage,
  onAdd,
  children,
}: {
  providerId: string;
  name: string;
  accounts: number;
  source: string;
  usage?: ReactNode;
  onAdd?(): void;
  children?: ReactNode;
}) {
  return (
    <section aria-label={name} className="divide-y">
      <header className="flex h-10 items-center gap-2 bg-muted/40 ps-3 pe-3">
        <ProviderMark providerId={providerId} name={name} />
        <h3 className="text-caption weight-semibold">{name}</h3>
        <span className="flex-1 text-caption text-muted-foreground">
          {accounts > 0 ? plural(accounts, "account") : "Set outside Chef"}
        </span>
        {onAdd && (
          <WithTooltip label={`Add another ${name} account`}>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`Add another ${name} account`}
              onClick={onAdd}
            >
              <IconAdd aria-hidden="true" />
            </Button>
          </WithTooltip>
        )}
      </header>
      {accounts === 0 ? (
        <div className="flex flex-col gap-3 px-4 py-3">
          <p className="text-caption text-muted-foreground">
            {source}.{onAdd && " An account you add here is used instead."}
          </p>
          {usage && <div className="flex flex-wrap gap-x-5 gap-y-2">{usage}</div>}
        </div>
      ) : (
        children
      )}
    </section>
  );
}

export function RemoveAccountDialog({
  open,
  name,
  apiKey,
  pending,
  onClose,
  onRemove,
}: {
  open: boolean;
  name: string | undefined;
  apiKey: boolean;
  pending: boolean;
  onClose(): void;
  onRemove(): void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && !pending && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Chef forgets its {apiKey ? "API key" : "sign-in"} and stops using it. The account itself
            isn't affected.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button variant="destructive" loading={pending} onClick={onRemove}>
            Remove account
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function AccountRowView({
  handle,
  position,
  name,
  detail,
  status,
  inUse,
  paused,
  signedOut,
  apiKey,
  usage,
  onSignIn,
  onUseFirst,
  onRename,
  onPause,
  onRemove,
}: {
  handle: ReactNode;
  position: number;
  name: string;
  detail: string;
  status: string | null;
  inUse: boolean;
  paused: boolean;
  signedOut: boolean;
  apiKey: boolean;
  usage: ReactNode;
  onSignIn(): void;
  onUseFirst: (() => void) | undefined;
  onRename(): void;
  onPause(): void;
  onRemove(): void;
}) {
  return (
    <div className="@container">
      <div className="flex min-h-15 flex-wrap items-center gap-x-2.5 gap-y-2 py-2.5 ps-2 pe-3">
        {handle}
        <span className="w-3 shrink-0 text-center text-caption text-muted-foreground tabular-nums">
          {position}
        </span>
        <div className={`min-w-0 flex-1 ${paused ? "opacity-60" : ""}`}>
          <div className="flex items-center gap-2 text-body weight-semibold">
            <span className="truncate">{name}</span>
            {inUse ? (
              <Badge variant="solid" color="accent">
                In use
              </Badge>
            ) : (
              status !== null && <Badge variant="secondary">{status}</Badge>
            )}
          </div>
          <p className="mt-0.5 truncate text-caption text-muted-foreground">{detail}</p>
        </div>
        <div className="order-last flex w-full flex-wrap items-center gap-x-5 gap-y-2 ps-11 text-caption text-muted-foreground @xl:order-none @xl:w-67 @xl:ps-0">
          {signedOut ? (
            <Button type="button" variant="outline" size="sm" onClick={onSignIn}>
              {apiKey ? "Enter a new key" : "Sign in again"}
            </Button>
          ) : paused ? (
            "Not used until you resume it."
          ) : (
            usage
          )}
        </div>
        <DropdownMenu>
          <WithTooltip label={`More actions for ${name}`}>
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
          </WithTooltip>
          <DropdownMenuContent align="end">
            {onUseFirst && (
              <DropdownMenuItem onClick={onUseFirst}>
                <IconArrowUp aria-hidden="true" />
                Use first
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={onRename}>
              <IconEdit aria-hidden="true" />
              Rename
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onPause}>
              {paused ? <IconPlay aria-hidden="true" /> : <IconPause aria-hidden="true" />}
              {paused ? "Resume" : "Pause"}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={onRemove}>
              <IconDelete aria-hidden="true" />
              Remove account
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
