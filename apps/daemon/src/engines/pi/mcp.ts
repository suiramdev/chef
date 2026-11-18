import { resolve } from "node:path";

import type { CredentialStore } from "@earendil-works/pi-ai";
import type * as PiSdk from "@earendil-works/pi-coding-agent";
import type {
  InlineExtension,
  LoadedMcpConfig,
  McpExtensionOptions,
  McpServerConfig,
  McpServerEntry,
  McpTransportFactory,
} from "@earendil-works/pi-coding-agent";
import type * as PiMcpClient from "@earendil-works/pi-mcp";
import type * as PiMcpOAuth from "@earendil-works/pi-mcp/oauth";

import { loadPiSdk, type PiExtension } from "./sdk";

export type PiMcpCredentials = NonNullable<McpExtensionOptions["credentials"]>;

export type PiMcpConfigPatch = Parameters<NonNullable<McpExtensionOptions["updateConfig"]>>[1];

export type McpScope =
  | { readonly type: "enabled" }
  | { readonly type: "bot"; readonly bot: string; readonly servers: ReadonlyArray<string> };

export interface PiMcpSetup {
  readonly config: LoadedMcpConfig;
  readonly credentials: PiMcpCredentials;
  readonly logPath: string;
  readonly openUrl: (url: string) => void;
  readonly updateConfig: (entry: McpServerEntry, patch: PiMcpConfigPatch) => void;
}

export interface PiMcpHost {
  readonly session: (scope: McpScope) => Promise<PiMcpSetup>;
}

export interface PiMcp {
  readonly client: typeof PiMcpClient;
  readonly oauth: typeof PiMcpOAuth;
}

// SAFETY: Pi's own MCP extension builds its errors and auth providers from this same pi-mcp, so transports Chef creates must come from the instance the SDK resolves; the daemon keeps pi-mcp external for that, and loads it lazily like the SDK.
export const loadPiMcp = async (): Promise<PiMcp> => {
  await loadPiSdk();

  const [client, oauth] = await Promise.all([
    import("@earendil-works/pi-mcp"),
    import("@earendil-works/pi-mcp/oauth"),
  ]);

  return { client, oauth };
};

const isHttpMcpConfig = (
  config: McpServerConfig,
): config is Extract<McpServerConfig, { url: string }> => "url" in config;

// SAFETY: Chef stores literal values, so nothing Pi would expand (${VAR}, !command, ~/) is interpreted; a stdio server gets the account environment instead of the daemon's, like Pi's bash tool.
export const chefMcpTransport =
  (mcp: PiMcp, environment: Readonly<Record<string, string | undefined>>): McpTransportFactory =>
  ({ config }, cwd, authProvider) =>
    isHttpMcpConfig(config)
      ? new mcp.client.StreamableHttpTransport({
          url: config.url,
          headers: config.headers,
          authProvider,
        })
      : new mcp.client.StdioTransport({
          command: config.command,
          args: config.args,
          cwd: resolve(cwd, config.cwd ?? "."),
          env: {
            ...Object.fromEntries(
              Object.entries(environment).flatMap(([key, value]) =>
                value === undefined ? [] : [[key, value]],
              ),
            ),
            ...config.env,
          },
          inheritEnv: false,
          stderr: "pipe",
        });

const chefMcpExtension = (
  sdk: typeof PiSdk,
  mcp: PiMcp,
  setup: PiMcpSetup,
  environment: Readonly<Record<string, string | undefined>>,
) =>
  sdk.createMcpExtension({
    loadConfig: () => ({
      servers: [...setup.config.servers],
      errors: [...setup.config.errors],
    }),
    createTransport: chefMcpTransport(mcp, environment),
    credentials: setup.credentials,
    logPath: setup.logPath,
    openUrl: setup.openUrl,
    updateConfig: setup.updateConfig,
  });

// SAFETY: Pi's own name for the section and for a server's tool namespace (`mcp__<server>`, `-` as `_`).
const mcpServersSection = "mcp_servers";

const mcpNamespace = (server: string) => `mcp__${server.replace(/-/g, "_")}`;

// SAFETY: Pi rewrites the mcp_servers section before every prompt from its live servers, and a server without a configured description is summarized by its instructions only once it has connected. Chef opens a new session for every message, so whether a server had connected yet would change the system prompt between a thread's messages and miss the provider's prompt cache. Registered after Pi's MCP extension, this drops those summaries, so the section depends only on configuration; the instructions still reach codemode's describeNamespace() and tool_search.
const configuredServersSection =
  (config: LoadedMcpConfig): PiExtension =>
  (pi) => {
    const summarizedByConnection = config.servers
      .filter((server) => !server.config.description?.trim())
      .map((server) => mcpNamespace(server.name));

    pi.on("before_agent_start", (event) => {
      const { sections } = event.systemPromptOptions;
      const section = sections[mcpServersSection];

      if (section === undefined) return;

      sections[mcpServersSection] = section
        .split("\n")
        .map((line) => {
          const head = /^- (\S+) \((?:codemode|tool_search)\)(?=: )/.exec(line);

          return head?.[1] !== undefined && summarizedByConnection.includes(head[1])
            ? head[0]
            : line;
        })
        .join("\n");
    });
  };

