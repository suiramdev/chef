import { Effect, Option, Schema } from "effect";

import { attempt } from "../../shared/errors";
import { EngineProtocolError, EngineUnavailable, type EngineError } from "../engine";
import { EngineOptionUnsupported } from "../options";
import type { PiAccountRuntime } from "./account-runtime";
import { chefTools } from "./chef-tools";
import type { PiModel, PiThinkingLevel } from "./sdk";

const decodeThinkingLevel = Schema.decodeUnknownOption(
  Schema.Literals(["off", "minimal", "low", "medium", "high", "xhigh", "max"]),
);

export function piToolNames(
  tools: readonly string[],
): Effect.Effect<readonly string[], EngineProtocolError> {
  const unknown = tools.filter((name) => !chefTools.has(name));

  return unknown.length
    ? Effect.fail(new EngineProtocolError({ message: `Pi has no tool for ${unknown.join(", ")}.` }))
    : Effect.succeed([...new Set(tools.flatMap((name) => chefTools.get(name) ?? []))]);
}

export function piModelSelection(
  model: string,
): Option.Option<{ readonly provider: string; readonly modelId: string }> {
  const slash = model.indexOf("/");

  return slash > 0 && slash < model.length - 1
    ? Option.some({ provider: model.slice(0, slash), modelId: model.slice(slash + 1) })
    : Option.none();
}

export const findModel = (
  pi: PiAccountRuntime,
  model: string,
): Effect.Effect<PiModel, EngineError> =>
  Option.match(piModelSelection(model), {
    onNone: () =>
      Effect.fail(
        new EngineOptionUnsupported({
          option: "model",
          message: `Pi selects models as provider/model, so it can't use "${model}".`,
        }),
      ),
    onSome: ({ provider, modelId }) =>
      attempt(() => pi.availableModel(provider, modelId)).pipe(
        Effect.mapError(
          (cause) =>
            new EngineUnavailable({
              message:
                `Pi couldn't read its models. ${cause instanceof Error ? cause.message : ""}`.trim(),
            }),
        ),
        Effect.flatMap((found) =>
          found
            ? Effect.succeed(found)
            : Effect.fail(
                new EngineOptionUnsupported({
                  option: "model",
                  message: `Pi has no configured provider for ${model}. Pick another model or set up its provider.`,
                }),
              ),
        ),
      ),
  });

export const thinkingLevel = (
  effort: string,
): Effect.Effect<PiThinkingLevel, EngineOptionUnsupported> =>
  Option.match(decodeThinkingLevel(effort), {
    onNone: () =>
      Effect.fail(
        new EngineOptionUnsupported({
          option: "effort",
          message: `Pi has no "${effort}" thinking level.`,
        }),
      ),
    onSome: Effect.succeed,
  });
