import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { methods, RequestError } from "@agentclientprotocol/sdk";
import type { AgentAccount, AgentAccountStatus } from "@chef/domain";
import { Duration, Effect, Match, Result, type Scope } from "effect";

import { attempt, runPromise } from "../../errors";
import {
  EngineUnavailable,
  type EngineAccounts,
  type EngineCapabilities,
  type EngineDriver,
} from "../Engine";
import { binaryProbeCache, detectExecutable, type DetectedEngine } from "../EngineDetect";
import { makeEngineProcessGroup } from "../EngineProcess";
import { connectAgent, initialize, type AcpAgent } from "./AcpConnection";
import { acpModelCatalog, type AcpModelCatalog } from "./AcpModels";
import { acpPresets, type AcpPreset } from "./AcpPresets";
import { openAcpSession } from "./AcpSession";

export interface AcpDriverOptions {
  readonly handshakeTimeout?: Duration.Duration;
  readonly sessionTimeout?: Duration.Duration;
  readonly probeReuse?: Duration.Duration;
}

// SAFETY: these hold for every ACP v1 agent. Model selection is offered because the session refuses a model when the agent publishes no model list. What depends on the handshake (session/load, image prompts) stays off here; the session checks the live handshake and refuses what the agent doesn't advertise. Options, MCP injection and structured output stay off until the adapter implements them; cost stays "none" because ACP doesn't advertise it, even though a USD cost an agent volunteers is forwarded.
const capabilities: EngineCapabilities = {
  session: {
    resume: false,
    resumeRequiresCwd: true,
    fork: false,
    rewind: false,
    list: false,
    process: "per-session",
  },
  turns: { interrupt: true, steer: false, queue: false },
  streaming: { text: true, reasoning: true, toolInput: false },
  approvals: {
    enforcement: "native",
    command: true,
    fileEdit: true,
    questions: false,
    planMode: false,
  },
  options: { modelSelection: true, effort: false, fastMode: false, autoCompactWindow: false },
  usage: { tokens: false, cost: "none", quotaWindows: false },
  tools: { mcpInjection: false, structuredOutput: false, images: false, restrictTools: false },
};

const detectTimeout = Duration.seconds(15);

const sessionTimeout = Duration.seconds(30);
// SAFETY: the provider status and the model list are read together when a picker opens; one probe per binary and environment answers both instead of starting the agent twice.
const probeReuse = Duration.seconds(10);
// SAFETY: ACP reserves -32000 for "authentication required".
const authRequiredCode = -32000;

const withAgent = <A, E>(
  preset: AcpPreset,
  executable: string,
  environment: Readonly<Record<string, string | undefined>>,
  cwd: string | undefined,
  use: (agent: AcpAgent) => Effect.Effect<A, E, Scope.Scope>,
) =>
  Effect.scoped(
    Effect.gen(function* () {
      const processes = yield* makeEngineProcessGroup;
      const agent = connectAgent(
        processes,
        preset,
        { command: executable, args: preset.args, cwd, environment },
        {
          update: () => undefined,
          permission: () => Promise.reject(new Error("Not in a session.")),
        },
      );

      yield* Effect.addFinalizer(() => Effect.sync(() => agent.connection.close()));

      return yield* use(agent);
    }),
  );

const handshake = (
  preset: AcpPreset,
  executable: string,
  environment: Readonly<Record<string, string | undefined>>,
  timeout: Duration.Duration,
) => withAgent(preset, executable, environment, undefined, (agent) => initialize(agent, timeout));

export type AcpProbe =
  | { readonly state: "ready"; readonly catalog: AcpModelCatalog | null }
  | { readonly state: "sign-in"; readonly message: string }
  | { readonly state: "failed"; readonly message: string };

const failureMessage = (cause: unknown) =>
  cause instanceof Error ? cause.message : "The agent failed.";

