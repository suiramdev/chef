import { forgeMarks } from "@chef/client-runtime/forge-marks";
import type { ForgeProvider } from "@chef/domain";
import { IconKnowledge } from "@pixilui/icons/react/knowledge";
import { useState } from "react";

export function RepositoryIconView({
  avatarUrl,
  provider,
}: {
  avatarUrl?: string | null;
  provider?: ForgeProvider | null;
}) {
  const [failedAvatar, setFailedAvatar] = useState<string>();

  if (avatarUrl && failedAvatar !== avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setFailedAvatar(avatarUrl)}
        className="size-5 shrink-0 rounded-sm object-cover"
      />
    );
  }

  if (provider)
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="currentColor"
        className="size-4 shrink-0 text-muted-foreground"
      >
        <path d={forgeMarks[provider]} />
      </svg>
    );

  return <IconKnowledge aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />;
}
