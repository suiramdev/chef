import type { IncomingMessage, ServerResponse } from "node:http";
import { isIP } from "node:net";

import { UUID } from "@chef/domain";
import {
  GitHubAttemptRequest,
  GitHubFinishRequest,
  InviteRequest,
  MemberRoleRequest,
  MemberTokenRequest,
  SignInRequest,
  SignUpRequest,
  type TeamFailure,
} from "@chef/protocol/team";
import { Option, Schema } from "effect";
import { log } from "evlog";

import { TeamError } from "./errors";
import type { TeamHost } from "./team-host";

const bodyLimit = 16 * 1024;

type Exchange = {
  readonly request: IncomingMessage;
  readonly id: string;
  readonly token: string | null;
  readonly address: string;
};

type Reply = object | null;

type Route = (host: TeamHost, exchange: Exchange) => Promise<Reply>;

const decodeId = Schema.decodeUnknownOption(UUID);

function decodeBody<S extends Schema.Decoder<unknown>>(schema: S) {
  const decode = Schema.decodeUnknownOption(Schema.fromJsonString(schema));

  return async (request: IncomingMessage): Promise<S["Type"]> => {
    const chunks: Array<Buffer> = [];
    let size = 0;

    for await (const chunk of request) {
      const bytes = Buffer.from(chunk);

      size += bytes.length;

      if (size > bodyLimit) throw new TeamError("invalid-request");
      chunks.push(bytes);
    }

    return Option.getOrThrowWith(
      decode(Buffer.concat(chunks).toString("utf8")),
      () => new TeamError("invalid-request"),
    );
  };
}

const signUp = decodeBody(SignUpRequest);
const signIn = decodeBody(SignInRequest);
const githubAttempt = decodeBody(GitHubAttemptRequest);
const githubFinish = decodeBody(GitHubFinishRequest);
const inviteRequest = decodeBody(InviteRequest);
const memberRole = decodeBody(MemberRoleRequest);
const memberToken = decodeBody(MemberTokenRequest);

const routes: Readonly<Record<string, Route>> = {
  "GET /v1/team": (host) => host.info(),
  "GET /v1/invite": (host, { token, address }) => host.invite(token ?? "", address),
  "POST /v1/sign-up": async (host, { request, address }) =>
    host.signUp(await signUp(request), address),
  "POST /v1/sign-in": async (host, { request, address }) =>
    host.signIn(await signIn(request), address),
  "POST /v1/github/attempts": async (host, { request, token, address }) =>
    host.startGitHub(await githubAttempt(request), token, address),
  "POST /v1/github/finish": async (host, { request, address }) => {
    const { code, verifier } = await githubFinish(request);

    return host.finishGitHub(code, verifier, address);
  },
  "GET /v1/session": async (host, { token }) => host.describe(await host.session(token)),
  "DELETE /v1/session": async (host, { token }) => {
    await host.signOut(await host.session(token));

    return null;
  },
  "DELETE /v1/session/github": async (host, { token }) => {
    await host.disconnectGitHub(await host.session(token));

    return host.describe(await host.session(token));
  },
  "GET /v1/members": async (host, { token }) => {
    await host.session(token);

    return host.members();
  },
  "PATCH /v1/members/:id": async (host, { request, token, id }) => {
    await host.admin(token);

    return host.setRole(id, (await memberRole(request)).role);
  },
  "DELETE /v1/members/:id": async (host, { token, id }) =>
    host.removeMember(await host.admin(token), id),
  "GET /v1/invites": async (host, { token }) => {
    await host.session(token);

    return host.invites();
  },
  "POST /v1/invites": async (host, { request, token }) => {
    await host.admin(token);
    const { email, role } = await inviteRequest(request);

    return host.createInvite(email, role);
  },
  "DELETE /v1/invites/:id": async (host, { token, id }) => {
    await host.admin(token);

    return host.revokeInvite(id);
  },
  "POST /v1/member-tokens": async (host, { request, token }) => {
    const session = await host.session(token);

    return host.memberToken(session, (await memberToken(request)).audience);
  },
};

const isLoopback = (address: string): boolean => address === "::1" || address.startsWith("127.");

function clientAddress(request: IncomingMessage, trustProxy: boolean): string {
  const peer = (request.socket.remoteAddress ?? "").replace(/^::ffff:/, "");

  if (!trustProxy && !isLoopback(peer)) return peer;

  const forwarded = request.headersDistinct["x-forwarded-for"]?.join(",").split(",").at(-1)?.trim();

  return forwarded && isIP(forwarded) !== 0 ? forwarded : peer;
}

const bearerToken = (request: IncomingMessage): string | null =>
  /^Bearer (\S+)$/i.exec(request.headers.authorization ?? "")?.[1] ?? null;

function expiredPage(response: ServerResponse): void {
  response
    .writeHead(410, {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'",
    })
    .end(
      '<!doctype html><html lang="en"><title>Chef</title><h1>This sign-in has expired</h1><p>Go back to Chef and start again.</p></html>',
    );
}

async function answer(
  host: TeamHost,
  trustProxy: boolean,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const url = URL.parse(request.url ?? "/", "http://team.invalid");

  if (!url) throw new TeamError("not-found");

  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("X-Content-Type-Options", "nosniff");

  if (request.method === "GET" && url.pathname === "/v1/github/callback") {
    const location = await host.returnFromGitHub(url.searchParams);

    if (location === null) expiredPage(response);
    else response.writeHead(303, { Location: location }).end();

    return;
  }

  const [, collection = url.pathname, id = ""] =
    /^(\/v1\/(?:members|invites))\/([^/]+)$/.exec(url.pathname) ?? [];

  const pattern = `${request.method} ${collection}${id === "" ? "" : "/:id"}`;
  const route = Object.hasOwn(routes, pattern) ? routes[pattern] : undefined;

  if (!route || (id !== "" && Option.isNone(decodeId(id)))) throw new TeamError("not-found");

  const reply = await route(host, {
    request,
    id,
    token: bearerToken(request),
    address: clientAddress(request, trustProxy),
  });

  if (reply === null) response.writeHead(204).end();
  else response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(reply));
}

export const requestListener =
  (host: TeamHost, trustProxy: boolean) =>
  (request: IncomingMessage, response: ServerResponse): void => {
    void answer(host, trustProxy, request, response).catch((cause: unknown) => {
      const failure = cause instanceof TeamError ? cause : new TeamError("internal");

      if (cause instanceof TeamError)
        log.warn({ action: "team_request_refused", code: cause.code });
      else
        log.error({
          action: "team_request_failed",
          error: cause instanceof Error ? cause.name : "unknown",
        });

      if (response.headersSent) {
        response.destroy();

        return;
      }

      const body: typeof TeamFailure.Type = { error: failure.code, message: failure.message };

      response
        .writeHead(failure.status, { "Content-Type": "application/json", Connection: "close" })
        .end(JSON.stringify(body));
    });
  };
