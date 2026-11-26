import {
  type AgentReference,
  type Author,
  messageAuthor,
  type ThreadEvent,
  type ThreadStatus,
  type MessageContext,
  type MessageImage,
  type ToolActivity,
  withoutRewoundRuns,
} from "@chef/domain";

import { projectMissionUsage, type MissionUsageSummary } from "./mission-usage";

export type ThreadMessage = {
  kind: "message";
  id: string;
  messageId: string;
  runId: string;
  turn: string;
  role: "user" | "assistant";
  author: Author;
  rootRunId: string;
  agentReply: boolean;
  createdAt: string;
  text: string;
  complete: boolean;
  responseError: boolean;
  interim: boolean;
  sent: boolean;
  context: MessageContext | null;
  images: ReadonlyArray<MessageImage>;
};

type DelegatedTool = Pick<ToolActivity, "callId" | "toolName" | "status" | "operation">;

export type Delegation = {
  kind: "delegation";
  id: string;
  mission: string;
  tools: ReadonlyArray<string>;
  status: ThreadStatus;
  statusMessage: string | null;
  text: string;
  startedAt: string;
  toolCalls: number;
  latestTool: DelegatedTool | null;
  efforts: EffortChange[];
  consult: { agent: AgentReference; requestedBy: AgentReference } | null;
  requesterRunId: string | null;
  exchanges: Delegation[];
  // SAFETY: later asks between the same two agents from the same requesting run; the first ask stands for the whole conversation.
  rounds: Delegation[];
};

export type EffortChange = Pick<
  Extract<ThreadEvent, { type: "effort-changed" }>,
  "effort" | "previous" | "reason" | "note"
>;

export type ActivityStep =
  | { kind: "tool"; callId: string }
  | { kind: "narration"; id: string; text: string }
  | { kind: "thinking"; id: string; text: string }
  | ({ kind: "effort"; id: string } & EffortChange);

export type PrimaryActivity = {
  kind: "activity";
  id: string;
  runId: string;
  turn: string;
  status: ThreadStatus;
  settled: boolean;
  agent: AgentReference | null;
  tools: Array<
    { -readonly [Key in keyof ToolActivity]: ToolActivity[Key] } & { awaitingApproval: boolean }
  >;
  steps: ActivityStep[];
};

export type ThreadNotice = {
  kind: "notice";
  id: string;
  runId: string;
  level: "info" | "warning" | "error";
  text: string;
};

type Approval = Extract<ThreadEvent, { type: "approval-requested" }>;

export type ThreadProjection = {
  entries: Array<ThreadMessage | Delegation | PrimaryActivity | ThreadNotice>;
  approvals: Approval[];
  status: ThreadStatus | "idle";
  statusMessage: string | null;
  usage: MissionUsageSummary;
  agents: boolean;
};

const terminal = (status: ThreadStatus) =>
  ["completed", "failed", "cancelled", "interrupted"].includes(status);

const failed = (status: ThreadStatus) => status === "failed" || status === "interrupted";

const endsFold = (entry: ThreadProjection["entries"][number]): entry is ThreadMessage =>
  entry.kind === "message" && entry.sent;

function turnsThatSent(entries: ThreadProjection["entries"]): {
  readonly turns: ReadonlySet<string>;
  readonly trailingRepliesAfterTools: ReadonlySet<string>;
} {
  const turns = new Map<
    string,
    { workedSinceSent: boolean; last: ThreadMessage | PrimaryActivity }
  >();

  for (const entry of entries) {
    if (entry.kind !== "message" && entry.kind !== "activity") continue;
    const turn = turns.get(entry.turn);
    const sent = entry.kind === "message" && entry.sent;

    if (sent) turns.set(entry.turn, { workedSinceSent: false, last: entry });
    else if (turn) {
      turn.last = entry;

      if (entry.kind === "activity" && entry.tools.length > 0) turn.workedSinceSent = true;
    }
  }

  return {
    turns: new Set(turns.keys()),
    trailingRepliesAfterTools: new Set(
      [...turns.values()].flatMap(({ workedSinceSent, last }) =>
        workedSinceSent && last.kind === "message" && last.role === "assistant" ? [last.id] : [],
      ),
    ),
  };
}

