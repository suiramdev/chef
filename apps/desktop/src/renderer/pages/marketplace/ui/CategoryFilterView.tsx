import { Button } from "@chef/ui/components/button";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { EntrySection } from "./MarketplaceLayout";

type CategorizedSection = "agents" | "skills";

export function CategoryFilterView({ children }: { children: ReactNode }) {
  return (
    <nav aria-label="Categories" className="flex flex-wrap gap-1.5">
      {children}
    </nav>
  );
}

export function CategoryLink({
  section,
  category,
  label,
  count,
  active,
}: {
  section: CategorizedSection;
  category: string | undefined;
  label: string;
  count: number;
  active: boolean;
}) {
  return (
    <Button
      variant={active ? "secondary" : "outline"}
      size="sm"
      aria-current={active ? "true" : undefined}
      render={<Link to={`/marketplace/${section}`} search={category ? { category } : {}} replace />}
    >
      {label}
      <span className="text-muted-foreground tabular-nums">{count}</span>
    </Button>
  );
}

export function CategorySection({
  section,
  category,
  label,
  count,
  more,
  children,
}: {
  section: CategorizedSection;
  category: string;
  label: string;
  count: number;
  more: boolean;
  children: ReactNode;
}) {
  return (
    <EntrySection
      title={label}
      count={count}
      action={
        more && (
          <Button
            variant="ghost"
            size="sm"
            aria-label={`See all ${label}`}
            render={<Link to={`/marketplace/${section}`} search={{ category }} replace />}
          >
            See all
          </Button>
        )
      }
    >
      {children}
    </EntrySection>
  );
}
