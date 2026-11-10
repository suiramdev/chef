import { ForgeRepository, type ForgeProvider } from "@chef/domain";
import type { ForgePage, ForgeQuery } from "@chef/protocol";
import { Effect, Schema } from "effect";

import { runPromise } from "../shared/errors";
import {
  forgeApi,
  GitHubRepository,
  githubRepository,
  GitLabRepository,
  gitlabRepository,
} from "./api";
import { listGiteaRepositories, repositoryFromGitea } from "./gitea";

export function listForgeRepositories(query: ForgeQuery): Promise<ForgePage> {
  if (query.provider === "gitea" || query.provider === "forgejo")
    return runPromise(listGiteaRepositories(query.provider, query));

  const { provider, hostname, page } = query;
  const listing =
    provider === "github"
      ? Effect.all(
          [
            forgeApi(Schema.Struct({ login: Schema.String }), provider, hostname, "user"),
            forgeApi(
              Schema.Array(GitHubRepository),
              provider,
              hostname,
              `user/repos?affiliation=owner,collaborator,organization_member&sort=updated&per_page=100&page=${page}`,
            ),
          ],
          { concurrency: "unbounded" },
        ).pipe(
          Effect.map(([user, rows]) => ({
            account: user.login,
            repositories: rows.map(githubRepository),
          })),
        )
      : Effect.all(
          [
            forgeApi(Schema.Struct({ username: Schema.String }), provider, hostname, "user"),
            forgeApi(
              Schema.Array(GitLabRepository),
              provider,
              hostname,
              `projects?membership=true&simple=true&order_by=last_activity_at&per_page=100&page=${page}`,
            ),
          ],
          { concurrency: "unbounded" },
        ).pipe(
          Effect.map(([user, rows]) => ({
            account: user.username,
            repositories: rows.map((row) => gitlabRepository(row, hostname)),
          })),
        );

  return runPromise(
    listing.pipe(
      Effect.map(({ account, repositories }) => ({
        account,
        repositories,
        nextPage: repositories.length === 100 ? page + 1 : null,
      })),
    ),
  );
}

export function repositoryFromForge(provider: ForgeProvider, url: URL): Promise<ForgeRepository> {
  if (provider === "gitea" || provider === "forgejo")
    return runPromise(repositoryFromGitea(provider, url));

  const fullName = url.pathname
    .replace(/^\//, "")
    .replace(/\.git\/?$/, "")
    .replace(/\/$/, "");

  return runPromise(
    provider === "github"
      ? forgeApi(GitHubRepository, provider, url.hostname, `repos/${fullName}`, 1500).pipe(
          Effect.map(githubRepository),
        )
      : forgeApi(
          GitLabRepository,
          provider,
          url.hostname,
          `projects/${encodeURIComponent(fullName)}`,
          1500,
        ).pipe(Effect.map((repository) => gitlabRepository(repository, url.hostname))),
  );
}