// SAFETY: the agent's sign-in is only proven by a session it agrees to open. The probe opens one in an empty temporary directory, never in a Repository, and stops the agent before deleting the directory.
const probeSession = (
  preset: AcpPreset,
  executable: string,
  environment: Readonly<Record<string, string | undefined>>,
  timeouts: { readonly handshake: Duration.Duration; readonly session: Duration.Duration },
): Effect.Effect<AcpProbe> =>
  Effect.scoped(
    Effect.gen(function* () {
      const cwd = yield* Effect.acquireRelease(
        attempt(() => mkdtemp(path.join(tmpdir(), "chef-acp-probe-"))),
        (directory) =>
          Effect.ignore(attempt(() => rm(directory, { recursive: true, force: true }))),
      );

      return yield* withAgent(preset, executable, environment, cwd, (agent) =>
        Effect.gen(function* () {
          yield* initialize(agent, timeouts.handshake);

          const opened = yield* attempt(() =>
            agent.connection.agent.request(methods.agent.session.new, { cwd, mcpServers: [] }),
          ).pipe(
            Effect.timeoutOrElse({
              duration: timeouts.session,
              orElse: () =>
                Effect.fail(
                  new Error(
                    `${preset.displayName} didn't open a session within ${Duration.format(timeouts.session)}.`,
                  ),
                ),
            }),
            Effect.result,
          );

          if (Result.isSuccess(opened))
            return { state: "ready", catalog: acpModelCatalog(opened.success) } as const;

          const cause = opened.failure;

          if (cause instanceof RequestError && cause.code === authRequiredCode)
            return { state: "sign-in", message: (yield* agent.failure(cause)).message } as const;

          return yield* Effect.flip(agent.failure(cause));
        }),
      );
    }),
  ).pipe(
    Effect.catch((cause) =>
      Effect.succeed<AcpProbe>({ state: "failed", message: failureMessage(cause) }),
    ),
  );

const probes = (
  preset: AcpPreset,
  timeouts: { readonly handshake: Duration.Duration; readonly session: Duration.Duration },
  reuse: Duration.Duration,
) => {
  const recent = new Map<string, { readonly at: number; readonly probe: Promise<AcpProbe> }>();

  return (
    executable: string,
    environment: Readonly<Record<string, string | undefined>>,
  ): Promise<AcpProbe> => {
    const now = Date.now();
    const key = createHash("sha256")
      .update(
        JSON.stringify([executable, launchVariant(preset), Object.entries(environment).sort()]),
      )
      .digest("hex");

    const cached = recent.get(key);

    if (cached && now - cached.at < Duration.toMillis(reuse)) return cached.probe;

    const probe = Effect.runPromise(probeSession(preset, executable, environment, timeouts));

    recent.set(key, { at: now, probe });

    return probe;
  };
};

// SAFETY: the agent's own version, for an agent detected without --version.
interface Handshake {
  readonly agentVersion: string | null;
}

const handshakes = binaryProbeCache<Handshake>();

// SAFETY: the same binary may speak ACP or not depending on its arguments and env; a digest keeps env values out of the cache key.
const launchVariant = (preset: AcpPreset) =>
  createHash("sha256")
    .update(JSON.stringify([preset.args, Object.entries(preset.env ?? {}).toSorted()]))
    .digest("hex");

// SAFETY: a binary that answers --version proves nothing; the agent must also answer `initialize` with Chef's ACP version before Chef treats it as installed. The answer is cached like --version, per unchanged binary and launch.
const detect =
  (preset: AcpPreset, timeout: Duration.Duration): EngineAccounts["detect"] =>
  async (environment, binaryPath) => {
    const detected = await detectExecutable({
      id: preset.id,
      name: preset.displayName,
      command: preset.command,
      environment,
      binaryPath,
      versionProbe: preset.versionProbe,
    });

    const { executable } = detected;

    if (!executable)
      return preset.id === "custom-acp" && binaryPath === null
        ? {
            ...detected,
            message: `Chef couldn't find ${preset.command} for ${preset.displayName}. Check the agent's command in Provider settings.`,
          }
        : detected;

    const contract = await runPromise(
      attempt(() =>
        handshakes(
          executable,
          () =>
            runPromise(
              handshake(preset, executable, environment, timeout).pipe(
                Effect.map(({ agentInfo }) => ({
                  agentVersion: agentInfo ? `${agentInfo.name} ${agentInfo.version}` : null,
                })),
              ),
            ),
          launchVariant(preset),
        ),
      ).pipe(Effect.result),
    );

    return Result.isSuccess(contract)
      ? { ...detected, version: detected.version ?? contract.success?.agentVersion ?? null }
      : {
          ...detected,
          available: false,
          message:
            contract.failure instanceof Error
              ? contract.failure.message
              : `${preset.displayName} didn't answer the ACP handshake.`,
        };
  };

