import { createServer } from "node:http";
import { resolve } from "node:path";

import { auth, type OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import {
  getDefaultEnvironment,
  StdioClientTransport,
} from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {
  OAuthClientInformationFullSchema,
  OAuthTokensSchema,
} from "@modelcontextprotocol/sdk/shared/auth.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { Predicate } from "effect";

import type { SessionMcpServer } from "../engines/adapter/mcp";
import { withoutGitEnvironment } from "../shared/processes";
import { daemonVersion } from "../shared/version";
import type { McpOAuthState, McpOAuthStore } from "./oauth-vault";

const callbackPath = "/callback";
const refreshEarlyMs = 60_000;

export class McpSignInRequired extends Error {
  constructor() {
    super("This MCP server needs you to sign in.");
  }
}

interface ProviderOptions {
  readonly url: string;
  readonly store: McpOAuthStore;
  readonly redirectUrl: string;
  readonly state?: string;
  readonly redirect: (url: URL) => void;
}

function oauthProvider({
  url,
  store,
  redirectUrl,
  state,
  redirect,
}: ProviderOptions): OAuthClientProvider {
  const change = async (next: Partial<McpOAuthState>) =>
    store.save({ ...(await store.load()), serverUrl: url, ...next });

  return {
    redirectUrl,
    clientMetadata: {
      client_name: "Chef",
      redirect_uris: [redirectUrl],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    ...(state === undefined ? undefined : { state: () => state }),
    clientInformation: async () => {
      const client = (await store.load())?.clientInformation;
      const full = OAuthClientInformationFullSchema.safeParse(client);

      if (state !== undefined && full.success && !full.data.redirect_uris.includes(redirectUrl))
        return undefined;

      return client;
    },
    saveClientInformation: (clientInformation) => change({ clientInformation }),
    tokens: async () => (await store.load())?.tokens,
    saveTokens: (tokens) =>
      change({
        tokens,
        tokensExpireAt:
          tokens.expires_in === undefined ? undefined : Date.now() + tokens.expires_in * 1000,
      }),
    redirectToAuthorization: redirect,
    saveCodeVerifier: (codeVerifier) => change({ codeVerifier }),
    codeVerifier: async () => {
      const verifier = (await store.load())?.codeVerifier;

      if (verifier === undefined) throw new McpSignInRequired();

      return verifier;
    },
    invalidateCredentials: async (scope) => {
      const current = await store.load();

      if (!current) return;

      await store.save({
        serverUrl: url,
        ...(scope === "all" || scope === "client"
          ? undefined
          : { clientInformation: current.clientInformation }),
        ...(scope === "all" || scope === "tokens"
          ? undefined
          : { tokens: current.tokens, tokensExpireAt: current.tokensExpireAt }),
        ...(scope === "all" || scope === "verifier"
          ? undefined
          : { codeVerifier: current.codeVerifier }),
      });
    },
  };
}

async function refreshed(url: string, store: McpOAuthStore): Promise<string> {
  const before = (await store.load())?.tokens;

  if (!before?.refresh_token) throw new McpSignInRequired();

  return store.withRefreshLock(async () => {
    const current = (await store.load())?.tokens;

    if (current && current.access_token !== before.access_token) return current.access_token;

    const result = await auth(
      oauthProvider({
        url,
        store,
        redirectUrl: `http://127.0.0.1${callbackPath}`,
        redirect: () => {
          throw new McpSignInRequired();
        },
      }),
      { serverUrl: url },
    );

    const tokens = OAuthTokensSchema.safeParse((await store.load())?.tokens);

    if (result !== "AUTHORIZED" || !tokens.success) throw new McpSignInRequired();

    return tokens.data.access_token;
  });
}

export async function accessToken(
  url: string,
  store: McpOAuthStore,
  rejected = false,
): Promise<string | undefined> {
  const state = await store.load();

  if (!state?.tokens) return undefined;

  const expires = state.tokensExpireAt;

  return rejected || (expires !== undefined && expires - Date.now() < refreshEarlyMs)
    ? refreshed(url, store)
    : state.tokens.access_token;
}

const transportOf = async (
  server: SessionMcpServer,
  cwd: string,
  rejected: boolean,
): Promise<Transport> =>
  server.type === "http"
    ? new StreamableHTTPClientTransport(new URL(server.url), {
        requestInit: { headers: { ...(await server.headers(rejected)) } },
      })
    : new StdioClientTransport({
        command: server.command,
        args: [...server.args],
        cwd: resolve(cwd, server.cwd ?? "."),
        env: {
          ...getDefaultEnvironment(),
          ...Object.fromEntries(
            Object.entries(withoutGitEnvironment({ ...process.env })).flatMap(([name, value]) =>
              value === undefined ? [] : [[name, value]],
            ),
          ),
          ...server.env,
        },
        stderr: "ignore",
      });

const unauthorized = (cause: unknown) =>
  cause instanceof Error && Predicate.hasProperty(cause, "code") && cause.code === 401;

export async function listMcpTools(
  server: SessionMcpServer,
  cwd: string,
  signal: AbortSignal,
): Promise<string[]> {
  const list = async (rejected: boolean) => {
    const client = new Client({ name: "chef", version: daemonVersion });
    const close = () => void client.close();

    signal.addEventListener("abort", close, { once: true });

    const pages = async () => {
      await client.connect(await transportOf(server, cwd, rejected), { signal });

      const names: string[] = [];
      let cursor: string | undefined;

      do {
        const page = await client.listTools(cursor === undefined ? {} : { cursor }, { signal });

        names.push(...page.tools.map(({ name }) => name));
        cursor = page.nextCursor;
      } while (cursor !== undefined);

      return names;
    };

    return pages().finally(async () => {
      signal.removeEventListener("abort", close);
      await client.close().catch(() => undefined);
    });
  };

  return list(false).catch((cause: unknown) => {
    if (!unauthorized(cause)) throw cause;
    if (server.type !== "http" || !server.oauth) throw cause;

    return list(true).catch((cause: unknown) => {
      throw unauthorized(cause) ? new McpSignInRequired() : cause;
    });
  });
}

const page = (message: string) =>
  `<!doctype html><meta charset="utf-8"><title>Chef</title><body style="font:16px system-ui;margin:4rem"><p>${message}</p>`;

export async function signInToMcp(
  url: string,
  store: McpOAuthStore,
  open: (url: string) => void,
  signal: AbortSignal,
): Promise<void> {
  const state = crypto.randomUUID();
  const received = Promise.withResolvers<string>();

  received.promise.catch(() => undefined);

  const server = createServer((request, response) => {
    const target = new URL(request.url ?? "/", "http://127.0.0.1");

    if (target.pathname !== callbackPath || target.searchParams.get("state") !== state) {
      response.writeHead(404).end();

      return;
    }

    const code = target.searchParams.get("code");

    response
      .writeHead(200, { "content-type": "text/html; charset=utf-8" })
      .end(
        page(
          code
            ? "You're signed in. You can close this page and go back to Chef."
            : "Sign-in didn't complete. Go back to Chef and try again.",
        ),
      );

    if (code) received.resolve(code);
    else
      received.reject(
        new Error(
          target.searchParams.get("error_description") ??
            target.searchParams.get("error") ??
            "The server didn't complete the sign-in.",
        ),
      );
  });

  const cancel = () => received.reject(signal.reason);

  signal.addEventListener("abort", cancel, { once: true });

  const signIn = async (): Promise<void> => {
    await new Promise<void>((listening, failed) => {
      server.once("error", failed);
      server.listen(0, "127.0.0.1", listening);
    });

    const address = server.address();

    if (address === null || Predicate.isString(address))
      throw new Error("Chef couldn't open a local address for this sign-in.");

    const current = await store.load();

    await store.save({ serverUrl: url, clientInformation: current?.clientInformation });

    const provider = oauthProvider({
      url,
      store,
      redirectUrl: `http://127.0.0.1:${address.port}${callbackPath}`,
      state,
      redirect: (target) => open(target.href),
    });

    signal.throwIfAborted();

    if ((await auth(provider, { serverUrl: url })) === "AUTHORIZED") return;

    await auth(provider, { serverUrl: url, authorizationCode: await received.promise });
  };

  await signIn().finally(async () => {
    signal.removeEventListener("abort", cancel);
    server.close();
    server.closeAllConnections();
  });
}
