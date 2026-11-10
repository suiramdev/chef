import { ForgeRepository } from "@chef/domain";
import { Effect, Schema } from "effect";

import { hasErrorCode, isSystemError } from "../shared/errors";
import { ToolError, execute } from "./cli-tools";

export const GitHubRepository = Schema.Struct({
  name: Schema.String,
  full_name: Schema.String,
  html_url: Schema.String,
  owner: Schema.Struct({ login: Schema.String, avatar_url: Schema.NullOr(Schema.String) }),
});

export type GitHubRepository = typeof GitHubRepository.Type;

export const GitLabRepository = Schema.Struct({
  name: Schema.String,
  path_with_namespace: Schema.String,
  web_url: Schema.String,
  namespace: Schema.Struct({ full_path: Schema.String, avatar_url: Schema.NullOr(Schema.String) }),
});

export type GitLabRepository = typeof GitLabRepository.Type;

export function forgeApi<A, I>(
  schema: Schema.Codec<A, I>,
  provider: "github" | "gitlab",
  hostname: string,
  endpoint: string,
  timeout = 25000,
): Effect.Effect<A, ToolError | Schema.SchemaError> {
  const cli = provider === "github" ? "gh" : "glab";

  return Effect.tryPromise({
    try: async () => {
      const { stdout } = await execute(
        cli,
        ["api", "--hostname", hostname, "--method", "GET", endpoint],
        {
          encoding: "utf8",
          timeout,
          maxBuffer: 8 * 1024 * 1024,
          env: { ...process.env, GH_PROMPT_DISABLED: "1", GLAB_CHECK_UPDATE: "false" },
        },
      );

      return JSON.parse(stdout);
    },
    catch: (cause) =>
      new ToolError(
        hasErrorCode(cause, "ENOENT")
          ? `${cli} isn't installed. Check Settings or use a Git URL.`
          : provider === "github" && isSystemError(cause) && cause.code === 4
            ? `Sign in with gh auth login to browse your repositories on ${hostname}.`
            : `Couldn't reach ${hostname}. Check your connection and authenticate with ${cli} auth login.`,
      ),
  }).pipe(Effect.flatMap(Schema.decodeUnknownEffect(schema)));
}

export function githubRepository(repository: GitHubRepository): ForgeRepository {
  return {
    name: repository.name,
    fullName: repository.full_name,
    url: repository.html_url,
    owner: repository.owner.login,
    avatarUrl: repository.owner.avatar_url,
  };
}

export function gitlabRepository(repository: GitLabRepository, hostname: string): ForgeRepository {
  const avatar = repository.namespace.avatar_url;

  return {
    name: repository.name,
    fullName: repository.path_with_namespace,
    url: repository.web_url,
    owner: repository.namespace.full_path,
    avatarUrl: avatar ? new URL(avatar, `https://${hostname}`).href : null,
  };
}
