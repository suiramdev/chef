import { Button } from "@chef/ui/components/button";
import { Skeleton } from "@chef/ui/components/skeleton";
import { IconCheck } from "@pixilui/icons/react/check";
import { IconKey } from "@pixilui/icons/react/key";
import { IconLock } from "@pixilui/icons/react/lock";
import { IconSearch } from "@pixilui/icons/react/search";
import { IconTerminal } from "@pixilui/icons/react/terminal";
import type { ReactNode } from "react";

import { SettingsCard, SettingsRow } from "../../../shared/ui/settings-card";
import { SetupHintView } from "./SetupPageView";

export function ProviderListView({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col gap-4">
      <SettingsCard>{children}</SettingsCard>
      <SetupHintView icon={<IconLock aria-hidden="true" />}>
        Sign-ins and keys stay on this computer.
      </SetupHintView>
    </div>
  );
}

export function ProvidersLoadingView() {
  return (
    <div role="group" aria-busy="true" aria-label="Looking for coding agents">
      <SettingsCard>
        <SettingsRow title={<Skeleton className="h-4 w-24" />} />
        <SettingsRow title={<Skeleton className="h-4 w-32" />} />
        <SettingsRow title={<Skeleton className="h-4 w-20" />} />
      </SettingsCard>
    </div>
  );
}

export function ConnectedView() {
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-caption text-muted-foreground [&>svg]:size-3.5 [&>svg]:text-success">
      <IconCheck aria-hidden="true" />
      Connected
    </span>
  );
}

export function ProviderRowView({
  icon,
  name,
  description,
  action,
  error,
  children,
}: {
  icon: ReactNode;
  name: string;
  description: string;
  action?: ReactNode;
  error?: string;
  children?: ReactNode;
}) {
  return (
    <div>
      <div className="flex min-h-14 items-center gap-3 px-4 py-3">
        {icon}
        <div className="min-w-0 flex-1">
          <p className="text-body weight-semibold">{name}</p>
          <p className="text-caption text-muted-foreground">{description}</p>
        </div>
        {action}
      </div>
      {error && (
        <p role="alert" className="px-4 pb-3 text-body break-words text-destructive">
          {error}
        </p>
      )}
      {children && <div className="px-4 pb-4">{children}</div>}
    </div>
  );
}

export function ApiKeyRowView({ disabled, onAdd }: { disabled: boolean; onAdd(): void }) {
  return (
    <SettingsRow
      icon={<IconKey />}
      title="Use an API key"
      description="Billed per use, instead of a plan"
    >
      <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={onAdd}>
        Add key
      </Button>
    </SettingsRow>
  );
}

export function MoreAgentsRowView({ count, onShow }: { count: number; onShow(): void }) {
  return (
    <SettingsRow
      icon={<IconTerminal />}
      title="Use another agent?"
      description={`Chef also runs ${count} others`}
    >
      <Button type="button" size="sm" variant="outline" onClick={onShow}>
        Show all
      </Button>
    </SettingsRow>
  );
}

export function CheckAgainRowView({ loading, onCheck }: { loading: boolean; onCheck(): void }) {
  return (
    <SettingsRow
      icon={<IconSearch />}
      title="Just installed one?"
      description="It can take half a minute to show up here"
    >
      <Button type="button" size="sm" variant="outline" loading={loading} onClick={onCheck}>
        Check again
      </Button>
    </SettingsRow>
  );
}
