import {
  createSdkMcpServer,
  type McpSdkServerConfigWithInstance,
  type SdkMcpToolDefinition,
} from "@anthropic-ai/claude-agent-sdk";
import type { Tool, ToolResultMessage, UserMessage } from "@earendil-works/pi-ai";
import { z } from "zod";

export const serverName = "pi";

export type ToolResult = Awaited<ReturnType<SdkMcpToolDefinition["handler"]>>;

export type ToolHandler = (toolUseId: string | undefined) => Promise<ToolResult>;

const ObjectSchema = z.object({
  properties: z.record(z.string(), z.looseObject({})).default({}),
  required: z.array(z.string()).default([]),
});

const CallExtra = z.object({ _meta: z.object({ "claudecode/toolUseId": z.string() }) });

const wireName = (name: string) => name.replace(/^mcp__/, "");

const claudeName = (name: string) => `mcp__${serverName}__${wireName(name)}`;

function property(schema: z.infer<typeof ObjectSchema>["properties"][string]): z.ZodType {
  try {
    return z.fromJSONSchema(JSON.parse(JSON.stringify(schema)));
  } catch {
    return z.unknown();
  }
}

function shape(parameters: Tool["parameters"]): z.ZodRawShape {
  const parsed = ObjectSchema.safeParse(parameters);

  if (!parsed.success) return {};

  const required = new Set(parsed.data.required);

  return Object.fromEntries(
    Object.entries(parsed.data.properties).map(([key, schema]) => {
      const type = property(schema);

      return [key, required.has(key) ? type : type.optional()];
    }),
  );
}

export function bridgeTools(tools: ReadonlyArray<Tool>, handle: ToolHandler) {
  const names = new Map(tools.map((tool) => [claudeName(tool.name), tool.name]));
  const server = createSdkMcpServer({
    name: serverName,
    version: "1.0.0",
    tools: tools.map((tool) => ({
      name: wireName(tool.name),
      description: tool.description,
      inputSchema: shape(tool.parameters),
      handler: (_args, extra) =>
        handle(CallExtra.safeParse(extra).data?._meta["claudecode/toolUseId"]),
    })),
  });

  const servers: Record<string, McpSdkServerConfigWithInstance> =
    tools.length > 0 ? { [serverName]: server } : {};

  return {
    servers,
    piName: (name: string) => names.get(name) ?? name,
  };
}

const text = (content: UserMessage["content"]) =>
  Array.isArray(content)
    ? content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n")
    : content;

export function toolResult(
  result: ToolResultMessage,
  steering: ReadonlyArray<UserMessage>,
): ToolResult {
  const content: ToolResult["content"] = result.content.map((block) =>
    block.type === "text"
      ? { type: "text", text: block.text }
      : { type: "image", data: block.data, mimeType: block.mimeType },
  );

  for (const message of steering)
    content.push({
      type: "text",
      text: `<system-reminder>The user sent a message while this tool ran: ${text(message.content)}</system-reminder>`,
    });

  return {
    content: content.length > 0 ? content : [{ type: "text", text: "" }],
    isError: result.isError,
  };
}
