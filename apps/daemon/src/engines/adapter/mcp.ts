import type { McpServer } from "@agentclientprotocol/sdk/unstable";

import { chefServer } from "./tool-calls";

export type McpScope =
  | { readonly type: "enabled" }
  | { readonly type: "bot"; readonly bot: string; readonly servers: ReadonlyArray<string> };

export type SessionMcpServer =
  | {
      readonly type: "stdio";
      readonly name: string;
      readonly command: string;
      readonly args: ReadonlyArray<string>;
      readonly cwd?: string | undefined;
      readonly env: Readonly<Record<string, string>>;
    }
  | {
      readonly type: "http";
      readonly name: string;
      readonly url: string;
      readonly oauth: boolean;
      readonly headers: (rejected?: boolean) => Promise<Readonly<Record<string, string>>>;
    };

export interface SessionMcp {
  readonly servers: ReadonlyArray<SessionMcpServer>;
  readonly errors: ReadonlyArray<string>;
}

export const noMcp: SessionMcp = { servers: [], errors: [] };

export const chefMcpServer = (gateway: string): McpServer => ({
  type: "http",
  name: chefServer,
  url: `${gateway}/mcp`,
  headers: [],
});

export const sessionServers = (
  gateway: string,
  { servers }: SessionMcp,
  prefix = "",
): McpServer[] =>
  servers.map((server) =>
    server.type === "stdio"
      ? {
          name: prefix + server.name,
          command: server.command,
          args: [...server.args],
          env: Object.entries(server.env).map(([name, value]) => ({ name, value })),
        }
      : {
          type: "http",
          name: prefix + server.name,
          url: `${gateway}/remote/${encodeURIComponent(server.name)}`,
          headers: [],
        },
  );