// SAFETY: loadConfig fully replaces Pi's discovery (mcp.json in the agent directory or the project is never read), and no other extension registers servers; codemode and tool_search load inactive, and the MCP extension activates the one a server's exposure needs.
export const piMcpExtensions = async (
  sdk: typeof PiSdk,
  setup: PiMcpSetup,
  environment: Readonly<Record<string, string | undefined>>,
): Promise<InlineExtension[]> => [
  { name: "codemode", factory: sdk.createCodemodeExtension() },
  { name: "tool_search", factory: sdk.createToolSearchExtension() },
  { name: "mcp", factory: chefMcpExtension(sdk, await loadPiMcp(), setup, environment) },
  { name: "mcp_servers_section", factory: configuredServersSection(setup.config) },
];

export interface PiMcpSignIn {
  readonly agentDir: string;
  readonly cwd: string;
  readonly server: McpServerEntry;
  readonly setup: Omit<PiMcpSetup, "config">;
  readonly signal: AbortSignal;
}

const noCredentials: CredentialStore = {
  read: async () => undefined,
  list: async () => [],
  modify: async () => undefined,
  delete: async () => undefined,
};

// SAFETY: Chef signs in through Pi's own `/mcp login`, in a session that loads only this server: no tools, no model or provider credential, nothing from disk, an in-memory transcript. Its prompt for a pasted redirect URL just waits for the browser callback, which the daemon serves itself. Ending the session (session_shutdown) is what cancels a sign-in.
export const signInWithPi = async ({
  agentDir,
  cwd,
  server,
  setup,
  signal,
}: PiMcpSignIn): Promise<string | undefined> => {
  const sdk = await loadPiSdk();
  const mcp = await loadPiMcp();
  const settingsManager = sdk.SettingsManager.inMemory({}, { projectTrusted: false });
  const resourceLoader = new sdk.DefaultResourceLoader({
    cwd,
    agentDir,
    settingsManager,
    extensionFactories: [
      {
        name: "mcp",
        factory: chefMcpExtension(
          sdk,
          mcp,
          { ...setup, config: { servers: [server], errors: [] } },
          {},
        ),
      },
    ],
    noExtensions: true,
    noSkills: true,
    noPromptTemplates: true,
    noThemes: true,
  });

  await resourceLoader.reload();

  const modelRuntime = await sdk.ModelRuntime.create({
    credentials: noCredentials,
    modelsPath: null,
    allowModelNetwork: false,
    refreshOnCreate: false,
  });

  const { session } = await sdk.createAgentSession({
    cwd,
    agentDir,
    modelRuntime,
    resourceLoader,
    settingsManager,
    sessionManager: sdk.SessionManager.inMemory(cwd),
    noTools: "all",
  });

  const failures: string[] = [];
  const shutdown = () => session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
  const cancel = () => void shutdown();

  await session.bindExtensions({
    uiContext: {
      ...session.extensionRunner.getUIContext(),
      notify: (message, type) => {
        if (type === "error") failures.push(message);
      },
      input: (_title, _placeholder, options) => {
        const { promise, resolve } = Promise.withResolvers<string | undefined>();

        options?.signal?.addEventListener("abort", () => resolve(undefined), { once: true });

        return promise;
      },
    },
  });

  // SAFETY: a cancel during setup aborted the signal before this listener existed; nothing must start then.
  if (signal.aborted) {
    await shutdown();
    session.dispose();

    return undefined;
  }

  signal.addEventListener("abort", cancel, { once: true });

  await session.prompt(`/mcp login ${server.name}`, { source: "rpc" }).finally(async () => {
    signal.removeEventListener("abort", cancel);
    await shutdown();
    session.dispose();
  });

  return signal.aborted ? undefined : failures.at(-1);
};

export const mcpRunTools = [
  "mcp__*",
  "list_mcp_resources",
  "list_mcp_resource_templates",
  "read_mcp_resource",
  "codemode",
  "tool_search",
] as const;

// SAFETY: Pi's notices point at its /mcp command, which Chef never dispatches; Settings › MCP is where Chef users fix a server.
export const chefMcpNotice = (text: string) =>
  text
    .split("\n")
    .map((line) => (line.trim().startsWith("Run /mcp") ? "Open Settings › MCP to fix it." : line))
    .join("\n");
