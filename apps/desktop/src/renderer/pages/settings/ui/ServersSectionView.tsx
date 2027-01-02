import { Button } from "@chef/ui/components/button";
import { IconAdd } from "@pixilui/icons/react/add";
import type { ReactNode } from "react";

import { SettingsCard, SettingsRowSkeleton, SettingsSection } from "./SettingsLayout";

export function ServersLoading() {
  return (
    <div role="status">
      <span className="sr-only">Loading servers…</span>
      <SettingsCard aria-hidden="true">
        <SettingsRowSkeleton />
        <SettingsRowSkeleton />
      </SettingsCard>
    </div>
  );
}

export function ServerList({ children }: { children: ReactNode }) {
  return <SettingsCard render={<ul aria-label="Servers" />}>{children}</SettingsCard>;
}

export function ServersSectionView({
  onAdd,
  dialog,
  children,
}: {
  onAdd(): void;
  dialog?: ReactNode;
  children: ReactNode;
}) {
  return (
    <SettingsSection
      title="Servers"
      description="Computers Chef works on. A mission stays on the server it started on."
      action={
        <Button type="button" variant="outline" onClick={onAdd}>
          <IconAdd data-icon="inline-start" aria-hidden="true" />
          Add server
        </Button>
      }
    >
      {children}
      {dialog}
    </SettingsSection>
  );
}
