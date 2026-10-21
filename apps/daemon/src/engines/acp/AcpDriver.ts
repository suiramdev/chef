import type { Implementation } from "@agentclientprotocol/sdk";
import { Duration, Effect } from "effect";

import { EngineUnavailable, type EngineCapabilities, type EngineDriver } from "../Engine";
import { makeEngineProcessGroup } from "../EngineProcess";
import { acpCapabilities } from "./AcpCapabilities";
import { connectAgent, initialize } from "./AcpConnection";
import { acpPresets, type AcpPreset } from "./AcpPresets";
import { openAcpSession } from "./AcpSession";

export interface AcpDetectInput {
  readonly executable?: string;
  readonly environment: Readonly<Record<string, string | undefined>>;
  readonly launchArguments?: readonly string[];
  readonly timeout?: Duration.Duration;
}

export interface AcpInstallation {
  readonly executable: string;
  readonly agent: Implementation | null;
  readonly capabilities: EngineCapabilities;
}

export interface AcpDriver extends EngineDriver {
  readonly preset: AcpPreset;
  readonly detect: (input: AcpDetectInput) => Effect.Effect<AcpInstallation, EngineUnavailable>;
}

const detectTimeout = Duration.seconds(15);

// SAFETY: a binary on PATH proves nothing; the agent must answer `initialize` with Chef's ACP version before Chef treats it as installed.
const detect =
  (preset: AcpPreset) =>
  (input: AcpDetectInput): Effect.Effect<AcpInstallation, EngineUnavailable> => {
    const executable = input.executable ?? preset.command;

    return Effect.scoped(
      Effect.gen(function* () {
        const processes = yield* makeEngineProcessGroup;
        const agent = connectAgent(
          processes,
          preset,
          {
            command: executable,
            args: [...preset.args, ...(input.launchArguments ?? [])],
            environment: input.environment,
          },
          {
            update: () => undefined,
            permission: () => Promise.reject(new Error("Not in a session.")),
          },
        );

        yield* Effect.addFinalizer(() => Effect.sync(() => agent.connection.close()));

        const handshake = yield* initialize(agent, input.timeout ?? detectTimeout).pipe(
          Effect.mapError((error) => new EngineUnavailable({ message: error.message })),
        );

        return {
          executable,
          agent: handshake.agentInfo ?? null,
          capabilities: acpCapabilities(handshake.agentCapabilities),
        };
      }),
    );
  };

export const acpDriver = (preset: AcpPreset): AcpDriver => ({
  kind: preset.id,
  displayName: preset.displayName,
  capabilities: acpCapabilities(),
  preset,
  detect: detect(preset),
  openSession: openAcpSession(preset),
});

export const ompDriver = acpDriver(acpPresets.omp);

export const opencodeAcpDriver = acpDriver(acpPresets["opencode-acp"]);
