import { Alert, AlertAction, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { Spinner } from "@chef/ui/components/spinner";
import { IconQrCode } from "@pixilui/icons/react/qr-code";
import { IconSmartphone } from "@pixilui/icons/react/smartphone";
import type { ReactNode } from "react";

import { SettingsCard, SettingsSection } from "./SettingsLayout";

export function DevicesUnreachable({
  here,
  message,
  pending,
  onRetry,
}: {
  here: string;
  message: string;
  pending: boolean;
  onRetry(): void;
}) {
  return (
    <Alert variant="warning" data-testid="network-down">
      <AlertTitle>Devices can't reach {here}</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
      <AlertAction>
        <Button type="button" variant="outline" size="sm" disabled={pending} onClick={onRetry}>
          {pending && <Spinner data-icon="inline-start" aria-hidden />}
          Try again
        </Button>
      </AlertAction>
    </Alert>
  );
}

export function DevicesLoading() {
  return (
    <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
      <Spinner aria-hidden />
      Loading devices…
    </div>
  );
}

export function NoDevices() {
  return (
    <div className="rounded-lg border border-dashed">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <IconSmartphone aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>No devices yet</EmptyTitle>
          <EmptyDescription>
            Pair your phone to follow and direct missions from it.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    </div>
  );
}

export function DeviceList({ children }: { children: ReactNode }) {
  return <SettingsCard render={<ul aria-label="Paired devices" />}>{children}</SettingsCard>;
}

export function DevicesSectionView({
  here,
  onPair,
  dialog,
  children,
}: {
  here: string;
  onPair?(): void;
  dialog?: ReactNode;
  children: ReactNode;
}) {
  return (
    <SettingsSection
      title="Devices"
      description={`Phones and computers that can use Chef on ${here}.`}
      action={
        onPair && (
          <Button type="button" variant="outline" onClick={onPair}>
            <IconQrCode data-icon="inline-start" aria-hidden="true" />
            Pair a device
          </Button>
        )
      }
    >
      {onPair ? <div className="flex flex-col gap-3">{children}</div> : children}
      {dialog}
    </SettingsSection>
  );
}