export function acpAccountStatus(
  preset: AcpPreset,
  account: AgentAccount,
  detected: DetectedEngine,
  probe: AcpProbe | null,
): AgentAccountStatus {
  const name = preset.displayName;
  const base = {
    agentAccountId: account.id,
    available: detected.available,
    identity: null,
    subscriptionType: null,
    version: detected.version,
  };

  if (!detected.available || !probe)
    return {
      ...base,
      authentication: "unknown",
      authKind: "unknown",
      message: detected.message ?? `${name} is unavailable.`,
    };

  return Match.value(probe).pipe(
    Match.discriminatorsExhaustive("state")({
      ready: ({ catalog }): AgentAccountStatus =>
        catalog
          ? {
              ...base,
              authentication: "ready",
              authKind: "other",
              message: `Sign-in managed by ${name}.`,
            }
          : {
              ...base,
              authentication: "unknown",
              authKind: "unknown",
              message: `${name} lists no models, so it likely has no credentials. Sign in or add a provider key in ${name}, then refresh providers.`,
            },
      "sign-in": ({ message }): AgentAccountStatus => ({
        ...base,
        authentication: "required",
        authKind: "unknown",
        message: `${name} asks you to sign in. Sign in with ${name} in a terminal, then refresh providers. (${message})`,
      }),
      failed: ({ message }): AgentAccountStatus => ({
        ...base,
        authentication: "unknown",
        authKind: "unknown",
        message: `${name} couldn't open a session. ${message}`,
      }),
    }),
  );
}

// SAFETY: Chef can't isolate an ACP agent's credentials, so each preset has one account that runs on the agent's own sign-in. Its status and model list come from a session the agent opens on that sign-in.
const accounts = (preset: AcpPreset, options: AcpDriverOptions): EngineAccounts => {
  const timeouts = {
    handshake: options.handshakeTimeout ?? detectTimeout,
    session: options.sessionTimeout ?? sessionTimeout,
  };

  const probe = probes(preset, timeouts, options.probeReuse ?? probeReuse);

  return {
    supportsProfiles: false,
    profileSubscription: null,
    profileDirectories: [],
    profileEnvironment: async () => null,
    detect: detect(preset, timeouts.handshake),
    authStatus: async (account, environment, detected) =>
      acpAccountStatus(
        preset,
        account,
        detected,
        detected.available && detected.executable
          ? await probe(detected.executable, environment)
          : null,
      ),
    models: async ({ executable, environment }) => {
      const result = await probe(executable, environment);

      return result.state === "ready" && result.catalog
        ? { models: result.catalog.models, defaultModel: result.catalog.defaultModel }
        : null;
    },
    usage: async () => ({
      status: "not-applicable",
      subscriptionType: null,
      windows: [],
      message: `${preset.displayName} doesn't report a subscription quota over ACP.`,
    }),
    loginTarget: null,
  };
};

export const acpDriver = (preset: AcpPreset, options: AcpDriverOptions = {}): EngineDriver => ({
  kind: preset.id,
  displayName: preset.displayName,
  capabilities,
  openSession: openAcpSession(preset, options.sessionTimeout ?? sessionTimeout),
  generate: () =>
    Effect.fail(
      new EngineUnavailable({
        message: `${preset.displayName} over ACP can't run one-shot structured generations.`,
      }),
    ),
  accounts: accounts(preset, options),
});

export const ompDriver = acpDriver(acpPresets.omp);

export const opencodeAcpDriver = acpDriver(acpPresets["opencode-acp"]);
