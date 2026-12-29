import { Effect, Schema } from "effect";

import { runPromise } from "../../shared/errors";
import type { PiTool } from "./sdk";
import { text } from "./tool-reply";

export const loadToolsName = "load_chef_tools";

const decodeNames = Schema.decodeUnknownEffect(
  Schema.Struct({ names: Schema.Array(Schema.String) }),
);

const deferredOutsideSystemPrompt = ({ promptSnippet: _snippet, ...tool }: PiTool): PiTool => ({
  ...tool,
  exposure: "deferred",
});

const loadTool = (tools: readonly PiTool[], load: (names: readonly string[]) => void): PiTool => ({
  name: loadToolsName,
  label: "Load Chef tools",
  description: [
    "Load Chef tools that aren't declared yet, by name; you can call them from your next step. Load every one you need at once, before you call any:",
    ...tools.map((tool) => `- ${tool.name}: ${tool.promptSnippet ?? tool.label}`),
  ].join("\n"),
  promptSnippet: "Load Chef's agent and Mission management tools before you use them.",
  exposure: "model-only",
  parameters: {
    type: "object",
    additionalProperties: false,
    required: ["names"],
    properties: {
      names: {
        type: "array",
        minItems: 1,
        items: { type: "string", enum: tools.map((tool) => tool.name) },
      },
    },
  },
  execute: (_toolCallId, params) =>
    runPromise(
      Effect.map(decodeNames(params), ({ names }) => {
        load(names);

        return { content: text(`Loaded ${names.join(", ")}.`), details: undefined };
      }),
    ),
});

export const deferTools = (
  tools: readonly PiTool[],
  load: (names: readonly string[]) => void,
): PiTool[] =>
  tools.length === 0 ? [] : [loadTool(tools, load), ...tools.map(deferredOutsideSystemPrompt)];
