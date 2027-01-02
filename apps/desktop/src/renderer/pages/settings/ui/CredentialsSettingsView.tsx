import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { Tooltip, TooltipContent, TooltipTrigger, WithTooltip } from "@chef/ui/components/tooltip";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconKey } from "@pixilui/icons/react/key";
import type { ReactNode } from "react";

import { SettingsCard, SettingsPage, SettingsRow } from "./SettingsLayout";

function AddCredentialButton({ onAdd }: { onAdd(): void }) {
  return (
    <Button type="button" size="sm" onClick={onAdd}>
      <IconAdd aria-hidden="true" />
      Add credential
    </Button>
  );
}

export function CredentialHoldersView({ text, names }: { text: string; names: string | null }) {
  if (names === null)
    return <span className="shrink-0 text-caption text-muted-foreground">{text}</span>;

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            tabIndex={0}
            className="shrink-0 rounded-control text-caption text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          />
        }
      >
        {text}
        <span className="sr-only">: {names}</span>
      </TooltipTrigger>
      <TooltipContent>{names}</TooltipContent>
    </Tooltip>
  );
}

export function CredentialRow({
  label,
  name,
  holders,
  onEdit,
  onDelete,
}: {
  label: string;
  name: string;
  holders: ReactNode;
  onEdit(): void;
  onDelete(): void;
}) {
  return (
    <li>
      <SettingsRow
        icon={<IconKey />}
        title={label}
        description={<code className="font-mono">{name}</code>}
      >
        {holders}
        <WithTooltip label={`Edit ${label}`}>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Edit ${label}`}
            onClick={onEdit}
          >
            <IconEdit aria-hidden="true" />
          </Button>
        </WithTooltip>
        <WithTooltip label={`Delete ${label}`}>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Delete ${label}`}
            onClick={onDelete}
          >
            <IconDelete aria-hidden="true" />
          </Button>
        </WithTooltip>
      </SettingsRow>
    </li>
  );
}

export function CredentialListView({ label, children }: { label: string; children: ReactNode }) {
  return <SettingsCard render={<ul aria-label={label} />}>{children}</SettingsCard>;
}

export function NoCredentials({ onAdd }: { onAdd(): void }) {
  return (
    <div className="rounded-control border border-dashed">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <IconKey />
          </EmptyMedia>
          <EmptyTitle>No credentials yet</EmptyTitle>
          <EmptyDescription>
            Add a key or a password for your agents, or wait: they ask you when they need one.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <AddCredentialButton onAdd={onAdd} />
        </EmptyContent>
      </Empty>
    </div>
  );
}

export function CredentialsSettingsView({
  onAdd,
  dialogs,
  children,
}: {
  onAdd?(): void;
  dialogs?: ReactNode;
  children: ReactNode;
}) {
  return (
    <SettingsPage
      title="Credentials"
      description="Keys and passwords your agents can use. Encrypted, and never shown again."
      actions={onAdd && <AddCredentialButton onAdd={onAdd} />}
    >
      {children}
      {dialogs}
    </SettingsPage>
  );
}
