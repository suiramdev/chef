import {
  agentMessageStopReason,
  askMentionedAgentToolName,
  listCredentialsToolName,
  requestCredentialToolName,
  subagentToolName,
  type ThreadStatus,
  worktreeSetupToolName,
} from "@chef/domain";
import { Match, Option, Schema } from "effect";

import { effortLabels } from "./agent-models";
import type { ActivityStep, EffortChange, FoldedEntry, PrimaryActivity } from "./thread-projection";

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
  | "message"
  | "interface"
  | "delegate"
  | "subagent"
  | "tool";

export type TraceKind =
  | "thought"
  | "narration"
  | "effort"
  | "mission"
  | "learned"
  | "notice"
  | "stopped"
  | TraceToolKind;

type StepBase = {
  id: string;
  status: TraceStatus;
  title: string;
  summary: string | null;
};

export type TraceStep =
  | (StepBase & { kind: "thought"; text: string; duration: number | null })
  | (StepBase & { kind: "narration"; text: string })
  | (StepBase & { kind: "effort"; change: EffortChange })
  | (StepBase & { kind: "entry"; of: TraceKind; entry: FoldedEntry })
  | (StepBase & {
      kind: "tool";
      tool: TraceToolKind;
      toolName: string;
      // SAFETY: why a step without a result stopped (stopped, interrupted, waiting for approval); null once it has a result.
      note: string | null;
      command: string | null;
      path: string | null;
      pattern: string | null;
      duration: number | null;
      input: string | null;
      output: string | null;
      recipient: string | null;
      message: string | null;
      ask: boolean;
    });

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
  finished: number;
  kinds: TraceKind[];
  current: TraceStep | null;
  thinking: string | null;
  startedAt: number;
  endedAt: number | null;
};

const toolKinds: Record<string, TraceToolKind> = {
  bash: "command",
  shell: "command",
  powershell: "command",
  exec: "command",
  [worktreeSetupToolName]: "command",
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
  update_tasks: "plan",
  skill: "skill",
  ask_agent: "agent",
  [askMentionedAgentToolName]: "agent",
  message_agent: "message",
  message_mission: "message",
  show_ui: "interface",
  openui_reference: "interface",
  delegate: "delegate",
  task: "delegate",
  [subagentToolName]: "subagent",
};

export const traceToolKind = (toolName: string): TraceToolKind =>
  toolKinds[toolName.toLowerCase()] ?? "tool";

const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

const ToolMessage = Schema.Struct({
  agent: Schema.optional(Schema.String),
  mission: Schema.optional(Schema.String),
  message: Schema.optional(Schema.String),
  ask: Schema.optional(Schema.Boolean),
  title: Schema.optional(Schema.String),
  credentials: Schema.optional(Schema.Array(Schema.Struct({ label: Schema.String }))),
});

const decodeToolMessage = Schema.decodeUnknownOption(Schema.fromJsonString(ToolMessage));

type ToolMessage = typeof ToolMessage.Type;

const titles: Record<
  TraceToolKind,
  (target: string | null, toolName: string, input: ToolMessage) => [string, string]
