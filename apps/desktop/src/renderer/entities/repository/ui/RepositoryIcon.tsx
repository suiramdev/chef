import type { Repository } from "@chef/domain";

import { RepositoryIconView } from "./RepositoryIconView";

export function RepositoryIcon({
  repository,
}: {
  repository?: Pick<Repository, "avatarUrl" | "provider">;
}) {
  return <RepositoryIconView avatarUrl={repository?.avatarUrl} provider={repository?.provider} />;
}
