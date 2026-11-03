import type { PromptMention, PullRequest, Repository, Task } from "@chef/domain";
import { useRef, useState } from "react";

import { desktop, useDesktopState } from "../../../shared/api";
import { engineSupports } from "../../../shared/lib/engine-capabilities";
import { promptDelivery } from "./prompt-delivery";
import type { ThreadState } from "./use-thread";

export type TaskPrompt = {
  unavailable: string | undefined;
  send(text: string, mentions: ReadonlyArray<PromptMention>): Promise<void>;
};

export function useTaskPrompt(
  task: Task,
  threadId: string,
  thread: Pick<ThreadState, "loading" | "error" | "status">,
): TaskPrompt {
  const { view, connectionLost } = useDesktopState();
  const [sending, setSending] = useState(false);
  const submitting = useRef(false);
  const account =
    view.status === "ready"
      ? view.snapshot.agentAccounts.find((item) => item.id === task.agentAccountId)
      : undefined;

  const unavailable = connectionLost
    ? "Reconnect to message the agent."
    : thread.loading
      ? "Restoring the thread…"
      : thread.error
        ? "Restore the thread to message the agent."
        : account?.enabled === false
          ? "Enable this Task's account to message the agent."
          : sending
            ? "Sending to the agent…"
            : undefined;

  const delivery = promptDelivery(
    ["preparing", "running", "awaiting-approval"].includes(thread.status),
    view.status === "ready" ? view.snapshot.threadSettings.busyDelivery : "queue",
    engineSupports(account, "turns.steer"),
  );

  return {
    unavailable,
    async send(text, mentions) {
      if (submitting.current || unavailable) return;
      submitting.current = true;
      setSending(true);

      try {
        await desktop.sendMessage({
          type: "send-message",
          taskId: task.id,
          threadId,
          prompt: text,
          context: { mentions, attachmentIds: [] },
          model: task.model,
          effort: task.effort,
          fastMode: task.fastMode,
          approvalMode: task.approvalMode,
          delivery,
        });
      } finally {
        submitting.current = false;
        setSending(false);
      }
    },
  };
}

export function conflictFixPrompt(
  pullRequest: PullRequest,
  repository: Pick<Repository, "id" | "name">,
): { text: string; mentions: ReadonlyArray<PromptMention> } {
  const mention = `@${repository.name}`;
  const intro = `Resolve the merge conflicts of pull request #${pullRequest.number} in `;
  const source = pullRequest.baseRepository
    ? `${pullRequest.baseRepository}'s ${pullRequest.baseBranch}`
    : pullRequest.baseBranch;

  return {
    text: `${intro}${mention}. Merge the latest ${source} into ${pullRequest.headBranch}, resolve every conflict while keeping the intent of both sides, and run the checks that cover the files you touched. Then commit the merge and push ${pullRequest.headBranch} so the pull request updates.`,
    mentions: [
      {
        start: intro.length,
        end: intro.length + mention.length,
        target: { type: "repository", repositoryId: repository.id },
      },
    ],
  };
}
