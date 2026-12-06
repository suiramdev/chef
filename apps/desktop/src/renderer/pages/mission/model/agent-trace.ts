import type { AgentReference } from "@chef/domain";
import { Match } from "effect";

import type { ActivityStep, Delegation, EffortChange, PrimaryActivity } from "./thread-projection";

export type TraceStatus = "complete" | "active" | "pending" | "waiting" | "failed";

export type TraceToolKind =
  | "command"
  | "read"
  | "edit"
  | "write"
  | "search"
  | "list"
  | "web"
  | "plan"
  | "skill"
  | "agent"
  | "delegate"
  | "tool";

export type TraceStep =
  | { kind: "thought"; id: string; text: string; status: TraceStatus; duration: number | null }
  | { kind: "narration"; id: string; text: string; status: TraceStatus }
  | { kind: "effort"; id: string; change: EffortChange }
  | { kind: "sent"; id: string; text: string }
  | {
      kind: "tool";
      id: string;
      tool: TraceToolKind;
      toolName: string;
      status: TraceStatus;
      title: string;
      // SAFETY: why a step without a result stopped (stopped, interrupted, waiting for approval); null once it has a result.
      note: string | null;
      command: string | null;
      path: string | null;
      pattern: string | null;
      duration: number | null;
    }
  | { kind: "reads"; id: string; paths: string[]; duration: number | null }
  | {
      kind: "conversation";
      id: string;
      agent: AgentReference;
      status: TraceStatus;
      title: string;
      note: string | null;
      duration: number | null;
      delegation: Delegation & { consult: NonNullable<Delegation["consult"]> };
    };

export type TraceSummary = {
  commands: number;
  reads: number;
  edits: number;
  searches: number;
  others: number;
  // SAFETY: seconds spent thinking across the Run's finished thoughts; null when the agent never thought aloud.
  thought: number | null;
  // SAFETY: every agent asked during the Run, once each, in the order first asked.
  agents: AgentReference[];
};

export type TraceOutcome =
  | "working"
  | "waiting"
  | "completed"
  | "failed"
  | "stopped"
  | "interrupted";

export type AgentTraceView = {
  outcome: TraceOutcome;
  steps: TraceStep[];
  summary: TraceSummary;
  current: string | null;
  // SAFETY: the latest thought while the Run works, streamed under the live status line.
  thinking: string | null;
  startedAt: number;
  endedAt: number | null;
  thoughtOnly: boolean;
};

const toolKinds: Record<string, TraceToolKind> = {
  bash: "command",
  shell: "command",
  powershell: "command",
  exec: "command",
  read: "read",
  view: "read",
  edit: "edit",
  multiedit: "edit",
  apply_patch: "edit",
  write: "write",
  create: "write",
  grep: "search",
  find: "search",
  glob: "search",
  search: "search",
  ls: "list",
  list: "list",
  websearch: "web",
  web_search: "web",
  webfetch: "web",
  web_fetch: "web",
  fetch: "web",
  todowrite: "plan",
  todo_write: "plan",
  update_plan: "plan",
  skill: "skill",
  ask_agent: "agent",
  delegate: "delegate",
  task: "delegate",
};

export const traceToolKind = (toolName: string): TraceToolKind =>
  toolKinds[toolName.toLowerCase()] ?? "tool";

const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

const titles: Record<TraceToolKind, (target: string | null, toolName: string) => [string, string]> =
  {
    command: () => ["Running a command", "Ran a command"],
    read: (target) =>
      target ? [`Reading ${target}`, `Read ${target}`] : ["Reading a file", "Read a file"],
    edit: (target) =>
      target ? [`Editing ${target}`, `Edited ${target}`] : ["Editing a file", "Edited a file"],
    write: (target) =>
      target ? [`Writing ${target}`, `Created ${target}`] : ["Writing a file", "Created a file"],
    search: () => ["Searching the code", "Searched the code"],
    list: (target) =>
      target ? [`Listing ${target}`, `Listed ${target}`] : ["Listing files", "Listed files"],
    web: () => ["Searching the web", "Searched the web"],
    plan: () => ["Updating the plan", "Updated the plan"],
    skill: () => ["Loading a skill", "Loaded a skill"],
    agent: () => ["Asking another agent", "Asked another agent"],
    delegate: () => ["Delegating a mission", "Delegated a mission"],
    tool: (_target, toolName) => [`Using ${toolName}`, `Used ${toolName}`],
  };

