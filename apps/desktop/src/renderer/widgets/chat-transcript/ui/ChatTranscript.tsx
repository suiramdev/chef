import { agentTrace } from "@chef/client-runtime/agent-trace";
import type { EngineAccount } from "@chef/client-runtime/engine-capabilities";
import { unnamedAgent } from "@chef/client-runtime/mentions";
import { waitingReactions } from "@chef/client-runtime/reactions";
import { forkBlocker, rewindBlocker } from "@chef/client-runtime/rewind";
import type {
  PrimaryActivity,
  ThreadMessage,
  ThreadProjection,
} from "@chef/client-runtime/thread-projection";
import {
  type AgentReference,
  type HeldMessage,
  type MessageImage,
  type Project,
} from "@chef/domain";
import { StreamingResponse } from "@chef/ui/agentui/streaming-response";
import { DropdownMenuItem } from "@chef/ui/components/dropdown-menu";
import { Reactions } from "@chef/ui/components/reactions";
import { pluginMessage } from "@usechef/plugin-sdk/stable";
import { memo, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";

import { serverOf } from "../../../shared/api";
import { PluginMenuItems, useHasPluginMenuItems } from "../../../shared/plugins";
import { ResponseMarkdown } from "../../../shared/ui/markdown";
import { chatBubbles } from "../lib/chat-bubbles";
import { useGradualHistory } from "../model/use-gradual-history";
import { useMessageReactions } from "../model/use-message-reactions";
import { type SoughtMessage, useRevealedMessage } from "../model/use-sought-message";
import { AgentLearnedRow } from "./AgentLearnedRow";
import { FinishedLabel, LiveLabel, ThinkingSteps, WorktreeSetupSteps } from "./AgentTraces";
import { ApprovalRequest } from "./ApprovalRequest";
import {
  ChatTranscriptView,
  EmptyTranscriptView,
  NoAnswerTextView,
  ResponseIssueView,
  RestoringView,
} from "./ChatTranscriptView";
import { GenerativeUiBlock } from "./GenerativeUiBlock";
import { HeldMessages } from "./HeldMessages";
import { MessageActions, type MessageReact } from "./MessageActions";
import { MessageAttachments, useResponseEmbeds } from "./MessageAttachments";
import { MessageReaction } from "./MessageReaction";
import { RuleProposalCard } from "./RuleProposalCard";
import { ThoughtsTimeView, TypingBubbleView } from "./ThoughtsPeekView";
import { BubbleRow, Message, MessageBubble } from "./thread-transcript";
import { ToolCards } from "./ToolCards";
import { TranscriptFind } from "./TranscriptFind";
import { UserMessageText } from "./UserMessageText";

export type ChatThread = ThreadProjection & {
  loading: boolean;
  error: string | undefined;
  retry: () => void;
};

export function AssistantMarkdown({
  missionId,
  threadId,
  images,
  text,
  streaming,
}: {
  missionId: string | null;
  threadId: string;
  images: ReadonlyArray<MessageImage>;
  text: string;
  streaming: boolean;
}) {
  const renderImage = useResponseEmbeds(missionId, threadId, images);

  return <ResponseMarkdown text={text} streaming={streaming} renderImage={renderImage} />;
}

const pauseBeforeTyping = 500;

function useStillThinking(waits: boolean) {
  const [waited, setWaited] = useState(false);

  useEffect(() => {
    if (!waits) return;
    const timer = setTimeout(() => setWaited(true), pauseBeforeTyping);

    return () => clearTimeout(timer);
  }, [waits]);

  return !waits || waited;
}

type MessageHandlers = {
  onReply: ((message: ThreadMessage) => void) | undefined;
  onRewind: ((message: ThreadMessage) => Promise<boolean>) | undefined;
  onFork: ((message: ThreadMessage) => Promise<void>) | undefined;
};

function SpokenText({
  message,
  missionId,
  threadId,
  live,
  streaming,
  repositories,
}: {
  message: ThreadMessage;
  missionId: string | null;
  threadId: string;
  live: boolean;
  streaming: boolean;
  repositories: Project["repositories"];
}) {
  return message.role === "assistant" ? (
    <StreamingResponse
      status={message.responseError ? "error" : live ? "streaming" : "complete"}
      announce={false}
      showActions={false}
    >
      <AssistantMarkdown
        missionId={missionId}
        threadId={threadId}
        images={message.images}
        text={message.text}
        streaming={streaming}
      />
      {!message.text && <NoAnswerTextView live={live} />}
    </StreamingResponse>
  ) : (
    <UserMessageText
      missionId={missionId}
      threadId={threadId}
      attachments={message.context?.attachments ?? []}
      text={message.text}
      mentions={message.context?.mentions ?? []}
      repositories={repositories}
    />
  );
}

function SpokenActions({
  message,
  missionId,
  threadId,
  chatAgentId,
  rewindBlocked,
  forkBlocked,
  thoughts,
  react,
  onReply,
  onRewind,
  onFork,
}: MessageHandlers & {
  message: ThreadMessage;
  thoughts: ReactNode;
  react: MessageReact | undefined;
  missionId: string | null;
  threadId: string;
  chatAgentId: string | null;
  rewindBlocked: string | null;
  forkBlocked: string | null;
}) {
  const extended = useHasPluginMenuItems("message-menu");

  return (
    <MessageActions
      pluginItems={
        extended ? (
          <PluginMenuItems
            place="message-menu"
            context={{
              message: pluginMessage(serverOf(missionId ?? threadId), message),
              missionId,
              agentId: chatAgentId,
            }}
            Item={DropdownMenuItem}
          />
        ) : undefined
      }
      text={message.text}
      createdAt={message.createdAt}
      align={message.role === "user" ? "end" : "start"}
      thoughts={thoughts}
      react={react}
      onReply={onReply && message.text.trim() ? () => onReply(message) : undefined}
      rewind={
        onRewind
          ? {
              role: message.role,
              disabledReason: rewindBlocked,
              onRewind: () => onRewind(message),
            }
          : undefined
      }
      fork={
        onFork && message.role === "assistant" && !message.agentReply
          ? { disabledReason: forkBlocked, onFork: () => onFork(message) }
          : undefined
      }
    />
  );
}

type Thoughts = ReadonlyArray<PrimaryActivity>;

function ThoughtsOf({
  activity,
  timed,
  missionId,
}: {
  activity: PrimaryActivity;
  timed: boolean;
  missionId: string | null;
}) {
  const view = useMemo(() => agentTrace(activity), [activity]);
  const live = view.outcome === "working" || view.outcome === "waiting";

  return (
    <>
      {timed && (
        <ThoughtsTimeView>
          {live ? <LiveLabel view={view} /> : <FinishedLabel view={view} />}
        </ThoughtsTimeView>
      )}
      <ThinkingSteps steps={view.steps} />
      <ToolCards steps={view.steps} missionId={missionId} />
    </>
  );
}

const thoughtsOf = (thoughts: Thoughts, missionId: string | null) =>
  thoughts.map((activity) => (
    <ThoughtsOf
      key={activity.id}
      activity={activity}
      timed={thoughts.length === 1}
      missionId={missionId}
    />
  ));

function TypingBubble({
  thoughts,
  name,
  missionId,
  statusMessage,
}: {
  thoughts: Thoughts;
  name: string;
  missionId: string | null;
  statusMessage: string | null;
}) {
  const shown = useStillThinking(thoughts.length === 0);
  const latest = thoughts.at(-1);
  const current = latest ? agentTrace(latest).current?.title : statusMessage;

  if (!shown) return null;

  return (
    <BubbleRow from="assistant">
      <TypingBubbleView working={`${name} is working${current ? `: ${current}` : ""}`}>
        {thoughts.length > 0 ? thoughtsOf(thoughts, missionId) : null}
      </TypingBubbleView>
    </BubbleRow>
  );
}

const TranscriptMessage = memo(function TranscriptMessage({
  highlighted,
  message,
  thoughts,
  missionId,
  threadId,
  chatAgentId,
  label,
  live,
  streaming,
  repositories,
  rewindBlocked,
  forkBlocked,
  reactable,
  waiting,
  onReply,
  onRewind,
  onFork,
}: MessageHandlers & {
  highlighted: boolean;
  reactable: boolean;
  waiting: ReadonlyArray<string> | undefined;
  message: ThreadMessage;
  thoughts: Thoughts;
  missionId: string | null;
  threadId: string;
  chatAgentId: string | null;
  label: string;
  live: boolean;
  streaming: boolean;
  repositories: Project["repositories"];
  rewindBlocked: string | null;
  forkBlocked: string | null;
}) {
  const attachments = message.context?.attachments ?? [];

  const { reactions, pick } = useMessageReactions({
    missionId,
    threadId,
    messageId: message.messageId,
    taken: message.reactions,
    waiting,
  });

  const canReact = reactable && !live && Boolean(message.text.trim());

  return (
    <Message
      from={message.role}
      label={label}
      bubble={message.id}
      highlighted={highlighted}
      reactions={
        <Reactions align={message.role === "user" ? "end" : "start"}>
          {reactions.map(({ emoji, waiting, picked }) => (
            <MessageReaction
              key={emoji}
              emoji={emoji}
              waiting={waiting}
              picked={picked}
              onRemove={reactable ? () => pick(emoji) : undefined}
            />
          ))}
        </Reactions>
      }
      actions={
        live ? undefined : (
          <SpokenActions
            message={message}
            missionId={missionId}
            threadId={threadId}
            chatAgentId={chatAgentId}
            rewindBlocked={rewindBlocked}
            forkBlocked={forkBlocked}
            thoughts={thoughts.length > 0 ? thoughtsOf(thoughts, missionId) : undefined}
            react={
              canReact ? { reacted: reactions.map(({ emoji }) => emoji), onPick: pick } : undefined
            }
            onReply={onReply}
            onRewind={onRewind}
            onFork={onFork}
          />
        )
      }
    >
      {attachments.length > 0 && (
        <MessageAttachments missionId={missionId} threadId={threadId} attachments={attachments} />
      )}
      <SpokenText
        message={message}
        missionId={missionId}
        threadId={threadId}
        live={live}
        streaming={streaming}
        repositories={repositories}
      />
    </Message>
  );
});

function authorLabel({ author }: ThreadMessage): string {
  if (author.type === "bot") return author.name;

  if (author.type === "person") return author.name ?? "You";

  return author.type === "chef" ? "Chef" : unnamedAgent;
}

const noThoughts: Thoughts = [];

export const ChatTranscript = memo(function ChatTranscript({
  missionId,
  threadId,
  repositories,
  thread,
  held,
  active,
  connectionLost,
  account,
  reactable,
  onReply,
  onRewind,
  onFork,
  onPrompt,
  onFollowChange,
  viewportRef,
  rootAgent,
  start,
  empty,
  sought = null,
  onChooseModel,
}: {
  rootAgent: AgentReference | null;
  missionId: string | null;
  threadId: string;
  repositories: Project["repositories"];
  thread: ChatThread;
  held: ReadonlyArray<HeldMessage>;
  reactable: boolean;
  active: boolean;
  connectionLost: boolean;
  account: EngineAccount | undefined;
  onReply?: (message: ThreadMessage) => void;
  onRewind?: (message: ThreadMessage) => Promise<boolean>;
  onFork?: (message: ThreadMessage) => Promise<void>;
  onPrompt(prompt: string): void;
  onFollowChange(following: boolean): void;
  viewportRef: RefObject<HTMLElement | null>;
  start?: ReactNode;
  empty?: ReactNode;
  sought?: SoughtMessage | null;
  onChooseModel?: () => void;
}) {
  const leaveLiveEdge = useRef<(() => void) | null>(null);
  const { bubbles, unanswered } = useMemo(() => chatBubbles(thread.entries), [thread.entries]);
  const waiting = useGradualHistory(bubbles.length);
  const highlighted = useRevealedMessage({ sought, bubbles, waiting, viewportRef, leaveLiveEdge });
  const last = bubbles.at(-1);
  const answering =
    last?.kind === "message" && last.message.role === "assistant" && !last.message.complete;

  const typing = active && !thread.loading && !answering && thread.approvals.length === 0;
  const notice = thread.entries.findLast((entry) => entry.kind === "notice" && entry.fromChef);
  const responseIssue = thread.status === "failed" || thread.status === "interrupted";

  return (
    <ChatTranscriptView
      find={
        <TranscriptFind key={threadId} viewportRef={viewportRef} leaveLiveEdge={leaveLiveEdge} />
      }
      busy={
        waiting > 0 ||
        thread.loading ||
        thread.status === "preparing" ||
        thread.status === "running"
      }
      viewportRef={viewportRef}
      leaveLiveEdgeRef={leaveLiveEdge}
      onFollowChange={onFollowChange}
    >
      {waiting === 0 && start}
      {bubbles.map((bubble, position) => {
        if (position < waiting) return null;

        if (bubble.kind === "interface")
          return (
            <BubbleRow key={bubble.id} from="assistant">
              <MessageBubble from="assistant" wide>
                <GenerativeUiBlock
                  title={bubble.entry.title}
                  program={bubble.entry.program}
                  streaming={bubble.entry.status === "streaming"}
                  onPrompt={onPrompt}
                />
              </MessageBubble>
            </BubbleRow>
          );

        if (bubble.kind === "rule")
          return (
            <BubbleRow key={bubble.id} from="assistant">
              <MessageBubble from="assistant">
                {bubble.entry.kind === "rule-proposal" ? (
                  <RuleProposalCard proposal={bubble.entry} />
                ) : (
                  <AgentLearnedRow entry={bubble.entry} />
                )}
              </MessageBubble>
            </BubbleRow>
          );

        if (bubble.kind === "setup")
          return (
            <BubbleRow key={bubble.id} from="assistant">
              <MessageBubble from="assistant" wide>
                <WorktreeSetupSteps activity={bubble.activity} />
              </MessageBubble>
            </BubbleRow>
          );

        const { message } = bubble;
        const live = active && !message.complete;

        return (
          <TranscriptMessage
            key={bubble.id}
            highlighted={bubble.id === highlighted}
            message={message}
            thoughts={bubble.thoughts.length > 0 ? bubble.thoughts : noThoughts}
            missionId={missionId}
            threadId={threadId}
            chatAgentId={missionId === null ? (rootAgent?.botId ?? null) : null}
            label={authorLabel(message)}
            live={live}
            streaming={live && !message.responseError && !thread.loading && !thread.error}
            repositories={repositories}
            rewindBlocked={rewindBlocker(
              account,
              { entries: thread.entries, active, connected: !connectionLost },
              message,
            )}
            reactable={reactable}
            waiting={waitingReactions(held, message.messageId)}
            forkBlocked={forkBlocker(account, { active, connected: !connectionLost })}
            onReply={onReply}
            onRewind={onRewind}
            onFork={onFork}
          />
        );
      })}
      {thread.loading && <RestoringView />}
      {!thread.loading &&
        !thread.error &&
        !active &&
        thread.entries.length === 0 &&
        (empty ?? <EmptyTranscriptView />)}
      {!connectionLost && !thread.loading && (responseIssue || thread.error) && (
        <BubbleRow from="assistant">
          <ResponseIssueView
            issue={
              thread.error
                ? "unavailable"
                : thread.status === "interrupted"
                  ? "interrupted"
                  : "failed"
            }
            message={thread.statusMessage}
            error={thread.error}
            explained={notice?.kind === "notice" && notice.text === thread.statusMessage}
            onChooseModel={thread.error ? undefined : onChooseModel}
            onRetry={thread.error ? thread.retry : undefined}
          />
        </BubbleRow>
      )}
      {thread.approvals.map((approval) => (
        <ApprovalRequest
          key={approval.approvalId}
          missionId={missionId}
          threadId={threadId}
          approval={approval}
        />
      ))}
      {typing && (
        <TypingBubble
          key={last?.id ?? "first"}
          thoughts={unanswered}
          name={rootAgent?.name ?? unnamedAgent}
          missionId={missionId}
          statusMessage={thread.statusMessage}
        />
      )}
      <HeldMessages threadId={threadId} messages={held} repositories={repositories} />
    </ChatTranscriptView>
  );
});
