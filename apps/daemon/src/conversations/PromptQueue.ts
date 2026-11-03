import { randomUUID } from "node:crypto";

import type { MessageAttachment, PromptQueue as PromptQueueView } from "@chef/domain";
import type { SendMessageCommand } from "@chef/protocol";

export interface QueuedMessage {
  readonly id: string;
  readonly command: SendMessageCommand;
  readonly attachments: ReadonlyArray<MessageAttachment>;
}

interface ConversationQueue {
  threadId: string;
  paused: boolean;
  messages: QueuedMessage[];
}

export class PromptQueue {
  private readonly conversations = new Map<string, ConversationQueue>();

  add(command: SendMessageCommand, attachments: ReadonlyArray<MessageAttachment>): void {
    const message = { id: randomUUID(), command, attachments };
    const conversationId = command.conversationId ?? command.threadId;
    const queue = this.conversations.get(conversationId);

    if (queue) queue.messages.push(message);
    else
      this.conversations.set(conversationId, {
        threadId: command.threadId,
        paused: false,
        messages: [message],
      });
  }

  restore(message: QueuedMessage, index = 0, paused = false): void {
    const { threadId, conversationId = threadId } = message.command;
    const queue = this.conversations.get(conversationId);

    if (queue) queue.messages.splice(index, 0, message);
    else this.conversations.set(conversationId, { threadId, paused, messages: [message] });
  }

  take(
    conversationId: string,
    messageId: string,
  ): { message: QueuedMessage; index: number; paused: boolean } | undefined {
    const queue = this.conversations.get(conversationId);
    const index = queue?.messages.findIndex((message) => message.id === messageId) ?? -1;
    const message = queue?.messages[index];

    if (!queue || !message) return undefined;
    queue.messages.splice(index, 1);
    this.prune(conversationId, queue);

    return { message, index, paused: queue.paused };
  }

  move(
    conversationId: string,
    messageId: string,
    toIndex: number,
  ): "moved" | "unchanged" | "missing" {
    const messages = this.conversations.get(conversationId)?.messages;
    const from = messages?.findIndex((message) => message.id === messageId) ?? -1;

    if (!messages || from === -1) return "missing";
    const to = Math.max(0, Math.min(toIndex, messages.length - 1));

    if (to === from) return "unchanged";
    messages.splice(to, 0, ...messages.splice(from, 1));

    return "moved";
  }

  clear(conversationId: string): boolean {
    return this.conversations.delete(conversationId);
  }

  next(conversationId: string): QueuedMessage | undefined {
    const queue = this.conversations.get(conversationId);

    if (!queue || queue.paused) return undefined;
    const message = queue.messages.shift();

    this.prune(conversationId, queue);

    return message;
  }

  pause(conversationId: string): boolean {
    const queue = this.conversations.get(conversationId);

    if (!queue || queue.paused) return false;
    queue.paused = true;

    return true;
  }

  resume(conversationId: string): boolean {
    const queue = this.conversations.get(conversationId);

    if (!queue?.paused) return false;
    queue.paused = false;

    return true;
  }

  view(): PromptQueueView[] {
    return [...this.conversations].map(([conversationId, queue]) => ({
      threadId: queue.threadId,
      conversationId,
      paused: queue.paused,
      prompts: queue.messages.map(({ id, command, attachments }) => ({
        id,
        prompt: command.prompt,
        context: { mentions: command.context.mentions, attachments },
      })),
    }));
  }

  private prune(conversationId: string, queue: ConversationQueue): void {
    if (queue.messages.length === 0) this.conversations.delete(conversationId);
  }
}
