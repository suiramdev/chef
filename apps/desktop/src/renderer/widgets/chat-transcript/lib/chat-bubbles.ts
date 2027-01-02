import { exchangeItem } from "@chef/client-runtime/agent-exchange";
import type {
  AgentLearned,
  PrimaryActivity,
  RuleProposal,
  ThreadInterface,
  ThreadMessage,
  ThreadProjection,
} from "@chef/client-runtime/thread-projection";
import { worktreeSetupToolName } from "@chef/domain";

type Entry = ThreadProjection["entries"][number];

export type ChatBubble =
  | { kind: "message"; id: string; message: ThreadMessage; thoughts: PrimaryActivity[] }
  | { kind: "interface"; id: string; entry: ThreadInterface }
  | { kind: "rule"; id: string; entry: RuleProposal | AgentLearned }
  | { kind: "setup"; id: string; activity: PrimaryActivity };

const spoken = (message: ThreadMessage) =>
  exchangeItem(message) === null && !(message.role === "user" && message.author.type === "chef");

export function isLogged(entry: Entry): boolean {
  if (entry.kind === "message") return !spoken(entry);
  if (entry.kind === "interface") return entry.status === "withdrawn";
  if (entry.kind === "rule-proposal") return false;
  if (entry.kind === "agent-learned") return !entry.proposed;

  return entry.kind !== "activity" || entry.steps.length > 0;
}

export function bubbleHolding(bubbles: ReadonlyArray<ChatBubble>, messageId: string): number {
  const spokenAt = bubbles.findIndex(
    (bubble) => bubble.kind === "message" && bubble.message.messageId === messageId,
  );

  return spokenAt === -1
    ? bubbles.findIndex(
        (bubble) =>
          bubble.kind === "message" &&
          bubble.thoughts.some(({ steps }) =>
            steps.some((step) => step.kind === "narration" && step.id.split(":")[0] === messageId),
          ),
      )
    : spokenAt;
}

export function chatBubbles(entries: ReadonlyArray<Entry>): {
  bubbles: ChatBubble[];
  unanswered: PrimaryActivity[];
} {
  const bubbles: ChatBubble[] = [];
  let unanswered: PrimaryActivity[] = [];

  for (const entry of entries) {
    if (entry.kind === "activity" && entry.steps.length > 0) unanswered.push(entry);

    if (
      entry.kind === "activity" &&
      entry.tools.some(({ toolName }) => toolName === worktreeSetupToolName)
    )
      bubbles.push({ kind: "setup", id: `setup:${entry.id}`, activity: entry });

    if (entry.kind === "interface" && !isLogged(entry))
      bubbles.push({ kind: "interface", id: entry.id, entry });

    if (entry.kind === "rule-proposal" || (entry.kind === "agent-learned" && entry.proposed))
      bubbles.push({ kind: "rule", id: entry.id, entry });

    if (entry.kind !== "message" || !spoken(entry)) continue;
    if (entry.role === "assistant" && !entry.text && !entry.complete) continue;

    bubbles.push({
      kind: "message",
      id: entry.id,
      message: entry,
      thoughts: entry.role === "assistant" ? unanswered : [],
    });

    unanswered = [];
  }

  return { bubbles, unanswered };
}
