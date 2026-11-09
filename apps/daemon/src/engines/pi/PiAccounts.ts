import { EffortLevel, type AgentAccountStatus, type AgentModel } from "@chef/domain";
import { Effect, Option, Schema } from "effect";

import type { DetectedEngine, EngineAccounts } from "../Engine";
import { piProviders } from "./PiProviders";
import { loadPiSdk, type PiModel } from "./PiRuntime";

const isEffortLevel = Schema.is(EffortLevel);

const PiModelShape = Schema.Struct({
  id: Schema.String,
  name: Schema.optional(Schema.String),
  provider: Schema.String,
  reasoning: Schema.optional(Schema.Boolean),
  thinkingLevelMap: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
});

const decodeModel = Schema.decodeUnknownOption(PiModelShape);

const thinkingLevels = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

export function piAgentModel(native: PiModel): AgentModel | null {
  const model = Option.getOrUndefined(decodeModel(native));

  if (!model) return null;

  // SAFETY: xhigh and max exist only where the model maps them; null marks any level as unsupported.
  const effortLevels = model.reasoning
    ? thinkingLevels
        .filter((level) => {
          const mapped = model.thinkingLevelMap?.[level];

          return (
            mapped !== null && (level === "xhigh" || level === "max" ? mapped !== undefined : true)
          );
        })
        .filter(isEffortLevel)
    : [];

  return {
    id: `${model.provider}/${model.id}`,
    name: model.name ?? model.id,
    description: model.provider,
    reasoning: effortLevels.length > 0,
    effortLevels,
  };
}

const detectPi = (): Promise<DetectedEngine> =>
  Effect.runPromise(
    Effect.tryPromise(loadPiSdk).pipe(
      Effect.match({
        onSuccess: (sdk) => ({ available: true, version: sdk.VERSION, message: null }),
        onFailure: (cause) => ({
          available: false,
          version: null,
          message:
            cause.cause instanceof Error
              ? cause.cause.message
              : "Chef couldn't load its Pi runtime.",
        }),
      }),
    ),
  );

export const piAccounts: EngineAccounts = {
  detect: detectPi,
  authStatus: async (account, detected, pi) => {
    const base = {
      agentAccountId: account.id,
      available: detected.available,
      identity: null,
      version: detected.version,
    };

    if (!detected.available)
      return {
        ...base,
        authentication: "unknown",
        authKind: "unknown",
        message: detected.message ?? "Pi is unavailable.",
      };

    return Effect.runPromise(
      Effect.tryPromise(async () => {
        const providers = await piProviders(pi);
        const available = new Set((await pi.availableModels()).map((model) => model.provider));

        return providers.filter((provider) => provider.configured && available.has(provider.id));
      }).pipe(
        Effect.match({
          onSuccess: (usable): AgentAccountStatus =>
            usable.length > 0
              ? {
                  ...base,
                  authentication: "ready",
                  authKind: "other",
                  message: `Pi can use ${usable.map((provider) => provider.name).join(", ")}. Each provider bills its own usage.`,
                }
              : {
                  ...base,
                  authentication: "required",
                  authKind: "unknown",
                  message:
                    "Pi has no model provider yet. Add an API key or sign in to one in Settings › Provider.",
                },
          onFailure: (cause): AgentAccountStatus => ({
            ...base,
            authentication: "unknown",
            authKind: "unknown",
            message:
              `Pi's providers could not be verified. ${cause.cause instanceof Error ? cause.cause.message : ""}`.trim(),
          }),
        }),
      ),
    );
  },
  models: async ({ pi, signal }) => {
    await pi.discoverModels(signal);

    const models = (await pi.availableModels()).flatMap((model) => {
      const mapped = piAgentModel(model);

      return mapped ? [mapped] : [];
    });

    return { models, defaultModel: null, hasClassifier: await pi.hasClassifier() };
  },
};