function foldWorkIntoOneActivityPerRun(
  entries: ThreadProjection["entries"],
): ThreadProjection["entries"] {
  const turnsThatWorked = new Set(
    entries.flatMap((entry) =>
      entry.kind === "activity" && entry.steps.length > 0 ? [entry.turn] : [],
    ),
  );

  const sending = turnsThatSent(entries);
  const endedFolds = new Map<string, number>();
  const folded = new Map<string, PrimaryActivity>();
  const result: ThreadProjection["entries"] = [];

  for (const entry of entries) {
    const isWorkLog =
      entry.kind === "message" &&
      entry.role === "assistant" &&
      !entry.sent &&
      sending.turns.has(entry.turn) &&
      !sending.trailingRepliesAfterTools.has(entry.id);

    const part =
      isWorkLog ||
      ((entry.kind === "activity" || (entry.kind === "message" && entry.interim)) &&
        turnsThatWorked.has(entry.turn))
        ? entry
        : undefined;

    if (endsFold(entry)) endedFolds.set(entry.turn, (endedFolds.get(entry.turn) ?? 0) + 1);

    if (!part) {
      result.push(entry);

      continue;
    }

    const group = endedFolds.get(part.turn) ?? 0;
    const key = group ? `${part.turn}:activity:${group}` : `${part.turn}:activity`;
    let activity = folded.get(key);

    if (!activity) {
      activity = {
        kind: "activity",
        id: key,
        runId: part.runId,
        turn: part.turn,
        status: part.kind === "activity" ? part.status : "running",
        settled: true,
        agent:
          part.kind === "activity"
            ? part.agent
            : part.author.type === "bot"
              ? { botId: part.author.botId, name: part.author.name }
              : null,
        tools: [],
        steps: [],
      };

      folded.set(key, activity);
      result.push(activity);
    }

    if (part.kind === "message") {
      activity.steps.push({ kind: "narration", id: part.id, text: part.text });
      activity.settled &&= part.complete;

      continue;
    }

    activity.status = part.status;
    activity.settled &&= part.settled;
    activity.tools.push(...part.tools);
    activity.steps.push(...part.steps);
  }

  return result;
}

