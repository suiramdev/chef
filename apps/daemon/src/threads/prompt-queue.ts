import { randomUUID } from "node:crypto";

import {
  messageContext,
  type MessageAttachment,
  type PromptQueue as PromptQueueView,
} from "@chef/domain";
import type { SendMessageCommand } from "@chef/protocol";

export interface QueuedMessage {
  readonly id: string;
  readonly command: SendMessageCommand;
  readonly attachments: ReadonlyArray<MessageAttachment>;
}

interface ThreadQueue {
  missionId: string;
  paused: boolean;
  messages: QueuedMessage[];
}

export class PromptQueue {
  private readonly threads = new Map<string, ThreadQueue>();

  add(command: SendMessageCommand, attachments: ReadonlyArray<MessageAttachment>): void {
    const message = { id: randomUUID(), command, attachments };
    const threadId = command.threadId ?? command.missionId;
    const queue = this.threads.get(threadId);

    if (queue) queue.messages.push(message);
    else
      this.threads.set(threadId, {
        missionId: command.missionId,
        paused: false,
        messages: [message],
      });
  }

  restore(message: QueuedMessage, index = 0, paused = false): void {
    const { missionId, threadId = missionId } = message.command;
    const queue = this.threads.get(threadId);

    if (queue) queue.messages.splice(index, 0, message);
    else this.threads.set(threadId, { missionId, paused, messages: [message] });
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

  move(threadId: string, messageId: string, toIndex: number): "moved" | "unchanged" | "missing" {
    const messages = this.threads.get(threadId)?.messages;
    const from = messages?.findIndex((message) => message.id === messageId) ?? -1;

    if (!messages || from === -1) return "missing";
    const to = Math.max(0, Math.min(toIndex, messages.length - 1));

    if (to === from) return "unchanged";
    messages.splice(to, 0, ...messages.splice(from, 1));

    return "moved";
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
      missionId: queue.missionId,
      threadId,
      paused: queue.paused,
      prompts: queue.messages.map(({ id, command, attachments }) => ({
        id,
        prompt: command.prompt,
        context: messageContext(command.context, attachments),
      })),
    }));
  }

  private prune(threadId: string, queue: ThreadQueue): void {
    if (queue.messages.length === 0) this.threads.delete(threadId);
  }
}
