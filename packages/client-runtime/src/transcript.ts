import { type ConversationEvent, type ConversationStatus, withoutRewoundRuns } from "@chef/domain";

export type TranscriptItem =
  | {
      readonly kind: "message";
      readonly id: string;
      readonly role: "user" | "assistant";
      readonly text: string;
      readonly streaming: boolean;
    }
  | {
      readonly kind: "tool";
      readonly id: string;
      readonly toolName: string;
      readonly status: "pending" | "running" | "completed" | "failed";
      readonly detail: string | null;
    }
  | {
      readonly kind: "approval";
      readonly id: string;
      readonly toolName: string;
      readonly input: string;
      readonly decision: "allow" | "deny" | "withdrawn" | null;
    }
  | {
      readonly kind: "status";
      readonly id: string;
      readonly status: ConversationStatus;
      readonly message: string | null;
    };

export function mergeEvents(
  current: ReadonlyArray<ConversationEvent>,
  incoming: ReadonlyArray<ConversationEvent>,
): { events: ReadonlyArray<ConversationEvent>; gap: boolean; contiguousThrough: number } {
  const bySequence = new Map(current.map((event) => [event.sequence, event]));

  for (const event of incoming) bySequence.set(event.sequence, event);

  const events = [...bySequence.values()].sort((left, right) => left.sequence - right.sequence);
  const firstHole = events.findIndex((event, index) => event.sequence !== index + 1);
  const contiguousThrough = firstHole === -1 ? events.length : firstHole;

  return { events, gap: firstHole !== -1, contiguousThrough };
}

const visibleStatuses: ReadonlySet<ConversationStatus> = new Set([
  "failed",
  "interrupted",
  "cancelled",
]);

export function buildTranscript(events: ReadonlyArray<ConversationEvent>): Array<TranscriptItem> {
  const items: Array<TranscriptItem> = [];
  const positions = new Map<string, number>();

  const upsert = (key: string, item: TranscriptItem) => {
    const position = positions.get(key);

    if (position === undefined) {
      positions.set(key, items.length);
      items.push(item);
    } else items[position] = item;
  };

  for (const event of withoutRewoundRuns(events)) {
    if (event.type === "message-start") {
      upsert(`message:${event.messageId}`, {
        kind: "message",
        id: event.messageId,
        role: event.role,
        text: "",
        streaming: true,
      });
    } else if (event.type === "message-delta") {
      const key = `message:${event.messageId}`;
      const position = positions.get(key);
      const existing = position === undefined ? undefined : items[position];
      const text = existing?.kind === "message" ? existing.text + event.text : event.text;
      const role = existing?.kind === "message" ? existing.role : "assistant";
      upsert(key, { kind: "message", id: event.messageId, role, text, streaming: true });
    } else if (event.type === "message-end") {
      const position = positions.get(`message:${event.messageId}`);
      const existing = position === undefined ? undefined : items[position];

      if (position !== undefined && existing?.kind === "message")
        items[position] = { ...existing, streaming: false };
    } else if (event.type === "tool-activity") {
      upsert(`tool:${event.callId}`, {
        kind: "tool",
        id: event.callId,
        toolName: event.toolName,
        status: event.status,
        detail: event.operation.command ?? event.operation.path ?? event.operation.pattern ?? null,
      });
    } else if (event.type === "approval-requested") {
      upsert(`approval:${event.approvalId}`, {
        kind: "approval",
        id: event.approvalId,
        toolName: event.toolName,
        input: event.input,
        decision: null,
      });
    } else if (event.type === "approval-resolved") {
      const position = positions.get(`approval:${event.approvalId}`);
      const existing = position === undefined ? undefined : items[position];

      if (position !== undefined && existing?.kind === "approval")
        items[position] = { ...existing, decision: event.decision };
    } else if (event.type === "run-status" && visibleStatuses.has(event.status)) {
      upsert(`status:${event.sequence}`, {
        kind: "status",
        id: `${event.runId}:${event.sequence}`,
        status: event.status,
        message: event.message,
      });
    }
  }

  return items;
}

export function latestRunStatus(
  events: ReadonlyArray<ConversationEvent>,
): ConversationStatus | null {
  const visible = withoutRewoundRuns(events);

  for (let index = visible.length - 1; index >= 0; index -= 1) {
    const event = visible[index];

    if (event?.type === "run-status") return event.status;
  }

  return null;
}