> = {
  command: (target, toolName) =>
    toolName === worktreeSetupToolName
      ? [`Setting up ${target ?? "the workspace"}`, `Ran the setup of ${target ?? "the workspace"}`]
      : ["Running a command", "Ran a command"],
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
  agent: (_target, _toolName, { agent }) => [
    `Asking ${agent ?? "another agent"}`,
    `Asked ${agent ?? "another agent"}`,
  ],
  message: (_target, toolName, { agent, mission, ask }) =>
    toolName.toLowerCase() === "message_mission"
      ? [`Posting in ${mission ?? "a mission"}`, `Posted in ${mission ?? "a mission"}`]
      : ask
        ? [`Asking ${agent ?? "an agent"}`, `Asked ${agent ?? "an agent"}`]
        : [`Messaging ${agent ?? "an agent"}`, `Messaged ${agent ?? "an agent"}`],
  interface: (_target, toolName) =>
    toolName.toLowerCase() === "openui_reference"
      ? ["Reading the interface reference", "Read the interface reference"]
      : ["Showing an interface", "Showed an interface"],
  delegate: () => ["Delegating a mission", "Delegated a mission"],
  subagent: () => ["Running sub-agents", "Ran sub-agents"],
  tool: (_target, toolName) =>
    toolName === requestCredentialToolName
      ? ["Asking for a credential", "Asked for a credential"]
      : toolName === listCredentialsToolName
        ? ["Checking saved credentials", "Checked saved credentials"]
        : [`Using ${toolName}`, `Used ${toolName}`],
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

const oneLine = (text: string | null | undefined) => {
  const line = text?.replace(/\s+/g, " ").trim();

  return line ? line : null;
};

export function effortSummary({ effort, previous }: EffortChange): string {
  return previous === null
    ? effortLabels[effort]
    : `${effortLabels[previous]} → ${effortLabels[effort]}`;
}

type Tool = PrimaryActivity["tools"][number];

function toolStep(tool: Tool, activity: PrimaryActivity, active: boolean): TraceStep {
  const kind = traceToolKind(tool.toolName);
  const { command, path, pattern } = tool.operation;
  const target = path ? baseName(path) : null;
  const sent = Option.getOrElse(decodeToolMessage(tool.input ?? ""), (): ToolMessage => ({}));
  const [working, done] = titles[kind](target, tool.toolName, sent);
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

  const message = kind === "message" ? (sent.message ?? null) : null;
  const recipient =
    kind === "message"
      ? ((tool.toolName.toLowerCase() === "message_mission" ? sent.mission : sent.agent) ?? null)
      : null;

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
    summary:
      oneLine(command) ??
      oneLine(message) ??
      oneLine(path) ??
      oneLine(pattern) ??
      oneLine(kind === "interface" ? sent.title : null) ??
      (tool.toolName === requestCredentialToolName
        ? oneLine(sent.credentials?.map(({ label }) => label).join(", "))
        : tool.toolName === listCredentialsToolName || tool.toolName === askMentionedAgentToolName
          ? null
          : oneLine(tool.input)),
    note,
    command: command ?? null,
    path: path ?? null,
    pattern: pattern ?? null,
    duration: seconds(tool.startedAt, tool.endedAt),
    input: tool.input ?? null,
    output: tool.output ?? null,
    recipient,
    message,
    ask: kind === "message" && sent.ask === true,
  };
}

const runStatus = (status: ThreadStatus): TraceStatus =>
  Match.value(status).pipe(
    Match.whenOr("preparing", "running", () => "active" as const),
    Match.when("awaiting-approval", () => "waiting" as const),
    Match.when("failed", () => "failed" as const),
    Match.when("completed", () => "complete" as const),
    Match.orElse(() => "pending" as const),
  );

function entryStep(id: string, entry: FoldedEntry): TraceStep | null {
  const base = { kind: "entry" as const, id, entry };

  return Match.value(entry).pipe(
    Match.discriminatorsExhaustive("kind")({
      delegation: (delegation): TraceStep => ({
        ...base,
        of: delegation.subagent ? "subagent" : "delegate",
        status: runStatus(delegation.status),
        title: delegation.subagent ? "Sub-agent" : "Delegated mission",
        summary: oneLine(delegation.mission),
      }),
      "started-mission": (): TraceStep => ({
        ...base,
        of: "mission",
        status: "complete",
        title: "Started a mission",
        summary: null,
      }),
      "agent-message": (sent): TraceStep | null =>
        sent.stopped
          ? {
              ...base,
              of: "stopped",
              status: "failed",
              title: `Chef stopped a message to ${sent.target.type === "agent" ? sent.target.name : "a mission"}`,
              summary: agentMessageStopReason(sent.stopped),
            }
          : null,
      "agent-learned": (learned): TraceStep => ({
        ...base,
        of: "learned",
        status: "complete",
        title: Match.value(learned.change.kind).pipe(
          Match.when("rule", () => "Added a rule"),
          Match.when("memory", () => "Saved a memory"),
          Match.when("skill", () =>
            learned.change.created ? "Created a skill" : "Updated a skill",
          ),
          Match.exhaustive,
        ),
        summary: oneLine(learned.change.summary),
      }),
      notice: (notice): TraceStep => ({
        ...base,
        of: "notice",
        status: "complete",
        title: notice.level === "warning" ? "Warning" : "Note",
        summary: oneLine(notice.text),
      }),
    }),
  );
}

