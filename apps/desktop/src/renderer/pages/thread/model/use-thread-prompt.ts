import type { PromptMention, PullRequest, Repository, Thread } from "@chef/domain";
import { useRef, useState } from "react";

import { desktop, useDesktopState } from "../../../shared/api";
import { engineSupports } from "../../../shared/lib/engine-capabilities";
import { promptDelivery } from "./prompt-delivery";
import type { ConversationState } from "./use-conversation";

export type ThreadPrompt = {
  unavailable: string | undefined;
  send(text: string, mentions: ReadonlyArray<PromptMention>): Promise<void>;
};

export function useThreadPrompt(
  thread: Thread,
  conversationId: string,
  conversation: Pick<ConversationState, "loading" | "error" | "status">,
): ThreadPrompt {
  const { view, connectionLost } = useDesktopState();
  const [sending, setSending] = useState(false);
  const submitting = useRef(false);
  const account =
    view.status === "ready"
      ? view.snapshot.agentAccounts.find((item) => item.id === thread.agentAccountId)
      : undefined;

  const unavailable = connectionLost
    ? "Reconnect to message the agent."
    : conversation.loading
      ? "Restoring the conversation…"
      : conversation.error
        ? "Restore the conversation to message the agent."
        : account?.enabled === false
          ? "Enable this Thread's account to message the agent."
          : sending
            ? "Sending to the agent…"
            : undefined;

  const delivery = promptDelivery(
    ["preparing", "running", "awaiting-approval"].includes(conversation.status),
    view.status === "ready" ? view.snapshot.conversationSettings.busyDelivery : "queue",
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
          threadId: thread.id,
          conversationId,
          prompt: text,
          context: { mentions, attachmentIds: [] },
          model: thread.model,
          effort: thread.effort,
          fastMode: thread.fastMode,
          approvalMode: thread.approvalMode,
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
