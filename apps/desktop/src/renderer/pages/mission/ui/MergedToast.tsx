import { changeRequestReference, forgeCopy, forgeKindOf } from "@chef/client-runtime/forge-copy";
import type { MergedPullRequest } from "@chef/client-runtime/work-done";
import type { Mission } from "@chef/domain";
import { useState } from "react";

import { useArchiveMission } from "../../../features/archive-mission";
import { DeleteMissionDialog } from "../../../features/delete-mission";
import { MergedToastView } from "./MergedToastView";

function mergedTitle(merged: ReadonlyArray<MergedPullRequest>): string {
  const [first] = merged;

  return first && merged.length === 1
    ? `${forgeCopy(first.provider).Request} ${changeRequestReference(first.provider, first.pullRequest.number)} is merged.`
    : `${merged.length} ${forgeCopy(forgeKindOf(merged.map(({ provider }) => provider))).requests} are merged.`;
}

export function MergedToast({
  mission,
  merged,
  onDismiss,
}: {
  mission: Mission;
  merged: ReadonlyArray<MergedPullRequest>;
  onDismiss: () => void;
}) {
  const { archive, pending } = useArchiveMission(mission);
  const [deleting, setDeleting] = useState(false);

  return (
    <MergedToastView
      title={mergedTitle(merged)}
      pending={pending}
      onDismiss={onDismiss}
      onDelete={() => setDeleting(true)}
      onArchive={() => void archive()}
    >
      <DeleteMissionDialog mission={mission} open={deleting} onOpenChange={setDeleting} />
    </MergedToastView>
  );
}