const isActive = (activity: PrimaryActivity) =>
  !activity.settled && ["preparing", "running", "awaiting-approval"].includes(activity.status);

export const kindOf = (step: TraceStep): TraceKind =>
  Match.value(step).pipe(
    Match.when({ kind: "tool" }, (tool) => tool.tool),
    Match.when({ kind: "entry" }, (entry) => entry.of),
    Match.orElse((other) => other.kind),
  );

const spawns = (step: TraceStep) =>
  step.kind === "tool" && (step.tool === "subagent" || step.tool === "delegate");

function afterTheirSpawn(steps: TraceStep[]): TraceStep[] {
  const lastSpawn = steps.findLastIndex(spawns);
  const ordered: TraceStep[] = [];
  let waiting: TraceStep[] = [];

  steps.forEach((step, index) => {
    if (step.kind === "entry" && step.entry.kind === "delegation" && index < lastSpawn) {
      waiting.push(step);

      return;
    }

    ordered.push(step);

    if (spawns(step)) {
      ordered.push(...waiting);
      waiting = [];
    }
  });

  return [...ordered, ...waiting];
}

export function agentTrace(activity: PrimaryActivity): AgentTraceView {
  const active = isActive(activity);
  const tools = new Map(activity.tools.map((tool) => [tool.callId, tool]));
  const last = activity.steps.at(-1);

  const steps = afterTheirSpawn(
    activity.steps.flatMap((step: ActivityStep): TraceStep[] =>
      Match.value(step).pipe(
        Match.discriminatorsExhaustive("kind")({
          tool: ({ callId }) => {
            const tool = tools.get(callId);

            return tool ? [toolStep(tool, activity, active)] : [];
          },
          thinking: (thinking) => {
            const live = active && thinking === last;

            return [
              {
                kind: "thought" as const,
                id: thinking.id,
                text: thinking.text,
                status: live ? ("active" as const) : ("complete" as const),
                duration: live ? null : seconds(thinking.startedAt, thinking.endedAt),
                title: live ? "Thinking" : "Thought",
                summary: oneLine(thinking.text),
              },
            ];
          },
          narration: (narration) => {
            const live = active && narration === last;

            return [
              {
                kind: "narration" as const,
                id: narration.id,
                text: narration.text,
                status: live ? ("active" as const) : ("complete" as const),
                title: live ? "Writing notes" : "Wrote notes",
                summary: oneLine(narration.text),
              },
            ];
          },
          effort: (effort) => {
            const change: EffortChange = {
              effort: effort.effort,
              previous: effort.previous,
              reason: effort.reason,
              note: effort.note,
            };

            return [
              {
                kind: "effort" as const,
                id: effort.id,
                status: "complete" as const,
                change,
                title: "Changed effort",
                summary: effortSummary(change),
              },
            ];
          },
          entry: ({ id, entry }) => {
            const step = entryStep(id, entry);

            return step ? [step] : [];
          },
        }),
      ),
    ),
  );

  const outcome: TraceOutcome = active
    ? activity.status === "awaiting-approval" ||
      activity.tools.some((tool) => tool.awaitingApproval)
      ? "waiting"
      : "working"
    : Match.value(activity.status).pipe(
        Match.when("failed", () => "failed" as const),
        Match.when("interrupted", () => "interrupted" as const),
        Match.when("cancelled", () => "stopped" as const),
        Match.orElse(() => "completed" as const),
      );

  const ends = [
    activity.endedAt,
    activity.updatedAt,
    ...activity.tools.map((tool) => tool.endedAt),
  ].flatMap((time) => (time ? [Date.parse(time)] : []));

  const current = active
    ? (steps.findLast((step) => step.status === "active" || step.status === "waiting") ??
      steps.at(-1) ??
      null)
    : null;

  const settled = (step: TraceStep) => step.status === "complete" || step.status === "failed";

  return {
    outcome,
    steps,
    finished: active ? steps.filter(settled).length : steps.length,
    kinds: [...new Set((active ? steps.filter(settled) : steps).map(kindOf))],
    current,
    thinking: current?.kind === "thought" ? current.text.trim() || null : null,
    startedAt: Date.parse(activity.startedAt),
    endedAt: active ? null : Math.max(...ends),
  };
}

