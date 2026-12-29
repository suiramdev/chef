import type { CommandScope } from "@chef/protocol";

import {
  accessSummary,
  countdown,
  type PairingStarted,
  type PairingState,
  pairingRequirement,
  reachedAddress,
  type RemoteListener,
} from "../model/devices";
import { CopyLinkButton } from "./device-parts";
import { AccessSelect } from "./PairingAccess";
import { PairingCodeView } from "./PairingCodeView";

function lifetimeMinutes({ offer }: PairingStarted): number {
  return Math.max(
    1,
    Math.round((Date.parse(offer.expiresAt) - Date.parse(offer.createdAt)) / 60_000),
  );
}

export function PairingCode({
  title,
  changing,
  state,
  now,
  listener,
  here,
  optionsOpen,
  onOptionsOpenChange,
  onAccess,
  onCustomize,
  onNewCode,
}: {
  title: string;
  changing: boolean;
  state: PairingState;
  now: number;
  listener: RemoteListener;
  here: string;
  optionsOpen: boolean;
  onOptionsOpenChange(open: boolean): void;
  onAccess(scopes: ReadonlyArray<CommandScope>): void;
  onCustomize(): void;
  onNewCode(): void;
}) {
  const { access, step } = state;
  const started = step.stage === "offer" ? step.started : null;

  return (
    <PairingCodeView
      title={title}
      changing={changing}
      stage={step.stage === "idle" || step.stage === "connected" ? "creating" : step.stage}
      requirement={pairingRequirement(listener, here)}
      failure={step.stage === "failed" ? step.message : ""}
      link={step.stage === "offer" || step.stage === "expired" ? step.started.link : null}
      shortCode={started?.shortCode ?? ""}
      address={reachedAddress(listener)}
      minutes={step.stage === "expired" ? lifetimeMinutes(step.started) : 0}
      timeLeft={started ? countdown(started.offer, now).label : ""}
      access={
        <AccessSelect scopes={access} here={here} onChoose={onAccess} onCustomize={onCustomize} />
      }
      accessLabel={accessSummary(access)}
      copyLink={<CopyLinkButton key={started?.offer.id} link={started?.link ?? null} />}
      optionsOpen={optionsOpen}
      onOptionsOpenChange={onOptionsOpenChange}
      onNewCode={onNewCode}
    />
  );
}
