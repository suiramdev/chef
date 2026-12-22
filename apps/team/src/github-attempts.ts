import {
  type GitHubAttemptRequest,
  type GitHubIntent,
  githubReturnPath,
  type TeamErrorCode,
} from "@chef/protocol/team";

import { TeamError } from "./errors";
import { githubAuthorizeUrl, type GitHubProfile, githubProfile } from "./github";
import type { GitHubConfig } from "./options";
import { hashSecret, newSecret, sameSecret } from "./secrets";

const attemptLifetimeMs = 10 * 60_000;
const attemptLimit = 1000;

type Attempt = {
  readonly intent: GitHubIntent;
  readonly challenge: string;
  readonly returnPort: number;
  readonly deviceName: string;
  readonly sessionToken: string | null;
  readonly expiresAt: number;
};

type Returned = Attempt & { readonly profile: GitHubProfile };

function keep<A extends { readonly expiresAt: number }>(
  entries: Map<string, A>,
  key: string,
  entry: A,
): void {
  const now = Date.now();

  for (const [known, { expiresAt }] of entries)
    if (expiresAt <= now || entries.size >= attemptLimit) entries.delete(known);

  entries.set(hashSecret(key), entry);
}

function take<A extends { readonly expiresAt: number }>(
  entries: Map<string, A>,
  key: string,
): A | null {
  const entry = entries.get(hashSecret(key));

  entries.delete(hashSecret(key));

  return entry && entry.expiresAt > Date.now() ? entry : null;
}

export class GitHubAttempts {
  private readonly started = new Map<string, Attempt>();
  private readonly returned = new Map<string, Returned>();

  constructor(private readonly config: GitHubConfig) {}

  start(request: GitHubAttemptRequest, sessionToken: string | null): string {
    const state = newSecret();

    keep(this.started, state, {
      ...request,
      sessionToken,
      expiresAt: Date.now() + attemptLifetimeMs,
    });

    return githubAuthorizeUrl(this.config, state);
  }

  async callback(query: URLSearchParams): Promise<string | null> {
    const attempt = take(this.started, query.get("state") ?? "");

    if (!attempt) return null;

    const back = (result: { code: string } | { error: TeamErrorCode }) =>
      `http://127.0.0.1:${attempt.returnPort}${githubReturnPath}?${new URLSearchParams(result)}`;

    const authorization = query.get("code");

    if (!authorization)
      return back({
        error: query.get("error") === "access_denied" ? "github-cancelled" : "github-failed",
      });

    return githubProfile(this.config, authorization).then(
      (profile) => {
        const code = newSecret();

        keep(this.returned, code, { ...attempt, profile });

        return back({ code });
      },
      () => back({ error: "github-failed" }),
    );
  }

  finish(code: string, verifier: string): Returned {
    const attempt = take(this.returned, code);

    if (!attempt || !sameSecret(challengeOf(verifier), attempt.challenge))
      throw new TeamError("github-failed");

    return attempt;
  }
}

const challengeOf = (verifier: string): string =>
  Buffer.from(hashSecret(verifier), "hex").toString("base64url");
