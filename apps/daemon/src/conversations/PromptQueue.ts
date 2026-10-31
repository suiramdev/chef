import { randomUUID } from "node:crypto";

import type { PromptQueue as PromptQueueView } from "@chef/domain";
import type { SendMessageCommand } from "@chef/protocol";

export interface QueuedMessage {
  readonly id: string;
  readonly command: SendMessageCommand;
}

interface ThreadQueue {
  paused: boolean;
  messages: QueuedMessage[];
}

// SAFETY: in memory only; a daemon restart drops queued prompts along with the runs they waited on.
export class PromptQueue {
  private readonly threads = new Map<string, ThreadQueue>();

  add(command: SendMessageCommand): QueuedMessage {
    const message = { id: randomUUID(), command };
    const queue = this.threads.get(command.threadId);

    if (queue) queue.messages.push(message);
    else this.threads.set(command.threadId, { paused: false, messages: [message] });

    return message;
  }

  restore(message: QueuedMessage, index = 0, paused = false): void {
    const queue = this.threads.get(message.command.threadId);

    if (queue) queue.messages.splice(index, 0, message);
    else this.threads.set(message.command.threadId, { paused, messages: [message] });
  }

  take(
    threadId: string,
    messageId: string,
  ): { message: QueuedMessage; index: number; paused: boolean } | undefined {
    const queue = this.threads.get(threadId);
    const index = queue?.messages.findIndex((message) => message.id === messageId) ?? -1;
    const message = queue?.messages[index];

    if (!queue || !message) return undefined;
    queue.messages.splice(index, 1);
    this.prune(threadId, queue);

    return { message, index, paused: queue.paused };
  }

  clear(threadId: string): boolean {
    return this.threads.delete(threadId);
  }

  next(threadId: string): QueuedMessage | undefined {
    const queue = this.threads.get(threadId);

    if (!queue || queue.paused) return undefined;
    const message = queue.messages.shift();

    this.prune(threadId, queue);

    return message;
  }

  pause(threadId: string): boolean {
    const queue = this.threads.get(threadId);

    if (!queue || queue.paused) return false;
    queue.paused = true;

    return true;
  }

  resume(threadId: string): boolean {
    const queue = this.threads.get(threadId);

    if (!queue?.paused) return false;
    queue.paused = false;

    return true;
  }

  view(): PromptQueueView[] {
    return [...this.threads].map(([threadId, queue]) => ({
      threadId,
      paused: queue.paused,
      prompts: queue.messages.map(({ id, command }) => ({
        id,
        prompt: command.prompt,
        attachments: command.context.attachmentIds.length,
      })),
    }));
  }

  private prune(threadId: string, queue: ThreadQueue): void {
    if (queue.messages.length === 0) this.threads.delete(threadId);
  }
}
