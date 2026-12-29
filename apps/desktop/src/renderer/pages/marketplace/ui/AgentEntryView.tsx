import type { AgentAvatarId } from "@chef/domain";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { EntryAvatar, EntryRow } from "./MarketplaceLayout";

export function AgentEntryView({
  slug,
  avatar,
  name,
  summary,
  installing,
  children,
}: {
  slug: string;
  avatar: AgentAvatarId;
  name: string;
  summary: string;
  installing: boolean;
  children: ReactNode;
}) {
  return (
    <EntryRow
      media={<EntryAvatar avatar={avatar} installing={installing} />}
      name={name}
      description={summary}
      link={(label, className) => (
        <Link to="/marketplace/agents/$slug" params={{ slug }} className={className}>
          {label}
        </Link>
      )}
    >
      {children}
    </EntryRow>
  );
}
