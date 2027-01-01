import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, type IncomingHttpHeaders, type ServerResponse } from "node:http";
import { text } from "node:stream/consumers";

import { Schema } from "effect";

const decodeAddress = Schema.decodeUnknownSync(Schema.Struct({ port: Schema.Number }));

const decodeRegistration = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      client_name: Schema.String,
      redirect_uris: Schema.Array(Schema.String),
      token_endpoint_auth_method: Schema.String,
    }),
  ),
);

const decodeMessage = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      id: Schema.optional(Schema.Union([Schema.String, Schema.Number])),
      method: Schema.String,
      params: Schema.optional(
        Schema.Struct({
          protocolVersion: Schema.optional(Schema.String),
          cursor: Schema.optional(Schema.String),
        }),
      ),
    }),
  ),
);

type Message = ReturnType<typeof decodeMessage>;

const json = (
  response: ServerResponse,
  status: number,
  value: Schema.Json,
  headers: Readonly<Record<string, string>> = {},
) =>
  response
    .writeHead(status, { "content-type": "application/json", ...headers })
    .end(JSON.stringify(value));

const tool = (name: string) => ({ name, inputSchema: { type: "object" } });

function resultOf({ method, params }: Message): Schema.Json {
  if (method === "initialize")
    return {
      protocolVersion: params?.protocolVersion ?? null,
      capabilities: { tools: {} },
      serverInfo: { name: "fixture", version: "1.0.0" },
    };

  if (method !== "tools/list") return {};

  return params?.cursor === "second"
    ? { tools: [tool("fetch")] }
    : { tools: [tool("search")], nextCursor: "second" };
}

export async function startMcpOAuthServer(staticKey: string) {
  const registrations: Array<ReturnType<typeof decodeRegistration>> = [];
  const issued: string[] = [];
  const codes = new Map<string, string>();
  let access = "";
  let refresh = "";
  let base = "";
  let refreshes = 0;

  const token = (response: ServerResponse, form: URLSearchParams) => {
    const code = form.get("code") ?? "";

    const proof = createHash("sha256")
      .update(form.get("code_verifier") ?? "")
      .digest("base64url");

    const refreshing = form.get("grant_type") === "refresh_token";

    const granted = refreshing
      ? refresh !== "" && form.get("refresh_token") === refresh
      : codes.get(code) === proof;

    codes.delete(code);

    if (!granted) return json(response, 400, { error: "invalid_grant" });
    if (refreshing) refreshes += 1;

    access = `access-${randomUUID()}`;
    refresh = `refresh-${randomUUID()}`;
    issued.push(access, refresh);

    return json(response, 200, {
      access_token: access,
      token_type: "Bearer",
      expires_in: 3600,
      refresh_token: refresh,
    });
  };

  const pages: Readonly<
    Record<string, (response: ServerResponse, url: URL, body: string) => void>
  > = {
    "/.well-known/oauth-protected-resource/mcp": (response) =>
      json(response, 200, { resource: `${base}/mcp`, authorization_servers: [base] }),
    "/.well-known/oauth-authorization-server": (response) =>
      json(response, 200, {
        issuer: base,
        authorization_endpoint: `${base}/authorize`,
        token_endpoint: `${base}/token`,
        registration_endpoint: `${base}/register`,
        response_types_supported: ["code"],
        code_challenge_methods_supported: ["S256"],
        token_endpoint_auth_methods_supported: ["none"],
        grant_types_supported: ["authorization_code", "refresh_token"],
      }),
    "/register": (response, _url, body) => {
      const registration = decodeRegistration(body);

      registrations.push(registration);
      json(response, 201, { ...registration, client_id: "chef-client" });
    },
    "/authorize": (response, url) => {
      const redirect = new URL(url.searchParams.get("redirect_uri") ?? "");
      const code = randomUUID();

      codes.set(code, url.searchParams.get("code_challenge") ?? "");
      redirect.searchParams.set("code", code);
      redirect.searchParams.set("state", url.searchParams.get("state") ?? "");
      response.writeHead(302, { location: redirect.href }).end();
    },
    "/token": (response, _url, body) => token(response, new URLSearchParams(body)),
  };

  const refusal = (path: string, headers: IncomingHttpHeaders): number | undefined => {
    if (path === "/mcp")
      return access !== "" && headers.authorization === `Bearer ${access}` ? undefined : 401;

    if (path === "/keyed") return headers["x-api-key"] === staticKey ? undefined : 403;

    return 404;
  };

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", base);
    const body = await text(request);
    const page = pages[url.pathname];

    if (page) return page(response, url, body);

    const refused = refusal(url.pathname, request.headers);

    if (refused !== undefined)
      return json(
        response,
        refused,
        {},
        refused === 401
          ? {
              "www-authenticate": `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"`,
            }
          : {},
      );

    if (request.method !== "POST") return json(response, 405, {});

    const message = decodeMessage(body);

    return message.id === undefined
      ? response.writeHead(202).end()
      : json(response, 200, { jsonrpc: "2.0", id: message.id, result: resultOf(message) });
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${decodeAddress(server.address()).port}`;

  return {
    base,
    registrations,
    issued,
    refreshes: () => refreshes,
    expireAccess: () => {
      access = "";
    },
    revoke: () => {
      access = "";
      refresh = "";
    },
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}
