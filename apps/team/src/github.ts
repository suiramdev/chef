import { Schema } from "effect";

import { TeamError } from "./errors";
import type { GitHubConfig } from "./options";
import type { GitHubIdentity } from "./store";

const requestTimeoutMs = 10_000;

const AccessToken = Schema.Struct({ access_token: Schema.String });

const User = Schema.Struct({
  id: Schema.Int,
  login: Schema.String,
  name: Schema.NullOr(Schema.String),
});

const Emails = Schema.Array(
  Schema.Struct({ email: Schema.String, primary: Schema.Boolean, verified: Schema.Boolean }),
);

export type GitHubProfile = {
  readonly identity: GitHubIdentity;
  readonly name: string;
  readonly verifiedEmails: ReadonlyArray<string>;
};

export function githubAuthorizeUrl(config: GitHubConfig, state: string): string {
  const url = new URL("/login/oauth/authorize", config.webUrl);

  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.callbackUrl,
    scope: "user:email",
    state,
  }).toString();

  return url.toString();
}

async function fetchJson<S extends Schema.Decoder<unknown>>(
  url: string,
  init: RequestInit,
  schema: S,
): Promise<S["Type"]> {
  const response = await fetch(url, {
    ...init,
    redirect: "error",
    signal: AbortSignal.timeout(requestTimeoutMs),
  });

  if (!response.ok) throw new TeamError("github-failed");

  return Schema.decodeUnknownSync(schema)(await response.json());
}

async function readProfile(config: GitHubConfig, code: string): Promise<GitHubProfile> {
  const granted = await fetchJson(
    `${config.webUrl}/login/oauth/access_token`,
    {
      method: "POST",
      headers: { Accept: "application/json" },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: config.callbackUrl,
        code,
      }),
    },
    AccessToken,
  );

  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${granted.access_token}`,
    "User-Agent": "chef-team",
  };

  const [user, emails] = await Promise.all([
    fetchJson(`${config.apiUrl}/user`, { headers }, User),
    fetchJson(`${config.apiUrl}/user/emails?per_page=100`, { headers }, Emails),
  ]);

  return {
    identity: { id: user.id, login: user.login },
    name: (user.name?.trim() || user.login).slice(0, 64),
    verifiedEmails: emails
      .filter((entry) => entry.verified)
      .toSorted((left, right) => Number(right.primary) - Number(left.primary))
      .map((entry) => entry.email),
  };
}

export function githubProfile(config: GitHubConfig, code: string): Promise<GitHubProfile> {
  return readProfile(config, code).catch(() => {
    throw new TeamError("github-failed");
  });
}
