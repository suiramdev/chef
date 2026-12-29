import { listedMissions } from "@chef/client-runtime/listed-missions";

import { askNotificationAccess } from "../../model/notifications";
import {
  overlayDomains,
  type PairedEnvironment,
  type PairingPreview,
  reachTimeoutSeconds,
} from "../../model/pairing";
import type { PairingFailure } from "../../model/pairing-failure";
import {
  displayAddress,
  hostAndPort,
  networkLabel,
  networkOf,
  overlayName,
  platformLabel,
} from "../../model/pairing-input";
import { setPreferences, usePreferences } from "../../model/preferences";
import { useEnvironment } from "../../model/use-environments";
import { ConfirmStepView, FailureStepView, SuccessStepView } from "./steps-view";

export { AccessRows, Heading, StepScreen } from "./steps-view";

export function ConfirmStep({
  preview,
  deviceName,
  onDeviceName,
  busy,
  onBack,
  onPair,
}: {
  readonly preview: PairingPreview;
  readonly deviceName: string;
  readonly onDeviceName: (name: string) => void;
  readonly busy: boolean;
  readonly onBack: () => void;
  readonly onPair: () => void;
}) {
  const { machine } = preview;

  return (
    <ConfirmStepView
      machineName={machine.name}
      platform={platformLabel(machine.platform)}
      address={displayAddress(preview.url)}
      network={networkLabel(preview.network)}
      scopes={preview.scopes}
      registersDevice={preview.registersDevice}
      deviceName={deviceName}
      onDeviceName={onDeviceName}
      busy={busy}
      onBack={onBack}
      onPair={onPair}
    />
  );
}

export function SuccessStep({
  paired,
  onOpenMissions,
  onAddAnother,
}: {
  readonly paired: PairedEnvironment;
  readonly onOpenMissions: () => void;
  readonly onAddAnother: () => void;
}) {
  const environment = useEnvironment(paired.key);
  const { notifyApprovals } = usePreferences();
  const missions = environment?.snapshot ? listedMissions(environment.snapshot).length : null;

  return (
    <SuccessStepView
      machineName={paired.machine.name}
      missions={missions}
      connected={environment?.state === "connected"}
      notifyApprovals={notifyApprovals}
      onNotifyApprovals={(notify) => setPreferences({ notifyApprovals: notify })}
      onOpenMissions={() => {
        onOpenMissions();

        if (notifyApprovals) void askNotificationAccess().catch(() => undefined);
      }}
      onAddAnother={onAddAnother}
    />
  );
}

export function FailureStep({
  failure,
  busy,
  onBack,
  onRetry,
  onEdit,
  onScanAgain,
}: {
  readonly failure: Exclude<PairingFailure, { kind: "unsafe-address" }>;
  readonly busy: boolean;
  readonly onBack: () => void;
  readonly onRetry: () => void;
  readonly onEdit: () => void;
  readonly onScanAgain: () => void;
}) {
  const actions = { busy, onBack, onRetry, onEdit, onScanAgain };

  if (failure.kind === "unreachable") {
    const { host, port } = hostAndPort(failure.target.url);
    const network = networkOf(failure.target.url, overlayDomains);

    return (
      <FailureStepView
        kind="unreachable"
        host={host}
        port={port}
        timedOutAfter={failure.timedOut ? reachTimeoutSeconds : undefined}
        overlay={network.startsWith("overlay") ? overlayName(network) : null}
        {...actions}
      />
    );
  }

  if (failure.kind === "code-unusable")
    return <FailureStepView kind="code-unusable" machineName={failure.machineName} {...actions} />;

  if (failure.kind === "refused")
    return (
      <FailureStepView kind="refused" host={hostAndPort(failure.target.url).host} {...actions} />
    );

  return (
    <FailureStepView
      kind={failure.kind === "incompatible" ? "incompatible" : "failed"}
      detail={failure.detail}
      {...actions}
    />
  );
}
