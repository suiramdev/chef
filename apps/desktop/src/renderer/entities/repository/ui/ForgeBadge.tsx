import type { ForgeProvider } from "@chef/domain";
import { Badge } from "@chef/ui/components/badge";
import { IconPullRequest } from "@pixilui/icons/react/pull-request";

import { forgeCopy, forgeKind } from "../../../shared/lib/forge-copy";
import { RepositoryIcon } from "./RepositoryIcon";

export function ForgeBadge({ provider }: { provider: ForgeProvider | null | undefined }) {
  const kind = forgeKind(provider);

  return (
    <Badge variant="outline">
      {kind === "unknown" ? (
        <IconPullRequest aria-hidden="true" />
      ) : (
        <RepositoryIcon repository={{ provider: kind, avatarUrl: null }} />
      )}
      {forgeCopy(kind).badge}
    </Badge>
  );
}
