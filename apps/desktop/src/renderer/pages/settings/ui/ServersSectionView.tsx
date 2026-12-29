import { Button } from "@chef/ui/components/button";
import { Spinner } from "@chef/ui/components/spinner";
import { IconAdd } from "@pixilui/icons/react/add";
import type { ReactNode } from "react";

import { SettingsCard, SettingsSection } from "./SettingsLayout";

export function ServersLoading() {
  return (
    <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
      <Spinner aria-hidden />
      Loading servers…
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
