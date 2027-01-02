import {
  isMissionUnread,
  isThreadUnread,
  type AgentChatActivity,
  type Bot,
  type Mission,
  type MissionActivity,
  type Project,
  type Thread,
  type WaitingApproval,
} from "@chef/domain";

import { listedMissions } from "./listed-missions";
import type { ThreadMessage, ThreadProjection } from "./thread-projection";

export type InboxRequest = Pick<WaitingApproval, "toolName" | "questions" | "credentials">;

export type InboxOutcome = "finished" | "failed" | "stopped";

export type InboxItem = {
  readonly id: string;
  readonly serverId: string;
  readonly place:
    | { readonly type: "mission"; readonly missionId: string }
    | { readonly type: "chat"; readonly botId: string };
  readonly threadId: string;
  readonly since: string;
} & (
  | { readonly kind: "waiting"; readonly approval: WaitingApproval | null }
  | { readonly kind: "ended"; readonly outcome: InboxOutcome }
);

type InboxMission = Pick<
  Mission,
  | "id"
  | "projectId"
  | "archivedAt"
  | "lastActivityAt"
  | "lastReadAt"
  | "parentMissionId"
  | "startedFrom"
>;

export type InboxSnapshot = {
  readonly projects: ReadonlyArray<Pick<Project, "id" | "archivedAt">>;
  readonly missions: ReadonlyArray<InboxMission>;
  readonly bots: ReadonlyArray<Pick<Bot, "id" | "archivedAt">>;
  readonly threads: ReadonlyArray<Thread>;
  readonly activity: ReadonlyArray<MissionActivity>;
  readonly chatActivity: ReadonlyArray<AgentChatActivity>;
  readonly waitingApprovals: ReadonlyArray<WaitingApproval>;
};

const outcomes = {
  completed: "finished",
  failed: "failed",
  interrupted: "failed",
  cancelled: "stopped",
} as const;

const ending = ({ id, lastEndedRun, lastActivityAt }: Thread) => {
  const since = lastEndedRun?.endedAt ?? lastActivityAt;

  return {
    id: `${id}@${since}`,
    since,
    outcome: lastEndedRun ? outcomes[lastEndedRun.status] : ("finished" as const),
  };
};

function missionItems(serverId: string, snapshot: InboxSnapshot): InboxItem[] {
  const missions = listedMissions(snapshot);
  const listed = new Set(missions.map(({ id }) => id));
  const busy = new Set(snapshot.activity.map(({ missionId }) => missionId));

  return [
    ...snapshot.waitingApprovals.flatMap((approval): InboxItem[] =>
      listed.has(approval.missionId)
        ? [
            {
              id: `${approval.threadId}:${approval.approvalId}`,
              serverId,
              place: { type: "mission", missionId: approval.missionId },
              threadId: approval.threadId,
              since: approval.requestedAt,
              kind: "waiting",
              approval,
            },
          ]
        : [],
    ),
    ...missions.flatMap((mission): InboxItem[] => {
      const startedByAgent = mission.parentMissionId !== null || mission.startedFrom !== null;
      const thread = snapshot.threads.find(({ id }) => id === mission.id);

      return startedByAgent ||
        busy.has(mission.id) ||
        !thread ||
        thread.lastEndedRun === null ||
        !isMissionUnread(mission, snapshot.threads)
        ? []
        : [
            {
              serverId,
              place: { type: "mission", missionId: mission.id },
              threadId: thread.id,
              kind: "ended",
              ...ending(thread),
            },
          ];
    }),
  ];
}

function chatItems(serverId: string, snapshot: InboxSnapshot): InboxItem[] {
  return snapshot.bots.flatMap((bot): InboxItem[] => {
    const thread = snapshot.threads.find(
      ({ botId, missionId }) => botId === bot.id && missionId === null,
    );

    if (bot.archivedAt !== null || !thread) return [];

    const activity = snapshot.chatActivity.find(({ botId }) => botId === bot.id);
    const item = {
      serverId,
      place: { type: "chat", botId: bot.id },
      threadId: thread.id,
    } as const;

    if (activity?.status === "awaiting-approval")
      return [
        {
          ...item,
          id: `${thread.id}:waiting`,
          since: thread.lastActivityAt,
          kind: "waiting",
          approval: null,
        },
      ];

    return activity || thread.lastEndedRun === null || !isThreadUnread(thread)
      ? []
      : [{ ...item, kind: "ended", ...ending(thread) }];
  });
}

export function inboxItems(
  local: { readonly id: string; readonly snapshot: InboxSnapshot } | null,
  servers: ReadonlyArray<{ readonly id: string; readonly snapshot: InboxSnapshot }>,
): ReadonlyArray<InboxItem> {
  const items = [
    ...(local
      ? [...missionItems(local.id, local.snapshot), ...chatItems(local.id, local.snapshot)]
      : []),
    ...servers.flatMap(({ id, snapshot }) => missionItems(id, snapshot)),
  ].toSorted((left, right) => left.since.localeCompare(right.since));

  return [
    ...items.filter(({ kind }) => kind === "waiting"),
    ...items.filter(({ kind }) => kind === "ended"),
  ];
}

export function inboxQueue(
  items: ReadonlyArray<InboxItem>,
  skipped: ReadonlyArray<string>,
): ReadonlyArray<InboxItem> {
  return [
    ...items.filter(({ id }) => !skipped.includes(id)),
    ...skipped.flatMap((id) => items.find((item) => item.id === id) ?? []),
  ];
}

const toolRequests = new Map([
  ["Bash", "wants to run a command"],
  ["Edit", "wants to edit a file"],
  ["Write", "wants to edit a file"],
  ["Read", "wants to read a file"],
  ["Grep", "wants to search files"],
  ["Glob", "wants to search files"],
  ["delegate", "wants to start a mission"],
]);

function titled(name: string | null, predicate: string): string {
  return name === null
    ? predicate.charAt(0).toUpperCase() + predicate.slice(1)
    : `${name} ${predicate}`;
}

export function requestTitle(
  name: string | null,
  { toolName, questions, credentials }: InboxRequest,
): string {
  const [question, ...others] = questions ?? [];

  if (question)
    return others.length > 0
      ? titled(name, `has ${others.length + 1} questions`)
      : question.question;

  if (credentials)
    return titled(
      name,
      credentials.fields.length === 1
        ? "needs a credential"
        : `needs ${credentials.fields.length} credentials`,
    );

  return titled(name, toolRequests.get(toolName) ?? `wants to use ${toolName}`);
}

export function inboxTitle(name: string | null, item: InboxItem): string {
  if (item.kind === "waiting")
    return item.approval ? requestTitle(name, item.approval) : titled(name, "is waiting for you");

  if (item.outcome === "failed") return titled(name, "couldn’t finish");
  if (item.outcome === "stopped") return titled(name, name === null ? "stopped" : "was stopped");

  return titled(name, item.place.type === "chat" ? "replied" : "finished");
}

export function latestAgentMessage(
  entries: ThreadProjection["entries"],
): ThreadMessage | undefined {
  const turn = entries.slice(
    entries.findLastIndex((entry) => entry.kind === "message" && entry.role === "user") + 1,
  );

  const last = turn.findLast(
    (entry) => entry.kind === "message" && entry.role === "assistant" && entry.text.trim() !== "",
  );

  return last?.kind === "message" ? last : undefined;
}
