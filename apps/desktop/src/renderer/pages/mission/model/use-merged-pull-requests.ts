import { mergedMission, mergedStep, type MergedPullRequest } from "@chef/client-runtime/work-done";
import type { Mission } from "@chef/domain";
import { useEffect, useMemo, useState } from "react";

import { useDesktopState } from "../../../shared/api";
import { pullRequestsFreshFor, usePullRequestStore, workspacesKey } from "../../../shared/model";

const none: ReadonlyArray<MergedPullRequest> = [];

const storageKey = (missionId: string) => `chef.dismissed-merged:${missionId}`;

export function useMergedPullRequests(mission: Mission): {
  merged: ReadonlyArray<MergedPullRequest>;
  dismiss(): void;
} {
  const { view } = useDesktopState();
  const working =
    view.status !== "ready" ||
    view.snapshot.activity.some((entry) => entry.missionId === mission.id);

  const workspaces = workspacesKey(mission);
  const load = usePullRequestStore((store) => store.missions[mission.id]);
  const current = load?.workspaces === workspaces ? load : undefined;
  const stale = current?.stale ?? true;
  const pullRequests = current?.pullRequests;
  const idle = !working && mission.archivedAt === null;
  const merged = useMemo(
    () => (idle && pullRequests ? mergedMission(pullRequests) : none),
    [idle, pullRequests],
  );

  const step = mergedStep(merged);
  const [dismissed, setDismissed] = useState(() => ({
    missionId: mission.id,
    step: localStorage.getItem(storageKey(mission.id)),
  }));

  if (dismissed.missionId !== mission.id)
    setDismissed({
      missionId: mission.id,
      step: localStorage.getItem(storageKey(mission.id)),
    });

  useEffect(() => {
    if (idle && workspaces && stale)
      usePullRequestStore.getState().load(mission.id, workspaces, pullRequestsFreshFor);
  }, [mission.id, workspaces, idle, stale]);

  return {
    merged: dismissed.step === step ? none : merged,
    dismiss: () => {
      localStorage.setItem(storageKey(mission.id), step);
      setDismissed({ missionId: mission.id, step });
    },
  };
}
