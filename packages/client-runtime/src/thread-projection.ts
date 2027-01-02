import {
  type AgentChange,
  type AgentMessageStop,
  type AgentMessageTarget,
  type AgentReference,
  type AgentTask,
  type Author,
  type ContextUsage,
  messageAuthor,
  presentationToolNames,
  type ThreadEvent,
  type ThreadStatus,
  type MessageContext,
  type MessageImage,
  type OwnerReference,
  type ToolActivity,
  withoutRewoundRuns,
} from "@chef/domain";

import { projectContextUsage } from "./context-usage";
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
  reactions: ReadonlyArray<string>;
};

type DelegatedTool = Pick<ToolActivity, "callId" | "toolName" | "status" | "operation">;

export type Delegation = {
  kind: "delegation";
  id: string;
  parentRunId: string;
  subagent: boolean;
  mission: string;
  tools: ReadonlyArray<string>;
  status: ThreadStatus;
  statusMessage: string | null;
  text: string;
  startedAt: string;
  endedAt: string | null;
  toolCalls: number;
  latestTool: DelegatedTool | null;
  thinking: boolean;
  tokens: number | null;
  efforts: EffortChange[];
};

export type EffortChange = Pick<
  Extract<ThreadEvent, { type: "effort-changed" }>,
  "effort" | "previous" | "reason" | "note"
>;

export type FoldedEntry =
  | Delegation
  | StartedMission
  | SentAgentMessage
  | AgentLearned
  | ThreadNotice;

export type ActivityStep =
  | { kind: "tool"; callId: string }
  | { kind: "entry"; id: string; entry: FoldedEntry }
  | { kind: "narration"; id: string; text: string }
  | { kind: "thinking"; id: string; text: string; startedAt: string; endedAt: string }
  | ({ kind: "effort"; id: string } & EffortChange);

