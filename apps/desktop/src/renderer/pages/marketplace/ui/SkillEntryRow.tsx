import { outdated, type SkillEntry, skillsInstall } from "@chef/client-runtime/marketplace-entries";
import type { MarketplaceCatalog } from "@chef/domain";
import { Badge } from "@chef/ui/components/badge";
import { Link } from "@tanstack/react-router";

import { packIcon, skillIcon } from "../config/icons";
import { entryKey, installSkills } from "../model/actions";
import { useMarketplaceStore } from "../model/store";
import { EntryAction, EntryIcon, EntryRow } from "./MarketplaceLayout";
import { useEntryUpdate } from "./UpdateEntryDialog";

export function SkillEntryRow({
  catalog,
  entry,
}: {
  catalog: MarketplaceCatalog;
  entry: SkillEntry;
}) {
  const { start, dialog } = useEntryUpdate();
  const install = skillsInstall(catalog, entry.slug);
  const busy = useMarketplaceStore((state) => state.running.has(entryKey(entry.kind, entry.slug)));

  return (
    <EntryRow
      media={<EntryIcon icon={entry.kind === "pack" ? packIcon : skillIcon(entry.category)} />}
      name={entry.slug}
      badges={entry.kind === "pack" && <Badge variant="secondary">Pack</Badge>}
      description={entry.summary}
      link={(children, className) => (
        <Link to="/marketplace/skills/$name" params={{ name: entry.slug }} className={className}>
          {children}
        </Link>
      )}
    >
      <EntryAction
        name={entry.slug}
        installed={install !== undefined}
        update={outdated(entry, install)}
        busy={busy}
        onInstall={() => void installSkills(entry.kind, entry.slug)}
        onUpdate={() =>
          start({
            kind: entry.kind,
            slug: entry.slug,
            name: entry.slug,
            version: entry.version,
            edited: install?.edited ?? [],
          })
        }
      />
      {dialog}
    </EntryRow>
  );
}
