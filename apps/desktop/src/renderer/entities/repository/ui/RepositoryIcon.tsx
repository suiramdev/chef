import { forgeMarks } from "@chef/client-runtime/forge-marks";
import type { Repository } from "@chef/domain";
import { IconKnowledge } from "@pixilui/icons/react/knowledge";
import { useState } from "react";

export function RepositoryIcon({
  repository,
}: {
  repository?: Pick<Repository, "avatarUrl" | "provider">;
}) {
  const [failedAvatar, setFailedAvatar] = useState<string>();

  if (repository?.avatarUrl && failedAvatar !== repository.avatarUrl) {
    return (
      <img
        src={repository.avatarUrl}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setFailedAvatar(repository.avatarUrl ?? undefined)}
        className="size-5 shrink-0 rounded-sm object-cover"
      />
    );
  }

  if (repository?.provider)
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="currentColor"
        className="size-4 shrink-0 text-muted-foreground"
      >
        <path d={forgeMarks[repository.provider]} />
      </svg>
    );

  return <IconKnowledge aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />;
}
