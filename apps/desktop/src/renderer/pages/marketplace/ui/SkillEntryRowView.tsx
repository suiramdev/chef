import { Badge } from "@chef/ui/components/badge";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { EntryRow, SkillEntryIcon } from "./MarketplaceLayout";

export function SkillEntryRowView({
  slug,
  kind,
  category,
  summary,
  children,
}: {
  slug: string;
  kind: "skill" | "pack";
  category: string;
  summary: string;
  children: ReactNode;
}) {
  return (
    <EntryRow
      media={<SkillEntryIcon kind={kind} category={category} />}
      name={slug}
      badges={kind === "pack" && <Badge variant="secondary">Pack</Badge>}
      description={summary}
      link={(label, className) => (
        <Link to="/marketplace/skills/$name" params={{ name: slug }} className={className}>
          {label}
        </Link>
      )}
    >
      {children}
    </EntryRow>
  );
}
