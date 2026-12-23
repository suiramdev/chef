import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";

import { routeSendsTokenInClear } from "@chef/client-runtime/links";
import {
  GitHubAttempt,
  type GitHubAttemptRequest,
  GitHubFinished,
  type GitHubFinishRequest,
  type GitHubIntent,
  githubReturnPath,
  TeamErrorCode,
} from "@chef/protocol/team";
import { Option, Schema } from "effect";

import { callTeam, TeamRequestFailed } from "./team-client";

const waitMs = 10 * 60_000;

const decodeAddress = Schema.decodeUnknownSync(Schema.Struct({ port: Schema.Int }));
const decodeErrorCode = Schema.decodeUnknownOption(TeamErrorCode);

const page = (title: string, text: string) =>
  `<!doctype html><html lang="en"><meta charset="utf-8"><title>Chef</title><h1>${title}</h1><p>${text}</p></html>`;

type Options = {
  readonly url: string;
  readonly intent: GitHubIntent;
  readonly deviceName: string;
  readonly token: string | null;
  readonly openBrowser: (url: string) => Promise<void>;
  readonly signal: AbortSignal;
};

export function signInWithGitHub({
  url,
  intent,
  deviceName,
  token,
  openBrowser,
  signal,
}: Options): Promise<GitHubFinished> {
  const returned = Promise.withResolvers<string>();
  const verifier = randomBytes(32).toString("base64url");
  const cancel = () =>
    returned.reject(new TeamRequestFailed("GitHub sign-in was cancelled.", "github-cancelled"));

  const timeout = setTimeout(
    () => returned.reject(new TeamRequestFailed("GitHub sign-in took too long. Try again.")),
    waitMs,
  );

  const server = createServer((request, response) => {
    const answer = URL.parse(request.url ?? "/", "http://127.0.0.1");

    response.setHeader("Content-Security-Policy", "default-src 'none'");
    response.setHeader("Content-Type", "text/html; charset=utf-8");
    response.setHeader("Connection", "close");

    if (request.method !== "GET" || answer?.pathname !== githubReturnPath) {
      response.writeHead(404).end();

      return;
    }

    const code = answer.searchParams.get("code");

    if (code) {
      response.end(page("Almost done", "Go back to Chef. You can close this page."));
      returned.resolve(code);

      return;
    }

    const error = Option.getOrNull(decodeErrorCode(answer.searchParams.get("error")));

    response.end(page("GitHub sign-in didn't finish", "Go back to Chef and try again."));

    if (error === "github-cancelled") cancel();
    else
      returned.reject(
        new TeamRequestFailed("GitHub sign-in didn't finish. Try again.", "github-failed"),
      );
  });

  void returned.promise.catch(() => undefined);
  signal.addEventListener("abort", cancel, { once: true });

  const run = async (): Promise<GitHubFinished> => {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");

    const request: GitHubAttemptRequest = {
      intent,
      deviceName,
      challenge: createHash("sha256").update(verifier).digest("base64url"),
      returnPort: decodeAddress(server.address()).port,
    };

    const attempt = await callTeam(url, GitHubAttempt, {
      method: "POST",
      path: "/v1/github/attempts",
      token: token ?? undefined,
      body: request,
    });

    const target = URL.parse(attempt.url);

    if (
      !target ||
      !["http:", "https:"].includes(target.protocol) ||
      routeSendsTokenInClear({ url: target.origin })
    )
      throw new TeamRequestFailed("The team host sent an unsafe GitHub address.");

    if (!signal.aborted) await openBrowser(target.href);

    const body: typeof GitHubFinishRequest.Type = { code: await returned.promise, verifier };

    return callTeam(url, GitHubFinished, {
      method: "POST",
      path: "/v1/github/finish",
      body,
    });
  };

  return run().finally(() => {
    clearTimeout(timeout);
    signal.removeEventListener("abort", cancel);
    server.close();
  });
}
