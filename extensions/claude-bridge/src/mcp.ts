import type { McpSdkServerConfigWithInstance } from "@anthropic-ai/claude-agent-sdk";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import type { JSONRPCMessage } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

import type { AnthropicTool } from "./request";

export const serverName = "pi";

export interface ToolResult {
  readonly content: ReadonlyArray<
    | { readonly type: "text"; readonly text: string }
    | { readonly type: "image"; readonly data: string; readonly mimeType: string }
  >;
  readonly isError: boolean;
}

export type ToolHandler = (toolUseId: string | undefined) => Promise<ToolResult>;

const Request = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.string(), z.number()]),
  method: z.string(),
  params: z
    .looseObject({
      protocolVersion: z.string().optional(),
      _meta: z.looseObject({ "claudecode/toolUseId": z.string().optional() }).optional(),
    })
    .optional(),
});

const wireName = (name: string) => name.replace(/^mcp__/, "");

export const claudeToolName = (name: string) => `mcp__${serverName}__${wireName(name)}`;

export function piToolServer(tools: ReadonlyArray<AnthropicTool>, handle: ToolHandler) {
  const names = new Map(tools.map((tool) => [claudeToolName(tool.name), tool.name]));

  async function respond(request: z.infer<typeof Request>): Promise<JSONRPCMessage> {
    const { id } = request;

    switch (request.method) {
      case "initialize":
        return {
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion: request.params?.protocolVersion ?? "2025-06-18",
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: serverName, version: "1.0.0" },
          },
        };
      case "tools/list":
        return {
          jsonrpc: "2.0",
          id,
          result: {
            tools: tools.map((tool) => ({
              name: wireName(tool.name),
              description: tool.description,
              inputSchema: tool.input_schema,
            })),
          },
        };
      case "tools/call": {
        const result = await handle(request.params?._meta?.["claudecode/toolUseId"]);

        return { jsonrpc: "2.0", id, result: { ...result, content: [...result.content] } };
      }
      case "ping":
        return { jsonrpc: "2.0", id, result: {} };
      default:
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: `Method not found: ${request.method}` },
        };
    }
  }

  const instance: Pick<McpServer, "connect"> = {
    async connect(transport: Transport): Promise<void> {
      transport.onmessage = (message) => {
        const request = Request.safeParse(message);

        if (request.success) void respond(request.data).then((reply) => transport.send(reply));
      };

      await transport.start();
    },
  };

  const servers: Record<string, McpSdkServerConfigWithInstance> =
    tools.length > 0
      ? {
          [serverName]: {
            type: "sdk",
            name: serverName,
            instance: instance as McpServer, // SAFETY: the Agent SDK only calls connect(transport) on an in-process server's instance; this one answers MCP's initialize, tools/list and tools/call itself, so Claude sees each Pi tool's own JSON Schema and every call reaches Pi, which validates the arguments as it does for any provider.
          },
        }
      : {};

  return { servers, piName: (name: string) => names.get(name) ?? name };
}
