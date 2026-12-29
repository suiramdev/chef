import { outdated, type SkillEntry, skillsInstall } from "@chef/client-runtime/marketplace-entries";
import type { MarketplaceCatalog } from "@chef/domain";

import { entryKey, installSkills } from "../model/actions";
import { useMarketplaceStore } from "../model/store";
import { EntryAction } from "./MarketplaceLayout";
import { SkillEntryRowView } from "./SkillEntryRowView";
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
    <SkillEntryRowView
      slug={entry.slug}
      kind={entry.kind}
      category={entry.category}
      summary={entry.summary}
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
    </SkillEntryRowView>
  );
}
