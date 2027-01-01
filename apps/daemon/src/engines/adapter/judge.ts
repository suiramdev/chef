import type { AgentModel, RunUsage } from "@chef/domain";
import { Effect, Option, Schema } from "effect";

import { generateInSession } from "../generate";
import type { Environment } from "./agents";
import { splitModel } from "./catalog";
import type { AccountRuntime } from "./runtime";
import { openAdapterSession } from "./session";

const small = /haiku|mini|nano|flash|lite|luna|small/i;

export const judges = ({ id, name }: Pick<AgentModel, "id" | "name">): boolean =>
  small.test(splitModel(id)?.value ?? id) || small.test(name);

const decodeChoice = Schema.decodeUnknownOption(Schema.Struct({ choice: Schema.String }));

export interface JudgeQuestion {
  readonly model: string;
  readonly instructions: string;
  readonly criteria: Readonly<Record<string, string>>;
  readonly state: Schema.Json;
}

export interface Judgement {
  readonly choice: string | undefined;
  readonly usage: RunUsage | null;
}

export async function judge(
  runtime: AccountRuntime,
  { model, instructions, criteria, state }: JudgeQuestion,
  cwd: string,
  environment: Environment,
  signal: AbortSignal,
): Promise<Judgement> {
  const agent = splitModel(model)?.agent;
  const models = (await runtime.availableModels()).filter(
    ({ id }) => splitModel(id)?.agent === agent,
  );

  const chosen = models.find(judges);

  if (!chosen) return { choice: undefined, usage: null };

  const levels = chosen.effortLevels ?? [];

  const { structuredOutput, usage } = await Effect.runPromise(
    generateInSession(
      {
        kind: "title",
        runtime,
        environment,
        workspace: { cwd },
        options: { model: chosen.id, effort: levels.includes("low") ? "low" : null },
        systemPrompt: `${instructions}\n\nThe levels are:\n${Object.entries(criteria)
          .map(([choice, meaning]) => `- ${choice}: ${meaning}`)
          .join("\n")}`,
        prompt: JSON.stringify(state),
        schema: {
          type: "object",
          additionalProperties: false,
          required: ["choice"],
          properties: { choice: { type: "string", enum: Object.keys(criteria) } },
        },
        tools: [],
        toolDenial: { message: "Answer with a level. Don't use tools." },
        progress: () => Effect.void,
      },
      openAdapterSession,
    ),
    { signal },
  );

  return { choice: Option.getOrUndefined(decodeChoice(structuredOutput))?.choice, usage };
}
