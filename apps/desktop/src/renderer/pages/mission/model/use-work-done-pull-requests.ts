import type { Mission, WorkspacePullRequest } from "@chef/domain";
import { useEffect, useState } from "react";

import { useDesktopState } from "../../../shared/api";
import { pullRequestsFreshFor, usePullRequestStore, workspacesKey } from "../../../shared/model";

const none: ReadonlyArray<WorkspacePullRequest> = [];

export function useWorkDonePullRequests(
  mission: Mission,
  workDoneMessageId: string | null,
): ReadonlyArray<WorkspacePullRequest> {
  const { view } = useDesktopState();
  const working =
    view.status !== "ready" ||
    view.snapshot.activity.some((entry) => entry.missionId === mission.id);

  const finished = working || mission.archivedAt !== null ? null : workDoneMessageId;
  const workspaces = workspacesKey(mission);
  const load = usePullRequestStore((store) => store.missions[mission.id]);
  const current = load?.workspaces === workspaces ? load : undefined;
  const stale = current?.stale ?? true;
  const settled = current !== undefined && !current.loading && !current.error;
  const [asked, setAsked] = useState<string | null>(null);
  const [checked, setChecked] = useState<string | null>(null);

  useEffect(() => {
    if (!finished || !workspaces) return;

    if (stale || asked !== finished) {
      usePullRequestStore.getState().load(mission.id, workspaces, pullRequestsFreshFor);
      setAsked(finished);
    } else if (settled) setChecked(finished);
  }, [mission.id, workspaces, finished, stale, settled, asked]);

  return finished !== null && checked === finished ? (current?.pullRequests ?? none) : none;
}