const seconds = (from: string, to: string | null | undefined) =>
  to ? Math.max(0, (Date.parse(to) - Date.parse(from)) / 1000) : null;

export function formatDuration(duration: number): string {
  if (duration < 1) return `${Math.max(0.1, Math.round(duration * 10) / 10)}s`;
  const whole = Math.round(duration);

  if (whole < 60) return `${whole}s`;
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;

  return rest === 0 ? `${minutes}m` : `${minutes}m ${rest}s`;
}

export const formatClock = (duration: number) => {
  const whole = Math.max(0, Math.floor(duration));

  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
};

type Tool = PrimaryActivity["tools"][number];

export type NameAgent = (agent: AgentReference) => string;

const asking = (status: Delegation["status"]) =>
  ["preparing", "running", "awaiting-approval"].includes(status);

// SAFETY: an approval asked anywhere down the exchange (the asked agent, or one it handed off to) holds the asker's step, while the asker's own Run still reads as running.
export const awaitsApproval = (delegation: Delegation): boolean =>
  delegation.status === "awaiting-approval" ||
  [...delegation.exchanges, ...delegation.rounds].some(
    (entry) => entry.kind === "delegation" && awaitsApproval(entry),
  );

// SAFETY: an ask tied to its consult reads as the exchange itself, led by the asked agent; its state is the consult's, which outlives the tool call only when the asker stopped waiting.
function conversationStep(
  tool: Tool,
  delegation: Delegation & { consult: NonNullable<Delegation["consult"]> },
  activity: PrimaryActivity,
  active: boolean,
  name: NameAgent,
): TraceStep {
  const agent = delegation.consult.agent;
  const who = name(agent);
  const live = active && asking(delegation.status);
  const waiting = live && awaitsApproval(delegation);

  const status: TraceStatus = Match.value(delegation.status).pipe(
    Match.when("completed", () => "complete" as const),
    Match.when("failed", () => "failed" as const),
    Match.whenOr("preparing", "running", "awaiting-approval", () =>
      waiting ? ("waiting" as const) : live ? ("active" as const) : ("pending" as const),
    ),
    Match.orElse(() => "pending" as const),
  );

  const note = Match.value(delegation.status).pipe(
    Match.when("failed", () => "Failed"),
    Match.when("cancelled", () => "Stopped"),
    Match.when("interrupted", () => "Interrupted"),
    Match.orElse(() =>
      !live && asking(delegation.status)
        ? activity.status === "interrupted"
          ? "Interrupted"
          : "Stopped"
        : null,
    ),
  );

  return {
    kind: "conversation",
    id: tool.callId,
    agent,
    status,
    // SAFETY: as in the Live story, a live step says what it waits on and an approval wait names the approval.
    title: waiting ? "Waiting for your approval" : live ? `Waiting for ${who}` : `Talked to ${who}`,
    note,
    duration: seconds(delegation.startedAt, delegation.endedAt ?? tool.endedAt),
    delegation,
  };
}

// SAFETY: as in the Live story, a live or waiting step shows no meta; a finished one reads "2 messages · 38s", led by how it ended when it did not finish.
export function conversationMeta(
  step: Extract<TraceStep, { kind: "conversation" }>,
  messages: number,
): string | undefined {
  if (step.status === "active" || step.status === "waiting") return undefined;

  return [
    step.note,
    messages > 0 ? `${messages} ${messages === 1 ? "message" : "messages"}` : null,
    step.duration === null ? null : formatDuration(step.duration),
  ]
    .filter(Boolean)
    .join(" · ");
}

