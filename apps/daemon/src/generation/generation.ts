import type { Database, GenerationUsageKind } from "@chef/database";
import type { EffortLevel } from "@chef/domain";
import { Cause, Effect, Exit } from "effect";

import type { ResolvedAgentAccount } from "../agents/accounts";
import type { AgentImage } from "../agents/request";
import { failWithHistoricError } from "../agents/run";
import type { GenerateInput, GenerateResult, GenerationProgress } from "../engines/engine";
import { EngineRegistry } from "../engines/registry";
import { attempt } from "../shared/errors";

type Recording =
  | { readonly kind: Exclude<GenerationUsageKind, "ai-review" | "reading-guide"> }
  | {
      readonly kind: "title";
      readonly record: (progress: GenerationProgress) => Promise<void>;
    };

export type Generation = Recording & {
  readonly agent: Pick<ResolvedAgentAccount, "runtime" | "environment"> & {
    readonly account: Pick<ResolvedAgentAccount["account"], "harnessId">;
  };
  readonly model: string | null;
  readonly effort: EffortLevel | null;
  readonly cwd: string;
  readonly prompt: string;
  readonly images?: ReadonlyArray<AgentImage>;
  readonly systemPrompt?: string;
  readonly schema: GenerateInput["schema"];
  readonly tools?: readonly string[];
  readonly toolDenial: GenerateInput["toolDenial"];
  readonly signal: AbortSignal;
};

export type Generate = (generation: Generation) => Promise<GenerateResult>;

const recorder = (
  database: Pick<Database, "recordGenerationUsage">,
  generation: Recording,
): ((progress: GenerationProgress) => Promise<void>) => {
  if (generation.kind === "title") return generation.record;
  const { kind } = generation;

  return async (progress) => {
    if (progress.type === "usage.reported")
      await database.recordGenerationUsage(kind, progress.report);
  };
};

export const makeGenerate =
  (
    database: Pick<Database, "recordGenerationUsage">,
    engines: Pick<typeof EngineRegistry, "get"> = EngineRegistry,
  ): Generate =>
  (generation) => {
    const record = recorder(database, generation);
    const { agent, signal } = generation;

    // SAFETY: runPromiseExit only listens for a later abort; a signal aborted while the caller prepared must not start the engine.
    if (signal.aborted) return Promise.reject(signal.reason);

    return Effect.runPromiseExit(
      engines.get(agent.account.harnessId).pipe(
        Effect.flatMap((driver) =>
          driver.generate({
            kind: generation.kind,
            runtime: agent.runtime,
            environment: agent.environment,
            workspace: { cwd: generation.cwd },
            options: { model: generation.model, effort: generation.effort },
            prompt: generation.prompt,
            images: generation.images,
            systemPrompt: generation.systemPrompt,
            schema: generation.schema,
            tools: generation.tools ?? [],
            toolDenial: generation.toolDenial,
            progress: (progress) => attempt(() => record(progress)),
          }),
        ),
        Effect.catch(failWithHistoricError),
      ),
      { signal },
    ).then(
      Exit.match({
        onSuccess: (result) => result,
        onFailure: (cause) =>
          Promise.reject(
            signal.aborted && Cause.hasInterrupts(cause) ? signal.reason : Cause.squash(cause),
          ),
      }),
    );
  };
