import type { MarketplaceCategory } from "@chef/domain";
import type { ReactNode } from "react";

import { CategoryFilterView, CategoryLink, CategorySection } from "./CategoryFilterView";

type Categorized = { readonly slug: string; readonly category: string };

const previewed = 6;

export function CategorizedEntries<Entry extends Categorized>({
  section,
  categories,
  selected,
  entries,
  children,
}: {
  section: "agents" | "skills";
  categories: ReadonlyArray<MarketplaceCategory>;
  selected: string | undefined;
  entries: ReadonlyArray<Entry>;
  children(entry: Entry): ReactNode;
}) {
  const groups = categories
    .map((category) => ({
      ...category,
      entries: entries.filter((entry) => entry.category === category.slug),
    }))
    .filter((group) => group.entries.length > 0);

  const current = groups.find((group) => group.slug === selected);

  return (
    <>
      <CategoryFilterView>
        {[{ slug: undefined, label: "All", entries }, ...groups].map((group) => (
          <CategoryLink
            key={group.slug ?? "all"}
            section={section}
            category={group.slug}
            label={group.label}
            count={group.entries.length}
            active={group.slug === current?.slug}
          />
        ))}
      </CategoryFilterView>
      {(current ? [current] : groups).map((group) => {
        const more = !current && group.entries.length > previewed;

        return (
          <CategorySection
            key={group.slug}
            section={section}
            category={group.slug}
            label={group.label}
            count={group.entries.length}
            more={more}
          >
            {(more ? group.entries.slice(0, previewed) : group.entries).map(children)}
          </CategorySection>
        );
      })}
    </>
  );
}
