import { agentLine } from "@chef/client-runtime/agent-line";
import { listedMissions } from "@chef/client-runtime/listed-missions";
import { missionOwner } from "@chef/client-runtime/mission-owner";
import { activityPeriod, activityPeriods } from "@chef/client-runtime/relative-time";
import {
  isMissionUnread,
  type Mission,
  missionActivityStatuses,
  type Project,
  type PullRequest,
} from "@chef/domain";

import type { EnvironmentView } from "./environments";
import type { Preferences } from "./preferences";
import { pullRequestOf } from "./pull-requests";

export type MissionStatus = "attention" | "busy" | "unread" | "idle";

export type MissionItem = {
  readonly id: string;
  readonly environment: EnvironmentView;
  readonly mission: Mission;
  readonly status: MissionStatus;
  readonly meta: string;
  readonly project: string;
  readonly nested: boolean;
  readonly pullRequest: PullRequest | null;
};

export type MissionSection = {
  readonly id: string;
  readonly title: string;
  readonly server: string | null;
  readonly project: Project | null;
  readonly environment: EnvironmentView | null;
  readonly items: ReadonlyArray<MissionItem>;
};

const outside = "No project";

const commandTools = new Set(["Bash", "bash"]);

function waitingText(environment: EnvironmentView, mission: Mission, owner: string | null): string {
  const waiting = environment.snapshot?.waitingApprovals.find(
    (approval) => approval.missionId === mission.id,
  );

  if (!waiting) return "Needs your approval";
  if (waiting.questions?.length) return agentLine(owner, "has a question");
  if (waiting.credentials) return agentLine(owner, "needs a credential");
  if (commandTools.has(waiting.toolName)) return agentLine(owner, "wants to run a command");

  return agentLine(owner, "needs your approval");
}

function itemsOf(environment: EnvironmentView): ReadonlyArray<MissionItem> {
  const { snapshot } = environment;

  if (!snapshot) return [];
  const statuses = missionActivityStatuses(snapshot.activity);
  const projects = new Map(snapshot.projects.map((project) => [project.id, project.name]));

  return listedMissions(snapshot).map((mission) => {
    const owner = missionOwner(mission, snapshot.bots)?.name ?? null;
    const activity = statuses.get(mission.id);
    const unread = isMissionUnread(mission, snapshot.threads);
    const status: MissionStatus =
      activity === "awaiting-approval"
        ? "attention"
        : activity
          ? "busy"
          : unread
            ? "unread"
            : "idle";

    return {
      id: `${environment.key}:${mission.id}`,
      environment,
      mission,
      status,
      project: mission.projectId ? (projects.get(mission.projectId) ?? outside) : outside,
      nested: false,
      pullRequest: pullRequestOf(environment.key, mission.id),
      meta: {
        attention: () => waitingText(environment, mission, owner),
        busy: () => agentLine(owner, "is working"),
        unread: () => "Finished since you last looked",
        idle: () => owner ?? "Ready",
      }[status](),
    };
  });
}

const newestFirst = (left: MissionItem, right: MissionItem) =>
  right.mission.lastActivityAt.localeCompare(left.mission.lastActivityAt);

function nest(items: ReadonlyArray<MissionItem>): ReadonlyArray<MissionItem> {
  const listed = new Set(items.map((item) => item.mission.id));
  const parentOf = ({ mission }: MissionItem) =>
    mission.parentMissionId && listed.has(mission.parentMissionId) ? mission.parentMissionId : null;

  const under = (parent: string): ReadonlyArray<MissionItem> =>
    items
      .filter((item) => parentOf(item) === parent)
      .flatMap((item) => [{ ...item, nested: true }, ...under(item.mission.id)]);

  return items
    .filter((item) => parentOf(item) === null)
    .flatMap((item) => [item, ...under(item.mission.id)]);
}

const pullRequestGroups = ["Open", "Draft", "Merged", "Closed"] as const;

const statusGroups: Record<MissionStatus, string> = {
  attention: "Waiting for approval",
  busy: "In progress",
  unread: "Completed",
  idle: "Completed",
};

function plain(
  titles: ReadonlyArray<string>,
  items: ReadonlyArray<MissionItem>,
  titleOf: (item: MissionItem) => string,
): ReadonlyArray<MissionSection> {
  return titles
    .map((title) => ({
      id: title,
      title,
      server: null,
      project: null,
      environment: null,
      items: items.filter((item) => titleOf(item) === title).toSorted(newestFirst),
    }))
    .filter((section) => section.items.length > 0);
}

export function missionSections(
  all: ReadonlyArray<EnvironmentView>,
  {
    grouping,
    server,
    now,
  }: {
    readonly grouping: Preferences["grouping"];
    readonly server: string | null;
    readonly now: number;
  },
): ReadonlyArray<MissionSection> {
  const environments = all.filter((environment) => server === null || environment.key === server);
  const items = environments.flatMap(itemsOf);
  const attention = items.filter((item) => item.status === "attention").toSorted(newestFirst);
  const rest = items.filter((item) => item.status !== "attention");
  const first: ReadonlyArray<MissionSection> =
    attention.length === 0
      ? []
      : [
          {
            id: "needs-you",
            title: "Needs you",
            server: null,
            project: null,
            environment: null,
            items: attention,
          },
        ];

  if (grouping === "activity")
    return [
      ...first,
      ...plain(activityPeriods, rest, ({ mission }) => activityPeriod(mission.lastActivityAt, now)),
    ];

  if (grouping === "status")
    return [
      ...first,
      ...plain(["In progress", "Completed"], rest, ({ status }) => statusGroups[status]),
    ];

  if (grouping === "pull-request")
    return [
      ...first,
      ...plain([...pullRequestGroups, "No pull request"], rest, ({ pullRequest }) =>
        pullRequest
          ? (pullRequestGroups.find((group) => group.toLowerCase() === pullRequest.state) ?? "Open")
          : "No pull request",
      ),
    ];

  const several = all.length > 1;

  const groups = environments.flatMap((environment) => {
    const own = rest.filter((item) => item.environment.key === environment.key);
    const projects = (environment.snapshot?.projects ?? []).filter(
      (project) => project.archivedAt === null,
    );

    return [null, ...projects].flatMap((project) => {
      const id = project?.id ?? null;
      const listed = own.filter(({ mission }) => mission.projectId === id).toSorted(newestFirst);

      return listed.length === 0 && id === null
        ? []
        : [
            {
              id: `${environment.key}:${id}`,
              title: project?.name ?? outside,
              server: several ? environment.label : null,
              project,
              environment,
              items: nest(listed),
            },
          ];
    });
  });

  return [...first, ...groups];
}

export const attentionCount = (all: ReadonlyArray<EnvironmentView>): number =>
  all.reduce((count, { snapshot }) => {
    if (!snapshot) return count;
    const listed = new Set(listedMissions(snapshot).map((mission) => mission.id));
    const waiting = snapshot.waitingApprovals
      .map((approval) => approval.missionId)
      .filter((missionId) => missionId === null || listed.has(missionId));

    return count + new Set(waiting).size;
  }, 0);