export type PrimaryActivity = {
  kind: "activity";
  id: string;
  runId: string;
  turn: string;
  status: ThreadStatus;
  settled: boolean;
  agent: AgentReference | null;
  agentReply: boolean;
  tools: Array<
    {
      -readonly [Key in Exclude<keyof ToolActivity, "input" | "output">]: ToolActivity[Key];
    } & {
      input: string | undefined;
      output: string | undefined;
      awaitingApproval: boolean;
      startedAt: string;
      endedAt: string | null;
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
  fromChef?: boolean;
};

export type OwnerChange = {
  kind: "owner-changed";
  id: string;
  runId: string;
  missionId: string;
  author: Author;
  from: OwnerReference | null;
  to: OwnerReference | null;
  note: string | null;
  createdAt: string;
};

export type StartedMission = {
  kind: "started-mission";
  id: string;
  runId: string;
  missionId: string;
};

export type SentAgentMessage = {
  kind: "agent-message";
  id: string;
  runId: string;
  sender: AgentReference;
  target: AgentMessageTarget;
  ask: boolean;
  stopped: AgentMessageStop | null;
  text: string | null;
  createdAt: string;
};

export type AgentLearned = {
  kind: "agent-learned";
  id: string;
  runId: string;
  changeId: string;
  change: Pick<AgentChange, "kind" | "created" | "target" | "summary">;
  undone: boolean;
  proposed: boolean;
};

export type RuleProposal = {
  kind: "rule-proposal";
  id: string;
  runId: string;
  proposalId: string;
  rule: string;
};

export type ThreadTasks = {
  kind: "tasks";
  id: string;
  runId: string;
  tasks: ReadonlyArray<AgentTask>;
};

export type ConnectionLoss = { message: string | null; resuming: boolean };

type ApprovalRequested = Extract<ThreadEvent, { type: "approval-requested" }>;

type Asker = AgentReference | "assistant" | "current-owner";

type Approval = ApprovalRequested & { readonly asker: Asker };

export type ThreadProjection = {
  entries: Array<
    | ThreadMessage
    | Delegation
    | PrimaryActivity
    | ThreadInterface
    | ThreadNotice
    | OwnerChange
    | StartedMission
    | SentAgentMessage
    | AgentLearned
    | RuleProposal
    | ThreadTasks
  >;
  approvals: Approval[];
  status: ThreadStatus | "idle";
  statusMessage: string | null;
  connectionLoss: ConnectionLoss | null;
  workDoneMessageId: string | null;
  usage: MissionUsageSummary;
  contextUsage: ContextUsage | null;
  agents: boolean;
};

const terminal = (status: ThreadStatus) =>
  ["completed", "failed", "cancelled", "interrupted"].includes(status);

const answers = (event: ThreadEvent) =>
  event.type === "tool-activity" ||
  event.type === "thinking-delta" ||
  (event.type === "message-start" && event.role === "assistant");

const draftKey = (runId: string, callId: string) => `${runId}:${callId}`;

const failed = (status: ThreadStatus) => status === "failed" || status === "interrupted";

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

      if (
        entry.kind === "activity" &&
        entry.tools.some((tool) => !presentationToolNames.has(tool.toolName))
      )
        turn.workedSinceSent = true;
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

function foldedEntry(entry: ThreadProjection["entries"][number]): FoldedEntry | null {
  if (
    entry.kind === "delegation" ||
    entry.kind === "started-mission" ||
    entry.kind === "agent-message" ||
    (entry.kind === "agent-learned" && !entry.proposed)
  )
    return entry;

  return entry.kind === "notice" && entry.level !== "error" ? entry : null;
}

const finished = (tool: ToolActivity | PrimaryActivity["tools"][number]) =>
  tool.status === "completed" || tool.status === "failed";

function foldWorkIntoThinking(entries: ThreadProjection["entries"]): ThreadProjection["entries"] {
  const turnsThatWorked = new Set(
    entries.flatMap((entry) =>
      entry.kind === "activity" && entry.steps.length > 0 ? [entry.turn] : [],
    ),
  );

  const sending = turnsThatSent(entries);
  const thinking = new Map<string, PrimaryActivity[]>();
  const open = new Map<string, PrimaryActivity>();
  const spoken = new Map<string, ThreadMessage>();
  const unplaced = new Map<string, ActivityStep[]>();
  const runTurns = new Map<string, string>();
  const latestWork = new Map<string, PrimaryActivity>();
  const placed = new Map<PrimaryActivity, number>();
  const shown: ThreadProjection["entries"] = [];

  const think = (
    turn: string,
    from: Pick<PrimaryActivity, "runId" | "agent" | "agentReply" | "status">,
  ) => {
    const working = open.get(turn);

    if (working) return working;

    const earlier = thinking.get(turn) ?? [];
    const since = spoken.get(turn)?.createdAt;

    const activity: PrimaryActivity = {
      kind: "activity",
      id: earlier.length === 0 ? `${turn}:activity` : `${turn}:activity:${earlier.length}`,
      runId: from.runId,
      turn,
      status: from.status,
      settled: true,
      agent: from.agent,
      agentReply: from.agentReply,
      tools: [],
      steps: unplaced.get(turn) ?? [],
      startedAt: since ?? "",
      updatedAt: since ?? "",
      endedAt: null,
    };

    unplaced.delete(turn);
    open.set(turn, activity);
    thinking.set(turn, [...earlier, activity]);
    placed.set(activity, shown.length);

    return activity;
  };

  for (const entry of entries) {
    if (entry.kind === "message" || entry.kind === "activity")
      runTurns.set(entry.runId, entry.turn);

    const folding = foldedEntry(entry);
    const foldedTurn =
      folding && runTurns.get(folding.kind === "delegation" ? folding.parentRunId : folding.runId);

    if (folding && foldedTurn && turnsThatWorked.has(foldedTurn)) {
      const step: ActivityStep = { kind: "entry", id: `${folding.id}:folded`, entry: folding };
      const working = open.get(foldedTurn);

      if (working) working.steps.push(step);
      else unplaced.set(foldedTurn, [...(unplaced.get(foldedTurn) ?? []), step]);

      continue;
    }

    if (entry.kind === "activity") {
      const activity = think(entry.turn, entry);

      latestWork.set(entry.turn, entry);
      activity.startedAt ||= entry.startedAt;
      activity.status = entry.status;
      activity.settled &&= entry.settled;
      activity.updatedAt = entry.updatedAt;
      activity.endedAt = entry.endedAt;
      activity.tools.push(...entry.tools);
      activity.steps.push(...entry.steps);
      placed.set(activity, shown.length);

      continue;
    }

    if (entry.kind !== "message") {
      shown.push(entry);

      continue;
    }

    const isWorkLog =
      entry.role === "assistant" &&
      !entry.sent &&
      sending.turns.has(entry.turn) &&
      !sending.trailingRepliesAfterTools.has(entry.id);

    if (isWorkLog || (entry.interim && turnsThatWorked.has(entry.turn))) {
      const activity = think(entry.turn, {
        runId: entry.runId,
        status: "running",
        agent:
          entry.author.type === "bot"
            ? { botId: entry.author.botId, name: entry.author.name }
            : null,
        agentReply: entry.agentReply,
      });

      activity.startedAt ||= entry.createdAt;
      activity.updatedAt ||= entry.createdAt;
      activity.steps.push({ kind: "narration", id: entry.id, text: entry.text });
      activity.settled &&= entry.complete;
      placed.set(activity, shown.length);

      continue;
    }

    if ((entry.role === "assistant" || entry.steered) && (entry.text || entry.complete)) {
      const activity = open.get(entry.turn);

      if (activity) {
        activity.settled = true;
        activity.endedAt = entry.createdAt;
        placed.set(activity, shown.length);
        open.delete(entry.turn);
      }

      spoken.set(entry.turn, entry);
    }

    shown.push(entry);
  }

  for (const [turn, work] of latestWork) {
    const last = spoken.get(turn);
    const working = !terminal(work.status);

    if (!open.has(turn) && !(working && (last?.sent || last?.steered))) continue;
    const activity = think(turn, work);

    activity.status = work.status;

    if (working) {
      activity.settled = false;
      placed.set(activity, shown.length);
    }
  }

  for (const [turn, chain] of thinking) {
    const last = chain.at(-1);
    const previous = chain.at(-2);

    if (
      last &&
      previous &&
      open.get(turn) === last &&
      last.status === "completed" &&
      last.tools.length === 0
    ) {
      previous.steps.push(...last.steps);
      last.steps = [];
    }

    chain.at(-1)?.steps.push(...(unplaced.get(turn) ?? []));

    for (const activity of chain)
      if (activity !== open.get(turn) && activity.tools.every(finished))
        activity.status = "completed";
  }

  const before = Map.groupBy(placed.keys(), (activity) => placed.get(activity) ?? 0);

  const thinkingBefore = (index: number) => {
    const next = shown[index];
    const rank = (activity: PrimaryActivity) =>
      next?.kind === "message" && next.role === "assistant" && next.turn === activity.turn
        ? 2
        : activity.agentReply
          ? 0
          : 1;

    return (before.get(index) ?? []).toSorted((left, right) => rank(left) - rank(right));
  };

  return [
    ...shown.flatMap((entry, index) => [...thinkingBefore(index), entry]),
    ...thinkingBefore(shown.length),
  ];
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

type ToolEvent = Extract<ThreadEvent, { type: "tool-activity" }>;

const toolUpdateSearch = 256;

function dropSupersededPayload(log: ThreadEvent[], event: ToolEvent) {
  const oldest = Math.max(0, log.length - toolUpdateSearch);

  for (let index = log.length - 1; index >= oldest; index--) {
    const earlier = log[index];

    if (
      earlier?.type !== "tool-activity" ||
      earlier.callId !== event.callId ||
      earlier.runId !== event.runId
    )
      continue;

    log[index] = { ...earlier, input: undefined, output: undefined };

    return;
  }
}

// SAFETY: a run of consecutive deltas of one stream is kept as its first delta plus one delta holding the rest, carrying the last delta's time and sequence; `projectThread` folds that pair exactly as it folds every delta one by one, so the projection costs grow with the structure of the thread, not with how many chunks it streamed. Merged deltas are new objects; recorded events are never mutated.
export function appendThreadEvent(log: ThreadEvent[], event: ThreadEvent) {
  if (event.type === "tool-activity") dropSupersededPayload(log, event);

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
  const approvals = new Map<string, ApprovalRequested>();
  const activities = new Map<string, PrimaryActivity[]>();
  const latest = new Map<string, ThreadMessage | PrimaryActivity>();
  const tools = new Map<string, PrimaryActivity["tools"][number]>();
  const drafts = new Map<string, ThreadInterface>();
  const steers = new Map<string, number>();
  const replies = new Map<string, { agent: AgentReference; parentRunId: string }>();
  const answerers = new Map<string, AgentReference>();
  // SAFETY: agents consulting each other privately (ask_agent) was removed; those runs in older threads stay hidden.
  const consults = new Set<string>();
  const parents = new Map<string, string>();
  const formerOwners = new Map<string, Asker>();
  const seenRuns = new Set<string>();
  const reactions = new Map<string, Set<string>>();
  let agents = false;

  const askerOf = (runId: string): Asker => {
    const known = replies.get(runId)?.agent ?? answerers.get(runId);

    if (known) return known;
    const parent = parents.get(runId);

    return parent === undefined ? (formerOwners.get(runId) ?? "current-owner") : askerOf(parent);
  };

  const turnOf = (runId: string) => {
    const steered = steers.get(runId) ?? 0;

    return steered > 0 ? `${runId}#${steered}` : runId;
  };

  function follow(segment: ThreadMessage | PrimaryActivity) {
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
      agentReply: replies.has(runId),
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

  function settleProposal(proposalId: string, ...learned: AgentLearned[]): boolean {
    const at = entries.findIndex(
      (entry) => entry.kind === "rule-proposal" && entry.proposalId === proposalId,
    );

    if (at === -1) return false;
    entries.splice(at, 1, ...learned);

    return true;
  }

  function dropApprovals(runId: string) {
    for (const [id, approval] of approvals) if (approval.runId === runId) approvals.delete(id);
  }

  let status: ThreadProjection["status"] = "idle";
  let statusMessage: string | null = null;
  let lostConnection: Pick<ConnectionLoss, "message"> | null = null;
  let workDoneMessageId: string | null = null;

  for (const event of withoutRewoundRuns(events)) {
    if (consults.has(event.runId)) continue;
    const delegation = delegations.get(event.runId);
    seenRuns.add(event.runId);

    if (answers(event)) lostConnection = null;

    switch (event.type) {
      case "tool-activity": {
        if (delegation) {
          if (presentationToolNames.has(event.toolName)) break;
          const { callId, toolName, status, operation } = event;

          if (delegation.latestTool?.callId === callId)
            delegation.latestTool = { ...delegation.latestTool, status, operation };
          else if (!delegatedCalls.has(`${event.runId}:${callId}`)) {
            delegatedCalls.add(`${event.runId}:${callId}`);
            delegation.toolCalls += 1;
            delegation.latestTool = { callId, toolName, status, operation };
            delegation.thinking = false;

            if (delegation.subagent) delegation.text = "";
          }

          break;
        }

        const key = `${event.runId}:${event.callId}`;
        const tool = tools.get(key);

        const done = event.status === "completed" || event.status === "failed";

        if (tool) {
          tool.status = event.status;
          tool.operation = event.operation;
          tool.input = event.input;
          tool.output = event.output;

          if (done) tool.endedAt ??= event.createdAt;
        } else {
          const started = {
            callId: event.callId,
            toolName: event.toolName,
            status: event.status,
            operation: event.operation,
            input: event.input,
            output: event.output,
            awaitingApproval: false,
            startedAt: event.createdAt,
            endedAt: done ? event.createdAt : null,
          };

          const activity = activityFor(event.runId, event.createdAt);
          activity.tools.push(started);
          activity.steps.push({ kind: "tool", callId: event.callId });
          tools.set(key, started);
        }

        break;
      }
      case "thinking-delta": {
        if (delegation) {
          delegation.thinking = true;

          break;
        }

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
        parents.set(event.runId, event.parentRunId);

        if (event.kind === "reply" && event.agent) {
          replies.set(event.runId, { agent: event.agent, parentRunId: event.parentRunId });
          agents = true;

          break;
        }

        if (event.kind === "consult") {
          consults.add(event.runId);

          break;
        }

        const started: Delegation = {
          kind: "delegation",
          id: event.runId,
          parentRunId: event.parentRunId,
          subagent: event.kind === "subagent",
          mission: event.mission,
          tools: event.tools,
          status: "running",
          statusMessage: null,
          text: "",
          startedAt: event.createdAt,
          endedAt: null,
          toolCalls: 0,
          latestTool: null,
          thinking: false,
          tokens: null,
          efforts: [],
        };

        entries.push(started);

        delegations.set(started.id, started);

        break;
      }
      case "message-start": {
        if (delegation) break;
        if (event.role === "user") workDoneMessageId = null;
        else if (event.workDone) workDoneMessageId = event.messageId;

        const steered = event.role === "user" && steers.has(event.runId);

        if (steered) {
          const turn = turnOf(event.runId);
          const previous = latest.get(turn);

          if (previous?.kind === "message") {
            previous.complete = true;
            latest.delete(turn);
          }
        } else if (event.role === "user") steers.set(event.runId, 0);

        const reaction = event.role === "user" ? event.context?.reaction : undefined;

        if (reaction && segments.has(reaction.messageId)) {
          const shown = reactions.get(reaction.messageId) ?? new Set();

          reactions.set(reaction.messageId, shown.add(reaction.emoji));

          break;
        }

        const reply = replies.get(event.runId);
        const author = messageAuthor(event);

        if (author.type === "bot") agents = true;
        if (event.role === "assistant" && author.type === "bot" && !reply)
          answerers.set(event.runId, { botId: author.botId, name: author.name });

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
          reactions: [],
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
          delegation.thinking = false;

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
        if (event.workDone) workDoneMessageId = event.messageId;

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

        if (!steers.has(event.runId)) steers.set(event.runId, 0);
        status = event.status;
        statusMessage = event.message;
        settleRun(event.runId, event.status, event.createdAt);

        if (terminal(event.status)) {
          lostConnection = event.reason === "connection" ? { message: event.message } : null;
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
      case "owner-changed":
        if (event.changedMissionId === event.missionId)
          for (const runId of seenRuns)
            if (!formerOwners.has(runId)) formerOwners.set(runId, event.from ?? "assistant");

        entries.push({
          kind: "owner-changed",
          id: `${event.runId}:owner:${event.sequence}`,
          runId: event.runId,
          missionId: event.changedMissionId,
          author: messageAuthor({ role: "user", author: event.author }),
          from: event.from,
          to: event.to,
          note: event.note ?? null,
          createdAt: event.createdAt,
        });
        break;
      case "mission-started":
        entries.push({
          kind: "started-mission",
          id: `${event.runId}:mission:${event.sequence}`,
          runId: event.runId,
          missionId: event.startedMissionId,
        });
        break;
      case "agent-message":
        entries.push({
          kind: "agent-message",
          id: `${event.runId}:agent-message:${event.sequence}`,
          runId: event.runId,
          sender: event.sender,
          target: event.target,
          ask: event.ask,
          stopped: event.stopped ?? null,
          text: event.text ?? null,
          createdAt: event.createdAt,
        });
        break;
      case "rule-proposed":
        entries.push({
          kind: "rule-proposal",
          id: `${event.runId}:proposal:${event.proposalId}`,
          runId: event.runId,
          proposalId: event.proposalId,
          rule: event.rule,
        });
        break;
      case "rule-refused":
        settleProposal(event.proposalId);
        break;
      case "agent-learned": {
        const learned: AgentLearned = {
          kind: "agent-learned",
          id: `${event.runId}:learned:${event.changeId}`,
          runId: event.runId,
          changeId: event.changeId,
          change: {
            kind: event.kind,
            created: event.created,
            target: event.target,
            summary: event.summary,
          },
          undone: false,
          proposed: event.proposalId !== undefined,
        };

        if (event.proposalId === undefined || !settleProposal(event.proposalId, learned))
          entries.push(learned);

        break;
      }
      case "reaction-removed":
        reactions.get(event.messageId)?.delete(event.emoji);
        break;
      case "agent-change-undone":
        for (const entry of entries)
          if (entry.kind === "agent-learned" && entry.changeId === event.changeId)
            entry.undone = true;
        break;
      case "tasks-updated": {
        if (delegation) break;
        const previous = entries.findIndex((entry) => entry.kind === "tasks");

        if (previous !== -1) entries.splice(previous, 1);

        if (event.tasks.length > 0)
          entries.push({ kind: "tasks", id: "tasks", runId: event.runId, tasks: event.tasks });

        break;
      }
      case "run-usage":
        if (delegation && event.report)
          delegation.tokens = event.report.models.reduce(
            (total, model) => total + (model.inputTokens ?? 0) + (model.outputTokens ?? 0),
            0,
          );
        break;
      case "notice":
        entries.push({
          kind: "notice",
          id: `${event.runId}:notice:${event.sequence}`,
          runId: event.runId,
          level: event.level,
          text: event.text,
          fromChef: event.source === "chef",
        });
        break;
    }
  }

  for (const [messageId, emojis] of reactions) {
    const message = segments.get(messageId)?.at(-1);

    if (message) message.reactions = [...emojis];
  }

  for (const approval of approvals.values()) {
    if (!approval.callId) continue;
    const tool = tools.get(`${approval.runId}:${approval.callId}`);

    if (tool && (tool.status === "pending" || tool.status === "running"))
      tool.awaitingApproval = true;
  }

  for (const [runId, agent] of answerers)
    for (const activity of activities.get(runId) ?? []) activity.agent ??= agent;

  return {
    entries: foldWorkIntoThinking(entries).filter(
      (entry) =>
        entry.kind !== "activity" ||
        entry.steps.length > 0 ||
        (!entry.settled && !terminal(entry.status)),
    ),
    approvals: [...approvals.values()].map((approval) => ({
      ...approval,
      asker: askerOf(approval.runId),
    })),
    status,
    statusMessage,
    connectionLoss: lostConnection && {
      ...lostConnection,
      resuming: status !== "idle" && !terminal(status),
    },
    workDoneMessageId: status === "completed" ? workDoneMessageId : null,
    usage: projectMissionUsage(events),
    contextUsage: projectContextUsage(events),
    agents,
  };
}
