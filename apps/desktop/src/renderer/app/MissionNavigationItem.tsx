import { forgeCopy } from "@chef/client-runtime/forge-copy";
import { missionOwner } from "@chef/client-runtime/mission-owner";
import type { Mission, MissionActivity, PullRequest, WorkspacePullRequest } from "@chef/domain";
import { useSidebar } from "@chef/ui/components/sidebar";
import type { SpeckState } from "@chef/ui/components/speck";
import { useEffect, useId } from "react";

import { missionStatus } from "../entities/mission";
import { useDesktopState } from "../shared/api";
import { usePullRequestStore, workspacesKey } from "../shared/model";
import { MissionBadges, useHasMissionBadges } from "../shared/plugins";
import {
  MissionContextMenuItems,
  MissionDropdownMenuItems,
  useMissionMenu,
} from "../widgets/mission-actions";
import { MissionHoverCard } from "./MissionHoverCard";
import { MissionNavigationItemView, PullRequestIconView } from "./MissionNavigationItemView";
import { pullRequestStates } from "./pull-request-state";
import { useSidebarSelection } from "./sidebar-selection";
import { SelectionMenuItems } from "./SidebarSelection";

type ActivityStatus = MissionActivity["status"];

type FoundPullRequest = PullRequest & { provider: WorkspacePullRequest["provider"] };

function useMissionPullRequests(mission: Mission): ReadonlyArray<WorkspacePullRequest> {
  const workspaces = workspacesKey(mission);
  const load = usePullRequestStore((store) => store.missions[mission.id]);
  const stale = !load || load.workspaces !== workspaces || load.stale;

  useEffect(() => {
    if (workspaces && stale) usePullRequestStore.getState().load(mission.id, workspaces);
  }, [mission.id, workspaces, stale]);

  return load?.workspaces === workspaces ? (load.pullRequests ?? []) : [];
}

const foundPullRequests = (
  entries: ReadonlyArray<WorkspacePullRequest>,
): ReadonlyArray<FoundPullRequest> =>
  entries.flatMap((entry) =>
    entry.result.status === "found"
      ? [{ ...entry.result.pullRequest, provider: entry.provider }]
      : [],
  );

// SAFETY: a row shows only the Mission's status glyph, title and first change request; its hover card and accessible description spell out the owner, repositories and the reason it needs attention.
export function MissionNavigationItem({
  mission,
  activity,
  current,
  projectLabel,
  startedOpen,
  onStartedOpenChange,
}: {
  mission: Mission;
  activity: ActivityStatus | undefined;
  current: boolean;
  // SAFETY: a list mixing Missions of several Projects names each one's Project in its accessible description.
  projectLabel?: string;
  startedOpen?: boolean;
  onStartedOpenChange?(open: boolean): void;
}) {
  const { setOpenMobile } = useSidebar();
  const { selected, bulk } = useSidebarSelection(`mission:${mission.id}`);
  const badgesId = useId();
  const hasBadges = useHasMissionBadges();
  const workspacePullRequests = useMissionPullRequests(mission);
  const pullRequests = foundPullRequests(workspacePullRequests);
  const { view, server } = useDesktopState();
  const menu = useMissionMenu(mission);
  const { unread } = menu;
  const offline = server !== null && server.status !== "connected";
  const owner = view.status === "ready" ? missionOwner(mission, view.snapshot.bots) : undefined;
  const ownedBy = owner && `Owned by ${owner.name}`;
  const status = missionStatus(activity !== undefined);
  const attention =
    activity === "awaiting-approval"
      ? "Waiting for your approval"
      : unread && !current && !activity
        ? "Finished since you last looked"
        : undefined;

  const glyph: SpeckState =
    activity === "awaiting-approval"
      ? "attention"
      : activity
        ? "busy"
        : attention
          ? "unread"
          : "idle";

  const [pullRequest] = pullRequests;
  const pullRequestLabel = pullRequest
    ? `${forgeCopy(pullRequest.provider).Request} ${pullRequestStates[pullRequest.state].label.toLowerCase()}`
    : "No pull request";

  const description = [
    projectLabel,
    mission.name,
    server && (offline ? `${server.name} is offline` : `On ${server.name}`),
    ownedBy,
    status,
    pullRequestLabel,
    attention,
    selected && "Selected",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <MissionNavigationItemView
      missionId={mission.id}
      name={mission.name}
      state={glyph}
      current={current}
      selected={selected}
      attention={attention !== undefined}
      offline={offline}
      serverName={server?.name}
      ownerName={owner?.name}
      description={description}
      quickArchiveLabel={menu.quickArchiveLabel}
      badges={<MissionBadges mission={mission} id={badgesId} icons />}
      badgesId={hasBadges ? badgesId : undefined}
      pullRequestIcon={
        pullRequest && (
          <PullRequestIconView state={pullRequest.state} mergeable={pullRequest.mergeable} />
        )
      }
      hoverCard={
        <MissionHoverCard
          mission={mission}
          state={glyph}
          owner={owner}
          pullRequests={workspacePullRequests}
        />
      }
      contextMenu={
        bulk ? <SelectionMenuItems /> : <MissionContextMenuItems mission={mission} menu={menu} />
      }
      dropdownMenu={<MissionDropdownMenuItems mission={mission} menu={menu} />}
      dialogs={menu.dialogs}
      startedOpen={startedOpen}
      onStartedOpenChange={onStartedOpenChange}
      onOpen={() => setOpenMobile(false)}
      onArchive={menu.archiveClick.onClick}
      onArchiveContextMenu={menu.archiveClick.onContextMenu}
    />
  );
}
