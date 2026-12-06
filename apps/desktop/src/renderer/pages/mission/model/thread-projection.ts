import {
  type AgentReference,
  type Author,
  messageAuthor,
  generativeUiToolNames,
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
  // SAFETY: a user message delivered into a Run already working, which the agent answers in the same turn.
  steered: boolean;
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
  endedAt: string | null;
  toolCalls: number;
  latestTool: DelegatedTool | null;
  efforts: EffortChange[];
  consult: { agent: AgentReference; requestedBy: AgentReference } | null;
  requesterRunId: string | null;
  // SAFETY: the requester's ask_agent call this consult answers; such a consult renders inside that step of the chain of thought instead of as an entry of its own.
  requesterCallId: string | null;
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
  | { kind: "thinking"; id: string; text: string; startedAt: string; endedAt: string }
  | { kind: "sent"; id: string; text: string }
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
    { -readonly [Key in keyof ToolActivity]: ToolActivity[Key] } & {
      awaitingApproval: boolean;
      startedAt: string;
      endedAt: string | null;
      conversation: Delegation | null;
    }
  >;
  steps: ActivityStep[];
  startedAt: string;
  updatedAt: string;
  endedAt: string | null;
};

export type ThreadInterface = {
  kind: "interface";
  id: string;
  runId: string;
  title: string;
  program: string;
  status: "streaming" | "shown" | "withdrawn";
};

export type ThreadNotice = {
  kind: "notice";
  id: string;
  runId: string;
  level: "info" | "warning" | "error";
  text: string;
};

export type StartedMission = {
  kind: "started-mission";
  id: string;
  runId: string;
  missionId: string;
};

// SAFETY: a task an agent of this conversation handed off; its live status is read from the snapshot's tasks by taskId.
export type StartedTask = {
  kind: "started-task";
  id: string;
  runId: string;
  taskId: string;
  threadId: string;
  title: string;
  assignee: AgentReference;
};

type Approval = Extract<ThreadEvent, { type: "approval-requested" }>;

export type ThreadProjection = {
  entries: Array<
    | ThreadMessage
    | Delegation
    | PrimaryActivity
    | ThreadInterface
    | ThreadNotice
    | StartedMission
    | StartedTask
  >;
  approvals: Approval[];
  status: ThreadStatus | "idle";
  statusMessage: string | null;
  usage: MissionUsageSummary;
  agents: boolean;
};

const terminal = (status: ThreadStatus) =>
  ["completed", "failed", "cancelled", "interrupted"].includes(status);

const draftKey = (runId: string, callId: string) => `${runId}:${callId}`;

const failed = (status: ThreadStatus) => status === "failed" || status === "interrupted";

// SAFETY: the first ask between the same two agents from the same requesting run stands for their whole conversation.
const earlierRound = (siblings: ThreadProjection["entries"], ask: Delegation) =>
  ask.consult
    ? siblings.find(
        (entry): entry is Delegation =>
          entry.kind === "delegation" &&
          entry.consult !== null &&
          entry.requesterRunId === ask.requesterRunId &&
          entry.consult.requestedBy.botId === ask.consult!.requestedBy.botId &&
          entry.consult.agent.botId === ask.consult!.agent.botId,
      )
    : undefined;

function dropEntry(entries: ThreadProjection["entries"], entry: Delegation) {
  const at = entries.indexOf(entry);

  if (at >= 0) entries.splice(at, 1);
}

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
  const folded = new Map<string, PrimaryActivity>();
  const lastSent = new Map<string, ThreadMessage>();
  const anchors = new Map<PrimaryActivity, ThreadMessage>();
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

    if (!part) {
      if (entry.kind === "message" && entry.sent) {
        lastSent.set(entry.turn, entry);
        const working = folded.get(`${entry.turn}:activity`);

        // SAFETY: a message sent once work has begun is marked in the chain of thought where it went out; an acknowledgement before any work has nothing to mark.
        if (working && working.steps.length > 0)
          working.steps.push({ kind: "sent", id: `${entry.id}:sent`, text: entry.text });
      }

      result.push(entry);

      continue;
    }

    const key = `${part.turn}:activity`;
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
        startedAt: part.kind === "activity" ? part.startedAt : part.createdAt,
        updatedAt: part.kind === "activity" ? part.updatedAt : part.createdAt,
        endedAt: part.kind === "activity" ? part.endedAt : null,
      };

      folded.set(key, activity);

      result.push(activity);
    }

    const working = part.kind === "activity" && part.steps.length > 0;
    const sentBefore = lastSent.get(part.turn);

    if (working && sentBefore) anchors.set(activity, sentBefore);

    if (part.kind === "message") {
      activity.steps.push({ kind: "narration", id: part.id, text: part.text });
      activity.settled &&= part.complete;

      continue;
    }

    activity.status = part.status;
    activity.settled &&= part.settled;
    activity.updatedAt = part.updatedAt;
    activity.endedAt = part.endedAt;
    activity.tools.push(...part.tools);
    activity.steps.push(...part.steps);
  }

  // SAFETY: a sent message never splits the chain of thought: the turn keeps one fold, placed below the last message sent while work was still going on, so only the final output stays below it.
  for (const [activity, anchor] of anchors) {
    result.splice(result.indexOf(activity), 1);
    result.splice(result.indexOf(anchor) + 1, 0, activity);
  }

  return result;
}