function toolStep(
  tool: Tool,
  activity: PrimaryActivity,
  active: boolean,
  name: NameAgent,
): TraceStep {
  const conversation = tool.conversation;

  if (conversation?.consult)
    return conversationStep(
      tool,
      { ...conversation, consult: conversation.consult },
      activity,
      active,
      name,
    );

  const kind = traceToolKind(tool.toolName);
  const { command, path, pattern } = tool.operation;
  const target = path ? baseName(path) : null;
  const [working, done] = titles[kind](target, tool.toolName);
  const finished = tool.status === "completed" || tool.status === "failed";

  const status: TraceStatus = Match.value(tool.status).pipe(
    Match.when("completed", () => "complete" as const),
    Match.when("failed", () => "failed" as const),
    Match.orElse(() =>
      tool.awaitingApproval ? "waiting" : active ? ("active" as const) : ("pending" as const),
    ),
  );

  const note = finished
    ? null
    : Match.value(activity.status).pipe(
        Match.when("cancelled", () => "Stopped"),
        Match.when("interrupted", () => "Interrupted"),
        Match.whenOr("failed", "completed", () => "Result unavailable"),
        Match.orElse(() => (tool.awaitingApproval ? "Waiting for your approval" : null)),
      );

  return {
    kind: "tool",
    id: tool.callId,
    tool: kind,
    toolName: tool.toolName,
    status,
    // SAFETY: a failed edit or read never happened, so it keeps the wording of the attempt; a failed command still ran.
    title:
      tool.status === "failed"
        ? kind === "command"
          ? done
          : working
        : finished || !active
          ? done
          : working,
    note,
    command: command ?? null,
    path: path ?? null,
    pattern: pattern ?? null,
    duration: seconds(tool.startedAt, tool.endedAt),
  };
}

// SAFETY: back-to-back completed reads fold into one "Explored N files" step, so a run that reads a dozen files stays scannable. The group keeps its first read's id, so the row already on screen becomes the group instead of a new row replaying its entrance.
function groupReads(steps: TraceStep[]): TraceStep[] {
  const grouped: TraceStep[] = [];
  let run: Extract<TraceStep, { kind: "tool" }>[] = [];

  const flush = () => {
    if (run.length > 1)
      grouped.push({
        kind: "reads",
        id: run[0]!.id,
        paths: run.map((step) => step.path ?? step.title),
        duration: run.every((step) => step.duration !== null)
          ? run.reduce((total, step) => total + step.duration!, 0)
          : null,
      });
    else grouped.push(...run);

    run = [];
  };

  for (const step of steps) {
    if (step.kind === "tool" && step.tool === "read" && step.status === "complete") {
      run.push(step);

      continue;
    }

    flush();
    grouped.push(step);
  }

  flush();

  return grouped;
}

const currentLabel = (step: TraceStep) =>
  Match.value(step).pipe(
    Match.whenOr({ kind: "tool" }, { kind: "conversation" }, (tool) => tool.title),
    Match.when({ kind: "thought" }, () => "Thinking"),
    Match.when({ kind: "narration" }, () => "Writing notes"),
    Match.orElse(() => null),
  );

const isActive = (activity: PrimaryActivity) =>
  !activity.settled && ["preparing", "running", "awaiting-approval"].includes(activity.status);

