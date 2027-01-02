import type { Repository } from "@chef/domain";
import type { PromptContext } from "@chef/protocol";
import { useRef, useState } from "react";

import { useDesktopState, userMessage } from "../../../shared/api";
import { useUnsent } from "../../../shared/model";
import {
  emptyComposerValue,
  noAttachments,
  PromptComposer,
  type PromptComposerHandle,
  promptContext,
  PromptSubmit,
} from "../../../shared/ui/prompt-composer";

const promptLimit = 16384;
const noRepositories: ReadonlyArray<Repository> = [];

export function InboxReply({
  threadId,
  name,
  projectId = null,
  missionId = null,
  chatBotId = null,
  agentAccountId,
  repositories = noRepositories,
  onSend,
}: {
  threadId: string;
  name: string | null;
  projectId?: string | null;
  missionId?: string | null;
  chatBotId?: string | null;
  agentAccountId: string | null;
  repositories?: ReadonlyArray<Repository>;
  onSend(text: string, context: PromptContext): Promise<void>;
}) {
  const { connectionLost } = useDesktopState();
  const [prompt, setPrompt] = useUnsent(`inbox:${threadId}`, emptyComposerValue);
  const [attachments, setAttachments] = useUnsent(`inbox:${threadId}:attachments`, noAttachments);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  const input = useRef<PromptComposerHandle>(null);

  async function send() {
    if (sending || connectionLost) return;

    if (!prompt.text.trim() || prompt.text.length > promptLimit) {
      setError(
        prompt.text.trim()
          ? "Shorten your message to 16,384 characters or fewer."
          : "Write a message before sending.",
      );

      input.current?.focus();

      return;
    }

    setSending(true);
    setError(undefined);
    setPrompt(emptyComposerValue);
    setAttachments(noAttachments);

    try {
      await onSend(prompt.text, promptContext(prompt, attachments));
    } catch (failure) {
      setPrompt(prompt);
      setAttachments(attachments);
      setError(userMessage(failure));
    } finally {
      setSending(false);
    }
  }

  return (
    <PromptComposer
      ref={input}
      value={prompt}
      onValueChange={setPrompt}
      attachments={attachments}
      onAttachmentsChange={setAttachments}
      projectId={projectId}
      missionId={missionId}
      chatBotId={chatBotId}
      agentAccountId={agentAccountId}
      repositories={repositories}
      onSubmit={() => void send()}
      background={{
        send: (value, files) => onSend(value.text, promptContext(value, files)),
        onValueChange: setPrompt,
      }}
      formLabel={name === null ? "Reply" : `Reply to ${name}`}
      label="Message"
      placeholder={
        connectionLost ? "Reconnect to reply." : name === null ? "Reply…" : `Reply to ${name}…`
      }
      disabled={sending || connectionLost}
      error={error}
      submit={
        <PromptSubmit label="Send message" busy={sending} disabled={sending || connectionLost} />
      }
    />
  );
}