type StreamedDelta = Extract<
  ThreadEvent,
  { type: "message-delta" | "thinking-delta" | "interface-delta" }
>;

const streamedDelta = (event: ThreadEvent | undefined): StreamedDelta | undefined =>
  event?.type === "message-delta" ||
  event?.type === "thinking-delta" ||
  event?.type === "interface-delta"
    ? event
    : undefined;

const sameStream = (left: StreamedDelta | undefined, right: StreamedDelta) =>
  left !== undefined &&
  left.type === right.type &&
  left.runId === right.runId &&
  (left.type !== "message-delta" ||
    (right.type === "message-delta" && left.messageId === right.messageId)) &&
  (left.type !== "interface-delta" ||
    (right.type === "interface-delta" && left.callId === right.callId));

// SAFETY: a run of consecutive deltas of one stream is kept as its first delta plus one delta holding the rest, carrying the last delta's time and sequence; `projectThread` folds that pair exactly as it folds every delta one by one, so the projection costs grow with the structure of the thread, not with how many chunks it streamed. Merged deltas are new objects; recorded events are never mutated.
export function appendThreadEvent(log: ThreadEvent[], event: ThreadEvent) {
  const delta = streamedDelta(event);
  const last = streamedDelta(log.at(-1));

  if (delta && last && sameStream(last, delta) && sameStream(streamedDelta(log.at(-2)), delta))
    log[log.length - 1] = {
      ...last,
      text: last.text + delta.text,
      sequence: delta.sequence,
      createdAt: delta.createdAt,
    };
  else log.push(event);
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
  const drafts = new Map<string, ThreadInterface>();
  const steers = new Map<string, number>();
  const replies = new Map<string, { agent: AgentReference; parentRunId: string }>();
  const asks: Delegation[] = [];
  let agents = false;
  const turnOf = (runId: string) => {
    const steered = steers.get(runId) ?? 0;

    return steered > 0 ? `${runId}#${steered}` : runId;
  };

  function follow(segment: ThreadMessage | PrimaryActivity) {
    // SAFETY: sending a message is a step of the chain of thought, not its end, so the work before it stays live until the agent actually moves on.
    if (segment.kind === "message" && segment.sent) {
      entries.push(segment);

      return;
    }

    const previous = latest.get(segment.turn);

    if (previous?.kind === "message") {
      previous.complete = true;
      previous.interim = !previous.sent;
    } else if (previous) previous.settled = true;

    latest.set(segment.turn, segment);
    entries.push(segment);
  }

  function activityFor(runId: string, at: string) {
    const last = entries.at(-1);
    const turn = turnOf(runId);

    if (last?.kind === "activity" && last.turn === turn) {
      last.updatedAt = at;

      return last;
    }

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
      startedAt: at,
      updatedAt: at,
      endedAt: null,
    };

    groups.push(activity);
    activities.set(runId, groups);
    follow(activity);

    return activity;
  }

  function settleRun(runId: string, runStatus: ThreadStatus, at: string) {
    const groups = activities.get(runId);

    if (groups) for (const activity of groups) activity.status = runStatus;
    else if (!terminal(runStatus)) activityFor(runId, at).status = runStatus;

    if (!terminal(runStatus)) return;

    for (const activity of groups ?? []) activity.endedAt ??= at;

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
        // SAFETY: Chef's interface tools are presentation, not work; what they show arrives as its own interface event.
        if (generativeUiToolNames.has(event.toolName)) break;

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

        const done = event.status === "completed" || event.status === "failed";

        if (tool) {
          tool.status = event.status;
          tool.operation = event.operation;

          if (done) tool.endedAt ??= event.createdAt;
        } else {
          const started = {
            callId: event.callId,
            toolName: event.toolName,
            status: event.status,
            operation: event.operation,
            awaitingApproval: false,
            startedAt: event.createdAt,
            endedAt: done ? event.createdAt : null,
            conversation: null,
          };

          const activity = activityFor(event.runId, event.createdAt);
          activity.tools.push(started);
          activity.steps.push({ kind: "tool", callId: event.callId });
          tools.set(key, started);
        }

        break;
      }
      case "thinking-delta": {
        if (delegation) break;
        const activity = activityFor(event.runId, event.createdAt);
        const last = activity.steps.at(-1);

        if (last?.kind === "thinking") {
          last.text += event.text;
          last.endedAt = event.createdAt;
        } else
          activity.steps.push({
            kind: "thinking",
            id: `${activity.id}:${activity.steps.length}`,
            text: event.text,
            startedAt: event.createdAt,
            endedAt: event.createdAt,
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

        const activity = activityFor(event.runId, event.createdAt);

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
          endedAt: null,
          toolCalls: 0,
          latestTool: null,
          efforts: [],
          consult:
            event.kind === "consult" && event.agent && event.requestedBy
              ? { agent: event.agent, requestedBy: event.requestedBy }
              : null,
          requesterRunId: event.requesterRunId ?? null,
          requesterCallId: event.requesterCallId ?? null,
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

        // SAFETY: an ask an agent's own Run made can belong to one of its ask_agent calls and then gets a step of its own in the asker's chain of thought, so it waits for the end of the events before folding into an earlier ask's rounds, which it does only when no tool call claims it.
        const inline = !requester?.consult && event.requesterRunId !== undefined;

        if (started.consult && inline) asks.push(started);

        const conversation =
          started.consult && !inline ? earlierRound(siblings, started) : undefined;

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
          steered,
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
          settleRun(event.runId, event.status, event.createdAt);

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

          if (terminal(event.status)) {
            delegation.endedAt ??= event.createdAt;
            dropApprovals(delegation.id);
          }

          break;
        }

        status = event.status;
        statusMessage = event.message;
        settleRun(event.runId, event.status, event.createdAt);

        if (terminal(event.status)) {
          approvals.clear();

          for (const draft of drafts.values())
            if (draft.runId === event.runId && draft.status === "streaming")
              draft.status = "withdrawn";
        }

        break;
      }
      case "approval-requested":
        approvals.set(event.approvalId, event);
        break;
      case "approval-resolved":
        approvals.delete(event.approvalId);
        break;
      case "interface-started": {
        if (delegation) break;
        const draft: ThreadInterface = {
          kind: "interface",
          id: draftKey(event.runId, event.callId),
          runId: event.runId,
          title: event.title ?? "",
          program: "",
          status: "streaming",
        };

        drafts.set(draft.id, draft);
        entries.push(draft);

        break;
      }
      case "interface-delta": {
        const draft = drafts.get(draftKey(event.runId, event.callId));

        if (draft) draft.program += event.text;
        break;
      }
      case "interface": {
        if (delegation) break;
        // SAFETY: the accepted program replaces its streamed draft in place, keeping its position and key.
        const draft = event.callId ? drafts.get(draftKey(event.runId, event.callId)) : undefined;

        if (draft) {
          draft.title = event.title;
          draft.program = event.program;
          draft.status = "shown";
        } else
          entries.push({
            kind: "interface",
            id: event.interfaceId,
            runId: event.runId,
            title: event.title,
            program: event.program,
            status: "shown",
          });

        break;
      }
      case "interface-withdrawn": {
        const draft = drafts.get(draftKey(event.runId, event.callId));

        if (draft) draft.status = "withdrawn";
        break;
      }
      case "mission-started":
        entries.push({
          kind: "started-mission",
          id: `${event.runId}:mission:${event.sequence}`,
          runId: event.runId,
          missionId: event.startedMissionId,
        });
        break;
      case "task-created":
        entries.push({
          kind: "started-task",
          id: `${event.runId}:task:${event.taskId}`,
          runId: event.runId,
          taskId: event.taskId,
          threadId: event.taskThreadId,
          title: event.title,
          assignee: event.assignee,
        });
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

  // SAFETY: a consult recorded before asks named their tool call is matched to the one unclaimed ask_agent call of its asker still open after it started; a refused ask ends no later than the consult it never got, so it is never taken, and parallel asks it cannot tell apart leave the consult as an entry of its own rather than risk a swap.
  const legacyAsk = (ask: Delegation) => {
    const open = (activities.get(ask.requesterRunId ?? "") ?? [])
      .flatMap((activity) => activity.tools)
      .filter(
        (tool) =>
          tool.toolName === "ask_agent" &&
          !claimed.has(tool) &&
          tool.startedAt <= ask.startedAt &&
          (tool.endedAt === null || tool.endedAt > ask.startedAt),
      );

    return open.length === 1 ? open[0] : undefined;
  };

  // SAFETY: the consult and the ask_agent call that started it can be recorded in either order, so they are matched once every event is in.
  const claimed = new Set<PrimaryActivity["tools"][number]>();
  const unclaimed = asks.filter((ask) => {
    const tool = ask.requesterCallId
      ? tools.get(`${ask.requesterRunId}:${ask.requesterCallId}`)
      : legacyAsk(ask);

    if (!tool || claimed.has(tool)) return true;
    claimed.add(tool);
    tool.conversation = ask;
    dropEntry(entries, ask);

    return false;
  });

  // SAFETY: an ask no tool call claims (its asker is a delegated mission, say) reads as a round of the conversation it continues, as any other ask does.
  for (const ask of unclaimed) {
    const conversation = earlierRound(entries, ask);

    if (!conversation || conversation === ask) continue;
    conversation.rounds.push(ask);
    conversation.rounds.sort((left, right) => left.startedAt.localeCompare(right.startedAt));
    dropEntry(entries, ask);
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
