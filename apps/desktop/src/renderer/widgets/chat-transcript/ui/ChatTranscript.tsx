import { transcriptBlocks, type TranscriptBlock } from "@chef/client-runtime/agent-exchange";
import type { EngineAccount } from "@chef/client-runtime/engine-capabilities";
import { forkBlocker, rewindBlocker } from "@chef/client-runtime/rewind";
import type {
  PrimaryActivity,
  ThreadMessage,
  ThreadNotice,
  ThreadProjection,
  ThreadInterface,
} from "@chef/client-runtime/thread-projection";
import {
  type AgentAvatarId,
  type AgentReference,
  type Bot,
  defaultAgentName,
  piAvatar,
  sameAuthor,
  type MessageImage,
  type Project,
} from "@chef/domain";
import { StreamingResponse } from "@chef/ui/agentui/streaming-response";
import { DropdownMenuItem } from "@chef/ui/components/dropdown-menu";
import { pluginMessage } from "@usechef/plugin-sdk/stable";
import { Match } from "effect";
import {
  Fragment,
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

import { serverOf } from "../../../shared/api";
import { PluginMenuItems, useHasPluginMenuItems } from "../../../shared/plugins";
import { AgentAvatarBadge, agentAvatarFor } from "../../../shared/ui/agent-avatar";
import { ResponseMarkdown } from "../../../shared/ui/markdown";
import { useGradualHistory } from "../model/use-gradual-history";
import { AgentExchangeBlock } from "./AgentExchangeBlock";
import { AgentLearnedRow } from "./AgentLearnedRow";
import { AgentLink, AgentMessageRow } from "./AgentMessageRow";
import {
  type AgentIdentity,
  agentIdentity,
  AgentName,
  type FollowedThinking,
  HandOffs,
  type HandOffItem,
  ThinkingBubble,
} from "./AgentTraces";
import { ApprovalRequest } from "./ApprovalRequest";
import {
  AuthorInitialView,
  ChatTranscriptView,
  ChefNoticeView,
  EmptyTranscriptView,
  ErrorNoticeView,
  ExtensionNoticeView,
  InterfaceView,
  InterlocutorDividerView,
  NoAnswerTextView,
  ResponseIssueView,
  RestoringView,
  StatusMessageView,
  WithdrawnInterfaceView,
} from "./ChatTranscriptView";
import { GenerativeUiBlock } from "./GenerativeUiBlock";
import { MessageActions } from "./MessageActions";
import { MessageAttachments, useResponseEmbeds } from "./MessageAttachments";
import { OwnerChangeRow } from "./OwnerChangeRow";
import { PullRequestWakeUpRow } from "./PullRequestWakeUpRow";
import { TaskList } from "./TaskList";
import { Message } from "./thread-transcript";
import { TranscriptFind } from "./TranscriptFind";
import { transcriptIndent, type TranscriptIndent, TranscriptRow } from "./TranscriptRow";
import { UserMessageText } from "./UserMessageText";

export type ChatThread = ThreadProjection & {
  loading: boolean;
  error: string | undefined;
  retry: () => void;
};

const plainAgentLabel = defaultAgentName;

function AssistantMarkdown({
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

const TranscriptInterface = memo(function TranscriptInterface({
  entry,
  indent,
  continued,
  onPrompt,
}: {
  entry: ThreadInterface;
  indent: TranscriptIndent;
  continued: boolean;
  onPrompt(prompt: string): void;
}) {
  if (entry.status === "withdrawn")
    return (
      <TranscriptRow indent={indent}>
        <WithdrawnInterfaceView title={entry.title} />
      </TranscriptRow>
    );

  return (
    <TranscriptRow indent={indent} align="edge">
      <InterfaceView
        title={entry.title}
        continued={continued}
        expandable={entry.status === "shown"}
      >
        <GenerativeUiBlock
          title={entry.title}
          program={entry.program}
          streaming={entry.status === "streaming"}
          onPrompt={onPrompt}
        />
      </InterfaceView>
    </TranscriptRow>
  );
});

function noticeParts(text: string): { source: string | null; body: string } {
  const match = /^([\w.@/-]+(?: [\w.@/-]+){0,2}): (.+)$/s.exec(text);

  const [, source, body] = match ?? [];

  return source && body ? { source, body } : { source: null, body: text };
}

const TranscriptNotice = memo(function TranscriptNotice({
  notice,
  indent,
}: {
  notice: ThreadNotice;
  indent: TranscriptIndent;
}) {
  if (notice.level === "error")
    return (
      <TranscriptRow indent={indent} align="edge">
        <ErrorNoticeView text={notice.text} />
      </TranscriptRow>
    );

  if (notice.fromChef)
    return (
      <TranscriptRow indent={indent}>
        <ChefNoticeView text={notice.text} />
      </TranscriptRow>
    );

  const { source, body } = noticeParts(notice.text);

  return (
    <TranscriptRow indent={indent}>
      <ExtensionNoticeView
        source={source}
        level={notice.level === "warning" ? "warning" : "note"}
        text={body}
      />
    </TranscriptRow>
  );
});

const sender = (message: ThreadMessage) =>
  message.role === "user" && message.author.type !== "person" ? "assistant" : message.role;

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
  onReply,
  onRewind,
  onFork,
}: MessageHandlers & {
  message: ThreadMessage;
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
      align={sender(message) === "user" ? "end" : "start"}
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

const TranscriptMessage = memo(function TranscriptMessage({
  message,
  thinking,
  thinkerNamed,
  followed,
  afterMessage,
  missionId,
  threadId,
  chatAgentId,
  label,
  showAuthor,
  continued,
  avatar,
  bots,
  live,
  streaming,
  repositories,
  rewindBlocked,
  forkBlocked,
  onReply,
  onRewind,
  onFork,
}: MessageHandlers & {
  bots: ReadonlyArray<Pick<Bot, "id" | "avatar">>;
  message: ThreadMessage | null;
  thinking: PrimaryActivity | null;
  thinkerNamed: boolean;
  followed: FollowedThinking;
  afterMessage: boolean;
  missionId: string | null;
  threadId: string;
  chatAgentId: string | null;
  label: string;
  showAuthor: boolean;
  continued: boolean;
  avatar: AgentAvatarId | null;
  live: boolean;
  streaming: boolean;
  repositories: Project["repositories"];
  rewindBlocked: string | null;
  forkBlocked: string | null;
}) {
  const shown = useStillThinking(!message && afterMessage && thinking?.steps.length === 0);

  if (!shown) return null;

  return (
    <Message
      from={message ? sender(message) : "assistant"}
      label={label}
      author={
        showAuthor
          ? {
              name: label,
              heading:
                message?.role === "user" && message.author.type === "bot" ? (
                  <>
                    Message from{" "}
                    <AgentLink
                      agent={{ botId: message.author.botId, name: message.author.name }}
                      bots={bots}
                    />
                  </>
                ) : undefined,
              continued,
              avatar: avatar ? (
                <AgentAvatarBadge
                  avatar={avatar}
                  mood={live && !continued ? "working" : undefined}
                  className="size-5.5"
                />
              ) : (
                <AuthorInitialView name={label} />
              ),
            }
          : undefined
      }
      context={
        message?.context ? (
          <MessageAttachments
            missionId={missionId}
            threadId={threadId}
            attachments={message.context.attachments}
          />
        ) : null
      }
      actions={
        message && !(message.role === "assistant" && live) ? (
          <SpokenActions
            message={message}
            missionId={missionId}
            threadId={threadId}
            chatAgentId={chatAgentId}
            rewindBlocked={rewindBlocked}
            forkBlocked={forkBlocked}
            onReply={onReply}
            onRewind={onRewind}
            onFork={onFork}
          />
        ) : null
      }
      thinking={
        thinking
          ? (answer) => (
              <ThinkingBubble
                activity={thinking}
                missionId={missionId}
                agentName={label}
                named={thinkerNamed}
                followed={followed}
              >
                {answer}
              </ThinkingBubble>
            )
          : undefined
      }
    >
      {message && (
        <SpokenText
          message={message}
          missionId={missionId}
          threadId={threadId}
          live={live}
          streaming={streaming}
          repositories={repositories}
        />
      )}
    </Message>
  );
});

export const ChatTranscript = memo(function ChatTranscript({
  missionId,
  threadId,
  repositories,
  thread,
  active,
  connectionLost,
  account,
  bots,
  onReply,
  onRewind,
  onFork,
  onPrompt,
  onFollowChange,
  viewportRef,
  rootAgent,
  start,
  empty,
}: {
  bots: ReadonlyArray<Pick<Bot, "id" | "name" | "avatar">>;
  rootAgent: AgentReference | null;
  missionId: string | null;
  threadId: string;
  repositories: Project["repositories"];
  thread: ChatThread;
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
}) {
  const leaveLiveEdge = useRef<(() => void) | null>(null);
  const agentLabel = plainAgentLabel;
  const authorLabel = (message: ThreadMessage) =>
    Match.value(message.author).pipe(
      Match.discriminatorsExhaustive("type")({
        person: (person) => person.name ?? "You",
        pi: () => agentLabel,
        bot: (bot) => bot.name,
        chef: () => "Chef",
      }),
    );

  const ownerChanged = thread.entries.findLastIndex((entry) => entry.kind === "owner-changed");
  const answererAt = (index: number) => (index > ownerChanged ? rootAgent : null);
  const handOffs = thread.entries.flatMap((entry, index) =>
    entry.kind === "owner-changed" && entry.missionId === missionId
      ? [{ index, from: entry.from }]
      : [],
  );

  const indentAt = (index: number) => {
    const next = handOffs.find((handOff) => handOff.index > index);

    return transcriptIndent(next ? next.from : rootAgent);
  };

  const latestIndent = transcriptIndent(rootAgent);
  const followed = useRef<string | null>(null);
  const blocks = useMemo(() => transcriptBlocks(thread.entries, handOffItem), [thread.entries]);
  const waiting = useGradualHistory(blocks.length);
  const answers = new Set(
    blocks.flatMap((_, position) => {
      const answer = answerTo(blocks, position, active);

      return answer ? [answer.id] : [];
    }),
  );

  const turnRow = (
    thinking: PrimaryActivity | null,
    message: ThreadMessage | null,
    index: number,
  ) => {
    const live = message ? active && !message.complete : thinking?.settled === false;
    const agent = thinking && (thinking.agent ?? answererAt(index));
    const turn = message?.turn ?? thinking?.turn;

    return (
      <TranscriptMessage
        message={message}
        thinking={thinking}
        thinkerNamed={agent !== null}
        followed={followed}
        afterMessage={thread.entries[index - 1]?.kind === "message"}
        missionId={missionId}
        threadId={threadId}
        chatAgentId={missionId === null ? (rootAgent?.botId ?? null) : null}
        label={message ? authorLabel(message) : (agent?.name ?? agentLabel)}
        showAuthor={
          message
            ? message.author.type === "bot" ||
              (message.author.type === "person" && message.author.name !== null)
            : agent !== null && agent.botId !== null
        }
        continued={
          message?.role !== "user" && turn !== undefined
            ? continuesBurst(thread.entries[index - 1], turn, message, agent)
            : false
        }
        avatar={
          message
            ? message.author.type === "person" || message.author.type === "chef"
              ? null
              : agentAvatarFor(message.author, bots)
            : agent && agentIdentity(agent, agentLabel, bots).avatar
        }
        bots={bots}
        live={live}
        streaming={live && !message?.responseError && !thread.loading && !thread.error}
        repositories={repositories}
        rewindBlocked={
          message &&
          rewindBlocker(
            account,
            { entries: thread.entries, active, connected: !connectionLost },
            message,
          )
        }
        forkBlocked={forkBlocker(account, { active, connected: !connectionLost })}
        onReply={onReply}
        onRewind={onRewind}
        onFork={onFork}
      />
    );
  };

  const switches = interlocutorSwitches(thread.entries, agentLabel, bots, answererAt);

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
      {blocks.map((block, position) => {
        if (position < waiting) return null;

        if (block.kind === "hand-offs")
          return (
            <TranscriptRow key={block.id} indent={indentAt(block.index)}>
              <HandOffs items={block.items} />
            </TranscriptRow>
          );

        if (block.kind === "exchange")
          return (
            <TranscriptRow key={block.exchange.id} indent={indentAt(block.index)}>
              <AgentExchangeBlock
                exchange={block.exchange}
                recipient={answererAt(block.index)}
                missionId={missionId}
                bots={bots}
              />
            </TranscriptRow>
          );

        const { entry, index } = block;

        if (answers.has(entry.id)) return null;

        const indent = indentAt(index);
        const answer = entry.kind === "activity" ? answerTo(blocks, position, active) : null;
        const switched = switches.get(entry.id) ?? (answer ? switches.get(answer.id) : undefined);

        const rendered = Match.value(entry).pipe(
          Match.discriminatorsExhaustive("kind")({
            activity: (activity) => {
              if (thread.status === "preparing" && thread.statusMessage) return null;

              return turnRow(activity, answer, index);
            },
            delegation: () => null,
            interface: (entry) => (
              <TranscriptInterface
                key={entry.id}
                entry={entry}
                indent={indent}
                continued={followsPi(thread.entries[index - 1], entry)}
                onPrompt={onPrompt}
              />
            ),
            notice: (notice) => (
              <TranscriptNotice key={notice.id} notice={notice} indent={indent} />
            ),
            "owner-changed": (change) => (
              <TranscriptRow key={change.id} indent={indent}>
                <OwnerChangeRow change={change} inMission={change.missionId === missionId} />
              </TranscriptRow>
            ),
            "started-mission": () => null,
            "agent-message": (entry) => (
              <TranscriptRow key={entry.id} indent={indent}>
                <AgentMessageRow entry={entry} bots={bots} />
              </TranscriptRow>
            ),
            "agent-learned": (learned) => (
              <TranscriptRow key={learned.id} indent={indent}>
                <AgentLearnedRow entry={learned} />
              </TranscriptRow>
            ),
            tasks: (tasks) => (
              <TranscriptRow key={tasks.id} indent={indent}>
                <TaskList entry={tasks} />
              </TranscriptRow>
            ),
            message: (message) => {
              const live = active && !message.complete;

              if (message.author.type === "chef" && message.context?.pullRequests?.length)
                return (
                  <TranscriptRow key={message.id} indent={indent}>
                    <PullRequestWakeUpRow
                      wakeUps={message.context.pullRequests}
                      answerer={answererAt(index)?.name ?? agentLabel}
                      text={message.text}
                    />
                  </TranscriptRow>
                );

              return message.role === "assistant" && !message.text && live
                ? null
                : turnRow(null, message, index);
            },
          }),
        );

        return rendered ? (
          <Fragment key={entry.id}>
            {switched && <InterlocutorDivider agent={switched} />}
            {rendered}
          </Fragment>
        ) : null;
      })}
      {thread.loading && <RestoringView />}
      {!thread.loading &&
        !thread.error &&
        !active &&
        thread.entries.length === 0 &&
        (empty ?? <EmptyTranscriptView />)}
      {thread.statusMessage &&
        thread.status !== "awaiting-approval" &&
        !responseIssue &&
        !thread.error && (
          <TranscriptRow indent={latestIndent}>
            <StatusMessageView
              text={thread.statusMessage}
              preparing={thread.status === "preparing"}
            />
          </TranscriptRow>
        )}
      {!connectionLost && !thread.loading && (responseIssue || thread.error) && (
        <TranscriptRow indent={latestIndent} align="edge">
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
            onRetry={thread.error ? thread.retry : undefined}
          />
        </TranscriptRow>
      )}
      {thread.approvals.map((approval) => (
        <TranscriptRow key={approval.approvalId} indent={latestIndent} align="edge">
          <ApprovalRequest missionId={missionId} threadId={threadId} approval={approval} />
        </TranscriptRow>
      ))}
    </ChatTranscriptView>
  );
});

function followsPi(
  previous: ThreadProjection["entries"][number] | undefined,
  entry: ThreadInterface,
): boolean {
  if (previous?.kind === "interface")
    return previous.status !== "withdrawn" && previous.runId === entry.runId;

  return (
    previous?.kind === "message" &&
    previous.role === "assistant" &&
    previous.author.type === "pi" &&
    previous.runId === entry.runId
  );
}

function answerTo<HandOff>(
  blocks: ReadonlyArray<TranscriptBlock<HandOff>>,
  position: number,
  active: boolean,
): ThreadMessage | null {
  const block = blocks[position];
  const next = blocks[position + 1];

  if (block?.kind !== "entry" || block.entry.kind !== "activity" || !block.entry.settled)
    return null;

  if (next?.kind !== "entry" || next.entry.kind !== "message") return null;
  const message = next.entry;

  return message.role === "assistant" &&
    message.turn === block.entry.turn &&
    (message.text !== "" || !active || message.complete)
    ? message
    : null;
}

function continuesBurst(
  previous: ThreadProjection["entries"][number] | undefined,
  turn: string,
  message: ThreadMessage | null,
  agent: AgentReference | null,
): boolean {
  if (previous?.kind !== "message" || previous.role !== "assistant") return false;
  if (!previous.text || previous.turn !== turn) return false;
  if (message) return sameAuthor(previous.author, message.author);

  return previous.author.type === "bot"
    ? previous.author.botId === agent?.botId
    : agent === null || agent.botId === null;
}

function interlocutorOf(
  entry: ThreadProjection["entries"][number],
  piLabel: string,
  bots: ReadonlyArray<Pick<Bot, "id" | "avatar">>,
  rootAgent: AgentReference | null,
): AgentIdentity | null {
  if ((entry.kind === "activity" || entry.kind === "message") && entry.agentReply) return null;

  if (entry.kind === "activity")
    return entry.steps.length === 0 && entry.settled
      ? null
      : agentIdentity(entry.agent ?? rootAgent ?? { botId: null, name: piLabel }, piLabel, bots);

  if (entry.kind !== "message" || entry.role !== "assistant" || !entry.text) return null;

  return entry.author.type === "bot"
    ? agentIdentity({ botId: entry.author.botId, name: entry.author.name }, piLabel, bots)
    : { name: piLabel, avatar: piAvatar };
}

function interlocutorSwitches(
  entries: ThreadProjection["entries"],
  piLabel: string,
  bots: ReadonlyArray<Pick<Bot, "id" | "avatar">>,
  answererAt: (index: number) => AgentReference | null,
): Map<string, AgentIdentity> {
  const switches = new Map<string, AgentIdentity>();
  let current: string | null = null;

  for (const [index, entry] of entries.entries()) {
    if (entry.kind === "owner-changed") {
      current = null;

      continue;
    }

    const interlocutor = interlocutorOf(entry, piLabel, bots, answererAt(index));

    if (interlocutor === null) continue;
    if (current !== null && interlocutor.name !== current && interlocutor.name !== piLabel)
      switches.set(entry.id, interlocutor);

    current = interlocutor.name;
  }

  return switches;
}

function InterlocutorDivider({ agent }: { agent: AgentIdentity }) {
  return (
    <InterlocutorDividerView name={agent.name}>
      <AgentName agent={agent} />
    </InterlocutorDividerView>
  );
}

function handOffItem(entry: ThreadProjection["entries"][number]): HandOffItem | null {
  return Match.value(entry).pipe(
    Match.when({ kind: "delegation" }, (delegation): HandOffItem => ({
      kind: "delegation",
      delegation,
    })),
    Match.when({ kind: "started-mission" }, (started): HandOffItem => ({
      kind: "mission",
      entry: started,
    })),
    Match.orElse(() => null),
  );
}
