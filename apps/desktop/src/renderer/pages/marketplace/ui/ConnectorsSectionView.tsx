import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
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
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@chef/ui/components/field";
import { Separator } from "@chef/ui/components/separator";
import { Switch } from "@chef/ui/components/switch";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";
import { IconConnector } from "@pixilui/icons/react/connector";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconMore } from "@pixilui/icons/react/more";
import { Link } from "@tanstack/react-router";
import { useId, type ReactNode } from "react";

import { CommandError } from "../../../shared/ui/command-error";
import { ConnectorIcon, EntryRow, EntrySection, EntrySwitch } from "./MarketplaceLayout";

export function AddConnectorButton({ disabled, onAdd }: { disabled: boolean; onAdd(): void }) {
  return (
    <Button type="button" disabled={disabled} onClick={onAdd}>
      <IconAdd data-icon="inline-start" aria-hidden="true" />
      Add custom
    </Button>
  );
}

export function ConnectorCategory({
  label,
  count,
  children,
}: {
  label: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-6">
      <Separator />
      <EntrySection title={label} count={count}>
        {children}
      </EntrySection>
    </div>
  );
}

export function AutomaticUpdatesView({
  automatic,
  disabled,
  onChange,
}: {
  automatic: boolean;
  disabled: boolean;
  onChange(automatic: boolean): void;
}) {
  const id = useId();

  return (
    <Field orientation="horizontal">
      <FieldContent>
        <FieldLabel htmlFor={id}>Update connectors automatically</FieldLabel>
        <FieldDescription id={`${id}-description`}>
          Chef checks for fixes every few hours. It asks you before a connector moves to another
          host or changes how you sign in, and never changes one you edited or added yourself.
        </FieldDescription>
      </FieldContent>
      <Switch
        id={id}
        aria-describedby={`${id}-description`}
        checked={automatic}
        disabled={disabled}
        onCheckedChange={(next) => onChange(next)}
      />
    </Field>
  );
}

export function NoConnectors() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="stack">
          <IconConnector />
        </EmptyMedia>
        <EmptyTitle>No connectors yet</EmptyTitle>
        <EmptyDescription>
          Connect one from Browse, or add your own MCP server with Add custom.
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

export function ConnectorsOutOfDate() {
  return (
    <p role="status" className="text-body text-muted-foreground">
      Connector status may be out of date until Chef reconnects.
    </p>
  );
}

export function ConnectorStatusButton({
  quiet = false,
  disabled,
  onClick,
  children,
}: {
  quiet?: boolean;
  disabled: boolean;
  onClick(): void;
  children: string;
}) {
  return (
    <Button
      type="button"
      variant={quiet ? "ghost" : "outline"}
      size="xs"
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

export function OpenSignInPage({ url }: { url: string }) {
  return (
    <Button
      variant="outline"
      size="xs"
      nativeButton={false}
      render={<a href={url} target="_blank" rel="noreferrer" />}
    >
      Open sign-in page
      <IconArrowUpRight data-icon="inline-end" aria-hidden="true" />
    </Button>
  );
}

export function ConnectorStatusView({
  text,
  failed = false,
  detail,
  children,
}: {
  text: string;
  failed?: boolean;
  detail?: string;
  children?: ReactNode;
}) {
  return (
    <>
      <span className="flex flex-wrap items-center gap-2">
        <span aria-live="polite" className={failed ? "text-destructive" : undefined}>
          {text}
        </span>
        {children}
      </span>
      {detail && <span className="mt-1 block break-words">{detail}</span>}
    </>
  );
}

export function ConnectorMenuView({
  name,
  offline,
  pending,
  busy,
  checkable,
  canSignIn,
  onEdit,
  onCheck,
  onSignIn,
  onSignOut,
  onRemove,
}: {
  name: string;
  offline: boolean;
  pending: boolean;
  busy: boolean;
  checkable: boolean;
  canSignIn: boolean;
  onEdit(): void;
  onCheck(): void;
  onSignIn?(): void;
  onSignOut?(): void;
  onRemove(): void;
}) {
  return (
    <DropdownMenu>
      <WithTooltip label={`More actions for ${name}`}>
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={offline}
              loading={pending}
              aria-label={`More actions for ${name}`}
            />
          }
        >
          <IconMore aria-hidden="true" />
        </DropdownMenuTrigger>
      </WithTooltip>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuItem disabled={busy} onClick={onEdit}>
          Edit…
        </DropdownMenuItem>
        <DropdownMenuItem disabled={busy || !checkable} onClick={onCheck}>
          Check connection
        </DropdownMenuItem>
        {onSignOut ? (
          <DropdownMenuItem disabled={busy} onClick={onSignOut}>
            Sign out
          </DropdownMenuItem>
        ) : (
          onSignIn && (
            <DropdownMenuItem disabled={busy || !canSignIn} onClick={onSignIn}>
              Sign in
            </DropdownMenuItem>
          )
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" disabled={busy} onClick={onRemove}>
          <IconDelete aria-hidden="true" />
          Remove…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function ConnectorRowView({
  slug,
  logo,
  name,
  transport,
  review,
  description,
  status,
  enabled,
  busy,
  onToggle,
  children,
}: {
  slug: string | undefined;
  logo: string | undefined;
  name: string;
  transport: "stdio" | "http";
  review: boolean;
  description: string;
  status: ReactNode;
  enabled: boolean;
  busy: boolean;
  onToggle(enabled: boolean): void;
  children: ReactNode;
}) {
  return (
    <EntryRow
      layout="list"
      media={<ConnectorIcon logo={logo} />}
      name={name}
      badges={
        <>
          <Badge variant="outline">{transport === "stdio" ? "stdio" : "HTTP"}</Badge>
          {review && <Badge variant="secondary">Update to review</Badge>}
        </>
      }
      description={description}
      link={
        slug === undefined
          ? undefined
          : (label, className) => (
              <Link to="/marketplace/connectors/$slug" params={{ slug }} className={className}>
                {label}
              </Link>
            )
      }
      details={status}
    >
      <EntrySwitch name={name} enabled={enabled} busy={busy} onToggle={onToggle} />
      {children}
    </EntryRow>
  );
}

export function RemoveConnectorDialogView({
  name,
  pending,
  error,
  open,
  onOpenChange,
  onRemove,
}: {
  name: string;
  pending: boolean;
  error: string | undefined;
  open: boolean;
  onOpenChange(open: boolean): void;
  onRemove(): void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogMedia>
            <IconDelete />
          </AlertDialogMedia>
          <AlertDialogTitle>Remove “{name}”?</AlertDialogTitle>
          <AlertDialogDescription>
            Agents can no longer use its tools. Its saved values and sign-in are deleted.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <CommandError message={error} />}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button type="button" variant="destructive" loading={pending} onClick={onRemove}>
            Remove
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
