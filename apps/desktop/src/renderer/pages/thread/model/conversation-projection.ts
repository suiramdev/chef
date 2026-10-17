import type {
  ConversationEvent,
  ConversationStatus,
  MessageContext,
  ToolActivity,
} from "@chef/domain";

import { projectThreadUsage, type ThreadUsageSummary } from "./thread-usage";

type ConversationMessage = {
  kind: "message";
  id: string;
  runId: string;
  role: "user" | "assistant";
  text: string;
  complete: boolean;
  responseError: boolean;
  interim: boolean;
  context: MessageContext | null;
};

type DelegatedTool = Pick<ToolActivity, "callId" | "toolName" | "status" | "operation">;

export type Delegation = {
  kind: "delegation";
  id: string;
  task: string;
  tools: ReadonlyArray<string>;
  status: ConversationStatus;
  statusMessage: string | null;
  text: string;
  startedAt: string;
  toolCalls: number;
  latestTool: DelegatedTool | null;
};

export type PrimaryActivity = {
  kind: "activity";
  id: string;
  runId: string;
  status: ConversationStatus;
  settled: boolean;
  tools: Array<
    { -readonly [Key in keyof ToolActivity]: ToolActivity[Key] } & { awaitingApproval: boolean }
  >;
};

type Approval = Extract<ConversationEvent, { type: "approval-requested" }>;

export type ConversationProjection = {
  entries: Array<ConversationMessage | Delegation | PrimaryActivity>;
  approvals: Approval[];
  status: ConversationStatus | "idle";
  statusMessage: string | null;
  usage: ThreadUsageSummary;
};

const terminal = (status: ConversationStatus) =>
  ["completed", "failed", "cancelled", "interrupted"].includes(status);

export function projectConversation(
  events: ReadonlyArray<ConversationEvent>,
): ConversationProjection {
  const entries: ConversationProjection["entries"] = [];
  const segments = new Map<string, ConversationMessage[]>();
  const delegations = new Map<string, Delegation>();
  const delegatedCalls = new Set<string>();
  const approvals = new Map<string, Approval>();
  const activities = new Map<string, PrimaryActivity[]>();
  const latest = new Map<string, ConversationMessage | PrimaryActivity>();
  const tools = new Map<string, PrimaryActivity["tools"][number]>();

  function follow(runId: string, segment: ConversationMessage | PrimaryActivity) {
    const previous = latest.get(runId);

    if (previous?.kind === "message") {
      previous.complete = true;
      previous.interim = true;
    } else if (previous) previous.settled = true;

    latest.set(runId, segment);
    entries.push(segment);
  }

  function activityFor(runId: string) {
    const last = entries.at(-1);

    if (last?.kind === "activity" && last.runId === runId) return last;
    const groups = activities.get(runId) ?? [];
    const activity: PrimaryActivity = {
      kind: "activity",
      id: `${runId}:${groups.length}`,
      runId,
      status: groups.at(-1)?.status ?? "running",
      settled: false,
      tools: [],
    };

    groups.push(activity);
    activities.set(runId, groups);
    follow(runId, activity);

    return activity;
  }

  let status: ConversationProjection["status"] = "idle";
  let statusMessage: string | null = null;

  for (const event of events) {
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

          activityFor(event.runId).tools.push(started);
          tools.set(key, started);
        }

        break;
      }
      case "run-started": {
        const started: Delegation = {
          kind: "delegation",
          id: event.runId,
          task: event.task,
          tools: event.tools,
          status: "running",
          statusMessage: null,
          text: "",
          startedAt: event.createdAt,
          toolCalls: 0,
          latestTool: null,
        };

        entries.push(started);
        delegations.set(started.id, started);

        break;
      }
      case "message-start": {
        if (delegation) break;
        const message: ConversationMessage = {
          kind: "message",
          id: event.messageId,
          runId: event.runId,
          role: event.role,
          text: "",
          complete: false,
          responseError: false,
          interim: false,
          context: event.role === "user" ? (event.context ?? null) : null,
        };

        segments.set(message.id, [message]);

        if (event.role === "assistant") {
          follow(event.runId, message);

          break;
        }

        entries.push(message);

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
            text: "",
            complete: false,
            interim: false,
          };

          list.push(segment);
          follow(event.runId, segment);
        }

        segment.text += event.text;

        break;
      }
      case "message-end": {
        for (const segment of segments.get(event.messageId) ?? []) segment.complete = true;
        break;
      }
      case "run-status":
        if (delegation) {
          delegation.status = event.status;
          delegation.statusMessage = event.message;

          if (terminal(event.status))
            for (const [id, approval] of approvals)
              if (approval.runId === delegation.id) approvals.delete(id);

          break;
        }

        status = event.status;
        statusMessage = event.message;
        const groups = activities.get(event.runId);
        if (groups) for (const activity of groups) activity.status = event.status;
        else if (!terminal(event.status)) activityFor(event.runId).status = event.status;
        if (terminal(status)) {
          approvals.clear();

          for (const entry of entries)
            if (entry.kind === "message" && entry.runId === event.runId) {
              entry.complete = true;
              entry.responseError = status === "failed" || status === "interrupted";
            }
        }
        break;
      case "approval-requested":
        approvals.set(event.approvalId, event);
        break;
      case "approval-resolved":
        approvals.delete(event.approvalId);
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
    entries: entries.filter(
      (entry) =>
        entry.kind !== "activity" ||
        entry.tools.length > 0 ||
        (!entry.settled && !terminal(entry.status)),
    ),
    approvals: [...approvals.values()],
    status,
    statusMessage,
    usage: projectThreadUsage(events),
  };
}