export function agentTrace(
  activity: PrimaryActivity,
  name: NameAgent = (agent) => agent.name,
): AgentTraceView {
  const active = isActive(activity);
  const tools = new Map(activity.tools.map((tool) => [tool.callId, tool]));
  const last = activity.steps.findLast((step) => step.kind !== "sent");

  const steps = activity.steps.flatMap((step: ActivityStep): TraceStep[] =>
    Match.value(step).pipe(
      Match.discriminatorsExhaustive("kind")({
        tool: ({ callId }) => {
          const tool = tools.get(callId);

          return tool ? [toolStep(tool, activity, active, name)] : [];
        },
        thinking: (thinking) => [
          {
            kind: "thought" as const,
            id: thinking.id,
            text: thinking.text,
            status: active && thinking === last ? ("active" as const) : ("complete" as const),
            duration:
              active && thinking === last ? null : seconds(thinking.startedAt, thinking.endedAt),
          },
        ],
        narration: (narration) => [
          {
            kind: "narration" as const,
            id: narration.id,
            text: narration.text,
            status: active && narration === last ? ("active" as const) : ("complete" as const),
          },
        ],
        effort: (effort) => [
          {
            kind: "effort" as const,
            id: effort.id,
            change: {
              effort: effort.effort,
              previous: effort.previous,
              reason: effort.reason,
              note: effort.note,
            },
          },
        ],
        sent: (sent) => [{ kind: "sent" as const, id: sent.id, text: sent.text }],
      }),
    ),
  );

  const summary: TraceSummary = {
    commands: 0,
    reads: 0,
    edits: 0,
    searches: 0,
    others: 0,
    thought: null,
    agents: [],
  };

  for (const step of steps)
    if (step.kind === "thought" && step.duration !== null)
      summary.thought = (summary.thought ?? 0) + step.duration;

  const touched = { reads: new Set<string>(), edits: new Set<string>() };

  // SAFETY: a failed read or edit never touched the file, so only completed ones count as files read or edited.
  for (const tool of activity.tools) {
    const completed = tool.status === "completed";
    const kind = traceToolKind(tool.toolName);
    const key = tool.operation.path ?? tool.callId;
    const asked = tool.conversation?.consult?.agent;

    if (asked) {
      if (!summary.agents.some((agent) => agent.botId === asked.botId)) summary.agents.push(asked);
    } else if (kind === "command") summary.commands += 1;
    else if (kind === "read") {
      if (completed) touched.reads.add(key);
    } else if (kind === "edit" || kind === "write") {
      if (completed) touched.edits.add(key);
    } else if (kind === "search" || kind === "list" || kind === "web") summary.searches += 1;
    else summary.others += 1;
  }

  summary.reads = touched.reads.size;
  summary.edits = touched.edits.size;

  const outcome: TraceOutcome = active
    ? activity.status === "awaiting-approval" ||
      steps.some((step) => step.kind === "conversation" && step.status === "waiting") ||
      activity.tools.some((tool) => tool.awaitingApproval)
      ? "waiting"
      : "working"
    : Match.value(activity.status).pipe(
        Match.when("failed", () => "failed" as const),
        Match.when("interrupted", () => "interrupted" as const),
        Match.when("cancelled", () => "stopped" as const),
        Match.orElse(() => "completed" as const),
      );

  const current = steps.findLast(
    (step) =>
      (step.kind === "tool" ||
        step.kind === "conversation" ||
        step.kind === "thought" ||
        step.kind === "narration") &&
      (step.status === "active" || step.status === "waiting"),
  );

  const ends = [
    activity.endedAt,
    activity.updatedAt,
    ...activity.tools.map((tool) => tool.endedAt),
  ].flatMap((time) => (time ? [Date.parse(time)] : []));

  return {
    outcome,
    steps: groupReads(steps),
    summary,
    current: active && current ? currentLabel(current) : null,
    thinking: active
      ? steps
          .findLast(
            (step): step is Extract<TraceStep, { kind: "thought" }> => step.kind === "thought",
          )
          ?.text.trim() || null
      : null,
    startedAt: Date.parse(activity.startedAt),
    endedAt: active ? null : Math.max(...ends),
    thoughtOnly: activity.tools.length === 0,
  };
}