type ToolStep = Extract<TraceStep, { kind: "tool" }>;

export type TraceBlock =
  | { kind: "step"; id: string; step: TraceStep }
  | {
      kind: "tools";
      id: string;
      steps: ToolStep[];
      label: string;
      failed: number;
      current: ToolStep | null;
    };

const counted = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

const toolCounts: Record<TraceToolKind, (count: number) => string> = {
  command: (count) => `ran ${counted(count, "command", "commands")}`,
  read: (count) => `read ${counted(count, "file", "files")}`,
  edit: (count) => `edited ${counted(count, "file", "files")}`,
  write: (count) => `created ${counted(count, "file", "files")}`,
  search: (count) => `ran ${counted(count, "search", "searches")}`,
  list: (count) => `listed ${counted(count, "folder", "folders")}`,
  web: (count) => `made ${counted(count, "web request", "web requests")}`,
  plan: () => "updated the plan",
  skill: (count) => `loaded ${counted(count, "skill", "skills")}`,
  agent: (count) => `asked ${counted(count, "agent", "agents")}`,
  message: (count) => `sent ${counted(count, "message", "messages")}`,
  interface: (count) => `showed ${counted(count, "interface", "interfaces")}`,
  delegate: (count) => `delegated ${counted(count, "mission", "missions")}`,
  subagent: () => "ran sub-agents",
  tool: (count) => `used ${counted(count, "tool", "tools")}`,
};

const countedByPath: ReadonlySet<TraceToolKind> = new Set(["read", "edit", "write", "list"]);

export function toolsSummary(steps: ReadonlyArray<ToolStep>): string {
  const summary = [...Map.groupBy(steps, (step) => step.tool)]
    .map(([kind, calls]) =>
      toolCounts[kind](
        countedByPath.has(kind)
          ? new Set(calls.map((call) => call.path ?? call.id)).size
          : calls.length,
      ),
    )
    .join(", ");

  return summary.charAt(0).toUpperCase() + summary.slice(1);
}

export function traceBlocks(steps: ReadonlyArray<TraceStep>): TraceBlock[] {
  const runs: TraceStep[][] = [];

  for (const step of steps) {
    const run = runs.at(-1);

    if (step.kind === "tool" && run?.at(-1)?.kind === "tool") run.push(step);
    else runs.push([step]);
  }

  return runs.flatMap((run): TraceBlock[] => {
    const tools = run.flatMap((step) => (step.kind === "tool" ? [step] : []));
    const [first] = run;

    if (!first) return [];
    if (tools.length < 2) return [{ kind: "step", id: first.id, step: first }];

    return [
      {
        kind: "tools",
        id: first.id,
        steps: tools,
        label: toolsSummary(tools),
        failed: tools.filter((tool) => tool.status === "failed").length,
        current:
          tools.findLast((tool) => tool.status === "active" || tool.status === "waiting") ?? null,
      },
    ];
  });
}
