import type { MarketplaceCatalog } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { useDesktopState } from "../../../shared/api";
import { hosted, useMarketplaceStore } from "../model/store";
import { Loaded } from "./MarketplaceLayout";

export function MissingEntry({
  section,
  children,
}: {
  section: "agents" | "skills" | "connectors" | "plugins";
  children(catalog: MarketplaceCatalog): ReactNode;
}) {
  const { view } = useDesktopState();
  const catalog = useMarketplaceStore((state) => state.catalog);

  if (view.status !== "ready") return null;

  const details = catalog.status === "ready" && children(catalog.value);

  if (details) return details;

  const listed = section === "connectors" ? catalog : hosted(catalog);

  if (listed.status !== "ready")
    return (
      <div className="mx-auto w-full max-w-4xl px-6 pt-12">
        <Loaded
          resource={listed}
          title="Couldn’t load the Marketplace"
          retry={() => useMarketplaceStore.getState().retryCatalog()}
        >
          {() => null}
        </Loaded>
      </div>
    );

  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>
          <h1>Not in the Marketplace</h1>
        </EmptyTitle>
        <EmptyDescription>It was removed, or its name changed.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" render={<Link to={`/marketplace/${section}`} />}>
          Browse the Marketplace
        </Button>
      </EmptyContent>
    </Empty>
  );
}
