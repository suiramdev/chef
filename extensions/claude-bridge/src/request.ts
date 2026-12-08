import type { ContentBlockParam } from "@anthropic-ai/sdk/resources";
import type { Api, Model, SimpleStreamOptions, TranscriptContext } from "@earendil-works/pi-ai";
import { anthropicMessagesApi } from "@earendil-works/pi-ai/compat";
import { z } from "zod";

import { anthropicModel } from "./models";

const Block = z.looseObject({ type: z.string() });

const Message = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.union([z.string(), z.array(Block)]),
});

const Request = z.looseObject({
  system: z.array(z.looseObject({ text: z.string() })).default([]),
  messages: z.array(Message).min(1),
  tools: z
    .array(
      z.looseObject({
        name: z.string(),
        description: z.string().default(""),
        input_schema: z.looseObject({}),
      }),
    )
    .default([]),
  max_tokens: z.number().int().positive(),
  thinking: z
    .discriminatedUnion("type", [
      z.looseObject({ type: z.literal("disabled") }),
      z.looseObject({
        type: z.literal("enabled"),
        budget_tokens: z.number().int().positive().optional(),
        display: z.enum(["summarized", "omitted"]).optional(),
      }),
      z.looseObject({
        type: z.literal("adaptive"),
        display: z.enum(["summarized", "omitted"]).optional(),
      }),
    ])
    .optional(),
  output_config: z
    .looseObject({ effort: z.enum(["low", "medium", "high", "xhigh", "max"]).optional() })
    .optional(),
});

export type AnthropicBlock = z.infer<typeof Block>;

export const ClaudeContent = z.custom<ContentBlockParam[]>(
  (value) => z.array(Block).safeParse(value).success,
);

export type AnthropicMessage = z.infer<typeof Message>;

export type AnthropicRequest = z.infer<typeof Request>;

export type AnthropicTool = AnthropicRequest["tools"][number];

const withoutCacheControl = (block: AnthropicBlock): AnthropicBlock => {
  const { cache_control: _, ...rest } = block;

  return rest;
};

const clean = (message: AnthropicMessage): AnthropicMessage => ({
  role: message.role,
  content: Array.isArray(message.content)
    ? message.content.map(withoutCacheControl)
    : message.content,
});

export async function anthropicRequest(
  model: Model<Api>,
  context: TranscriptContext,
  options: SimpleStreamOptions | undefined,
): Promise<AnthropicRequest> {
  const captured = Promise.withResolvers<unknown>();

  const stream = anthropicMessagesApi().streamSimple(anthropicModel(model), context, {
    ...options,
    apiKey: "chef-claude-bridge",
    onResponse: undefined,
    onProviderStreamEvent: undefined,
    onPayload: async (payload) => {
      const replaced = await options?.onPayload?.(payload, model);

      captured.resolve(replaced ?? payload);

      throw new Error("The Claude bridge sends this request through Claude Code.");
    },
  });

  void stream
    .result()
    .then((message) =>
      captured.reject(new Error(message.errorMessage ?? "Pi couldn't build the request.")),
    );

  const request = Request.parse(await captured.promise);

  return { ...request, messages: request.messages.map(clean) };
}
