import type { MarketplaceCatalog } from "@chef/domain";
import type { ReactNode } from "react";

import { useDesktopState } from "../../../shared/api";
import { hosted, useMarketplaceStore } from "../model/store";
import { Loaded } from "./MarketplaceLayout";
import { LoadingEntryView, MissingEntryView } from "./MissingEntryView";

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
      <LoadingEntryView>
        <Loaded
          resource={listed}
          title="Couldn’t load the Marketplace"
          retry={() => useMarketplaceStore.getState().retryCatalog()}
        >
          {() => null}
        </Loaded>
      </LoadingEntryView>
    );

  return <MissingEntryView section={section} />;
}
