import type { Effect } from "effect";

import type { EngineDriver, EngineProtocolError, EngineUnavailable } from "../Engine";
import { piCapabilities } from "./PiCapabilities";
import {
  detectPi,
  piAuthStatus,
  piModelList,
  type PiAuthStatus,
  type PiInstallation,
  type PiModel,
  type PiProbeInput,
} from "./PiProbe";
import { openPiSession } from "./PiSession";

export interface PiDriver extends EngineDriver {
  readonly detect: (input: PiProbeInput) => Effect.Effect<PiInstallation, EngineUnavailable>;
  readonly authStatus: (
    installation: PiInstallation,
    input: PiProbeInput,
  ) => Effect.Effect<PiAuthStatus>;
  readonly models: (
    installation: PiInstallation,
    input: PiProbeInput,
  ) => Effect.Effect<ReadonlyArray<PiModel>, EngineProtocolError>;
}

export const piDriver: PiDriver = {
  kind: "pi",
  displayName: "Pi",
  capabilities: piCapabilities,
  openSession: openPiSession,
  detect: detectPi,
  authStatus: piAuthStatus,
  models: piModelList,
};
