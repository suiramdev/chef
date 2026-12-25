import { createHash, randomUUID } from "node:crypto";

import type { Api, Model, SimpleStreamOptions } from "@earendil-works/pi-ai";
import { Option, Schema } from "effect";

import { readRequestKey } from "./auth";
import { callAntigravity, signInAgain } from "./client";
import { isClaude, thinkingConfig, thinkingLevel } from "./models";
import { googleSchema } from "./schema";

const Rest = Schema.Record(Schema.String, Schema.Json);

const Part = Rest;

type Part = typeof Part.Type;

const Content = Schema.StructWithRest(
  Schema.Struct({ parts: Schema.optional(Schema.Array(Part)) }),
  [Rest],
);

const Declaration = Schema.Struct({
  name: Schema.String,
  description: Schema.optional(Schema.String),
  parametersJsonSchema: Schema.optional(Schema.Json),
});

const GoogleRequest = Schema.Struct({
  contents: Schema.Array(Content),
  systemInstruction: Schema.optional(Schema.Json),
  tools: Schema.optional(
    Schema.Array(Schema.Struct({ functionDeclarations: Schema.Array(Declaration) })),
  ),
  generationConfig: Schema.optional(Rest),
});

const decodeRequest = Schema.decodeUnknownSync(Schema.fromJsonString(GoogleRequest));

const decodeChunk = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ response: Schema.Json })),
);

const sessionNumber = (id: string): string =>
  createHash("sha256").update(id).digest().readBigInt64BE().toString();

function claudePart(part: Part): Part {
  if (part.functionCall === undefined) return part;

  const { thoughtSignature: _, ...rest } = part;

  return rest;
}

function envelope(
  model: Model<Api>,
  options: SimpleStreamOptions | undefined,
  project: string,
  body: string,
): string {
  const { contents, systemInstruction, tools, generationConfig } = decodeRequest(body);
  const level = thinkingLevel(model, options?.reasoning);

  return JSON.stringify({
    project,
    requestId: `agent-${randomUUID()}`,
    request: {
      systemInstruction,
      contents: isClaude(model.id)
        ? contents.map((content) => ({ ...content, parts: content.parts?.map(claudePart) }))
        : contents,
      tools: tools?.map(({ functionDeclarations }) => ({
        functionDeclarations: functionDeclarations.map(
          ({ name, description, parametersJsonSchema }) => ({
            name,
            description: description ?? "",
            parameters: { type: "OBJECT", ...googleSchema(parametersJsonSchema) },
          }),
        ),
      })),
      generationConfig: {
        maxOutputTokens: model.maxTokens,
        ...generationConfig,
        thinkingConfig: thinkingConfig(model.id, level),
      },
      sessionId: sessionNumber(options?.sessionId ?? randomUUID()),
    },
    model: `${model.id}-${level}`,
    userAgent: "antigravity",
    requestType: "agent",
  });
}

function unwrapped(line: string): string {
  if (!line.startsWith("data:")) return line;

  return Option.match(decodeChunk(line.slice("data:".length)), {
    onNone: () => line,
    onSome: ({ response }) => `data: ${JSON.stringify(response)}`,
  });
}

function unwrapLines(): TransformStream<string, string> {
  let pending = "";

  return new TransformStream({
    transform: (chunk, controller) => {
      const lines = (pending + chunk).split(/\r?\n/);

      pending = lines.pop() ?? "";

      for (const line of lines) controller.enqueue(`${unwrapped(line)}\n`);
    },
    flush: (controller) => {
      if (pending) controller.enqueue(`${unwrapped(pending)}\n\n`);
    },
  });
}

const refusedSignIn = (): Response =>
  Response.json(
    { error: { code: 401, status: "UNAUTHENTICATED", message: signInAgain } },
    { status: 401 },
  );

export const antigravityFetch =
  (model: Model<Api>, options: SimpleStreamOptions | undefined): typeof fetch =>
  async (_input, init) => {
    const { token, project } = readRequestKey(options?.apiKey);
    const response = await callAntigravity(
      "streamGenerateContent?alt=sse",
      token,
      envelope(model, options, project, String(init?.body)),
      init?.signal,
    );

    if (response.status === 401) return refusedSignIn();
    if (!response.ok || !response.body) return response;

    return new Response(
      response.body
        .pipeThrough(new TextDecoderStream())
        .pipeThrough(unwrapLines())
        .pipeThrough(new TextEncoderStream()),
      { status: response.status, headers: { "Content-Type": "text/event-stream" } },
    );
  };