export function projectThread(events: ReadonlyArray<ThreadEvent>): ThreadProjection {
  const entries: ThreadProjection["entries"] = [];
  const segments = new Map<string, ThreadMessage[]>();
  const delegations = new Map<string, Delegation>();
  const delegatedCalls = new Set<string>();
  const approvals = new Map<string, Approval>();
  const activities = new Map<string, PrimaryActivity[]>();
  const latest = new Map<string, ThreadMessage | PrimaryActivity>();
  const tools = new Map<string, PrimaryActivity["tools"][number]>();
  const steers = new Map<string, number>();
  const replies = new Map<string, { agent: AgentReference; parentRunId: string }>();
  let agents = false;
  const turnOf = (runId: string) => {
    const steered = steers.get(runId) ?? 0;

    return steered > 0 ? `${runId}#${steered}` : runId;
  };

  function follow(segment: ThreadMessage | PrimaryActivity) {
    const previous = latest.get(segment.turn);

    if (previous?.kind === "message") {
      previous.complete = true;
      previous.interim = !previous.sent;
    } else if (previous) previous.settled = true;

    latest.set(segment.turn, segment);
    entries.push(segment);
  }

  function activityFor(runId: string) {
    const last = entries.at(-1);
    const turn = turnOf(runId);

    if (last?.kind === "activity" && last.turn === turn) return last;
    const groups = activities.get(runId) ?? [];
    const activity: PrimaryActivity = {
      kind: "activity",
      id: `${runId}:${groups.length}`,
      runId,
      turn,
      status: groups.at(-1)?.status ?? "running",
      settled: false,
      agent: replies.get(runId)?.agent ?? null,
      tools: [],
      steps: [],
    };

    groups.push(activity);
    activities.set(runId, groups);
    follow(activity);

    return activity;
  }

  function settleRun(runId: string, runStatus: ThreadStatus) {
    const groups = activities.get(runId);

    if (groups) for (const activity of groups) activity.status = runStatus;
    else if (!terminal(runStatus)) activityFor(runId).status = runStatus;

    if (!terminal(runStatus)) return;

    for (const entry of entries)
      if (entry.kind === "message" && entry.runId === runId) {
        entry.complete = true;
        entry.responseError = failed(runStatus);
      }
  }

  function dropApprovals(runId: string) {
    for (const [id, approval] of approvals) if (approval.runId === runId) approvals.delete(id);
  }

  let status: ThreadProjection["status"] = "idle";
  let statusMessage: string | null = null;

  for (const event of withoutRewoundRuns(events)) {
    const delegation = delegations.get(event.runId);

    switch (event.type) {
      case "tool-activity": {
        if (delegation) {
          const { callId, toolName, status, operation } = event;

          if (delegation.latestTool?.callId === callId)
            delegation.latestTool = { ...delegation.latestTool, status, operation };
          else if (!delegatedCalls.has(`${event.runId}:${callId}`)) {
            delegatedCalls.add(`${event.runId}:${callId}`);
            delegation.toolCalls += 1;
            delegation.latestTool = { callId, toolName, status, operation };
          }

          break;
        }

        const key = `${event.runId}:${event.callId}`;
        const tool = tools.get(key);

        if (tool) {
          tool.status = event.status;
          tool.operation = event.operation;
        } else {
          const started = {
            callId: event.callId,
            toolName: event.toolName,
            status: event.status,
            operation: event.operation,
            awaitingApproval: false,
          };

          const activity = activityFor(event.runId);
          activity.tools.push(started);
          activity.steps.push({ kind: "tool", callId: event.callId });
          tools.set(key, started);
        }

        break;
      }
      case "thinking-delta": {
        if (delegation) break;
        const activity = activityFor(event.runId);
        const last = activity.steps.at(-1);

        if (last?.kind === "thinking") last.text += event.text;
        else
          activity.steps.push({
            kind: "thinking",
            id: `${activity.id}:${activity.steps.length}`,
            text: event.text,
          });

        break;
      }
      case "effort-changed": {
        const change: EffortChange = {
          effort: event.effort,
          previous: event.previous,
          reason: event.reason,
          note: event.note,
        };

        if (delegation) {
          delegation.efforts.push(change);

          break;
        }

        const activity = activityFor(event.runId);

        activity.steps.push({
          kind: "effort",
          id: `${activity.id}:${activity.steps.length}`,
          ...change,
        });

        break;
      }
      case "run-started": {
        if (event.kind === "reply" && event.agent) {
          replies.set(event.runId, { agent: event.agent, parentRunId: event.parentRunId });
          agents = true;

          break;
        }

        const started: Delegation = {
          kind: "delegation",
          id: event.runId,
          mission: event.mission,
          tools: event.tools,
          status: "running",
          statusMessage: null,
          text: "",
          startedAt: event.createdAt,
          toolCalls: 0,
          latestTool: null,
          efforts: [],
          consult:
            event.kind === "consult" && event.agent && event.requestedBy
              ? { agent: event.agent, requestedBy: event.requestedBy }
              : null,
          requesterRunId: event.requesterRunId ?? null,
          exchanges: [],
          rounds: [],
        };

        const requester =
          started.consult && event.requesterRunId !== undefined
            ? delegations.get(event.requesterRunId)
            : undefined;

        if (started.consult) agents = true;

        const siblings: ThreadProjection["entries"] = requester?.consult
          ? requester.exchanges
          : entries;

        const conversation = started.consult
          ? siblings.find(
              (entry): entry is Delegation =>
                entry.kind === "delegation" &&
                entry.consult !== null &&
                entry.requesterRunId === started.requesterRunId &&
                entry.consult.requestedBy.botId === started.consult!.requestedBy.botId &&
                entry.consult.agent.botId === started.consult!.agent.botId,
            )
          : undefined;

        if (conversation) conversation.rounds.push(started);
        else if (requester?.consult) requester.exchanges.push(started);
        else entries.push(started);

        delegations.set(started.id, started);

        break;
      }
      case "message-start": {
        if (delegation) break;
        const steered = event.role === "user" && steers.has(event.runId);

        if (steered) {
          const previous = latest.get(turnOf(event.runId));

          if (previous?.kind === "message") previous.complete = true;
          else if (previous) previous.settled = true;

          steers.set(event.runId, steers.get(event.runId)! + 1);
        } else if (event.role === "user") steers.set(event.runId, 0);

        const reply = replies.get(event.runId);
        const author = messageAuthor(event);

        if (author.type === "bot") agents = true;

        const message: ThreadMessage = {
          kind: "message",
          id: event.messageId,
          messageId: event.messageId,
          runId: event.runId,
          turn: turnOf(event.runId),
          role: event.role,
          author,
          rootRunId: reply?.parentRunId ?? event.runId,
          agentReply: reply !== undefined,
          createdAt: event.createdAt,
          text: "",
          complete: false,
          responseError: false,
          interim: false,
          sent: event.sent === true,
          context: event.role === "user" ? (event.context ?? null) : null,
          images: [],
        };

        segments.set(message.id, [message]);

        if (event.role === "assistant") {
          follow(message);

          break;
        }

        entries.push(message);

        if (steered) break;

        for (const activity of activities.get(event.runId) ?? []) {
          entries.splice(entries.indexOf(activity), 1);
          entries.push(activity);
        }

        break;
      }
      case "message-delta": {
        if (delegation) {
          delegation.text += event.text;

          break;
        }

        const list = segments.get(event.messageId);
        let segment = list?.at(-1);

        if (!list || !segment) break;

        if (segment.role === "assistant" && entries.at(-1) !== segment) {
          segment = {
            ...segment,
            id: `${event.messageId}:${list.length}`,
            turn: turnOf(event.runId),
            text: "",
            complete: false,
            interim: false,
          };

          list.push(segment);
          follow(segment);
        }

        segment.text += event.text;

        break;
      }
      case "message-end": {
        for (const segment of segments.get(event.messageId) ?? []) {
          segment.complete = true;
          segment.images = event.images ?? [];
        }

        break;
      }
      case "run-status": {
        const reply = replies.get(event.runId);

        if (reply) {
          settleRun(event.runId, event.status);

          if (terminal(event.status)) {
            dropApprovals(event.runId);

            if (failed(event.status) && event.message)
              entries.push({
                kind: "notice",
                id: `${event.runId}:notice:${event.sequence}`,
                runId: event.runId,
                level: "error",
                text: `${reply.agent.name} couldn't finish: ${event.message}`,
              });
          }

          break;
        }

        if (delegation) {
          delegation.status = event.status;
          delegation.statusMessage = event.message;

          if (terminal(event.status)) dropApprovals(delegation.id);

          break;
        }

        status = event.status;
        statusMessage = event.message;
        settleRun(event.runId, event.status);

        if (terminal(event.status)) approvals.clear();

        break;
      }
      case "approval-requested":
        approvals.set(event.approvalId, event);
        break;
      case "approval-resolved":
        approvals.delete(event.approvalId);
        break;
      case "notice":
        entries.push({
          kind: "notice",
          id: `${event.runId}:notice:${event.sequence}`,
          runId: event.runId,
          level: event.level,
          text: event.text,
        });
        break;
    }
  }

  for (const approval of approvals.values()) {
    if (!approval.callId) continue;
    const tool = tools.get(`${approval.runId}:${approval.callId}`);

    if (tool && (tool.status === "pending" || tool.status === "running"))
      tool.awaitingApproval = true;
  }

  return {
    entries: foldWorkIntoOneActivityPerRun(entries).filter(
      (entry) =>
        entry.kind !== "activity" ||
        entry.steps.length > 0 ||
        (!entry.settled && !terminal(entry.status)),
    ),
    approvals: [...approvals.values()],
    status,
    statusMessage,
    usage: projectMissionUsage(events),
    agents,
  };
}
