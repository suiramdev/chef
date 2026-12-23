import { IconChevronDownSmall } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronDownSmall";
import { IconChevronRightSmall } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronRightSmall";
import { IconCircleInfo } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleInfo";
import { IconExclamationTriangle } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconExclamationTriangle";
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
import { MessageScroller } from "@chef/ui/agentui/message-scroller";
import { StreamingResponse } from "@chef/ui/agentui/streaming-response";
import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@chef/ui/components/empty";
import { Marker, MarkerContent, MarkerIcon } from "@chef/ui/components/marker";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Separator } from "@chef/ui/components/separator";
import { Spinner } from "@chef/ui/components/spinner";
import { Elevated } from "@chef/ui/fluid/elevated";
import { Match } from "effect";
import { Fragment, memo, useRef, useState, type ReactNode, type RefObject } from "react";

import type { EngineAccount } from "../../../shared/lib/engine-capabilities";
import { AgentAvatarBadge, agentAvatarFor } from "../../../shared/ui/agent-avatar";
import { ResponseMarkdown } from "../../../shared/ui/markdown";
import { transcriptBlocks } from "../model/agent-exchange";
import { forkBlocker, rewindBlocker } from "../model/rewind";
import type {
  ThreadMessage,
  ThreadNotice,
  ThreadProjection,
  ThreadInterface,
} from "../model/thread-projection";
import { AgentExchangeBlock } from "./AgentExchangeBlock";
import { AgentLearnedRow } from "./AgentLearnedRow";
import { AgentLink, AgentMessageRow } from "./AgentMessageRow";
import {
  type AgentIdentity,
  agentIdentity,
  AgentName,
  HandOffs,
  type HandOffItem,
  PrimaryRunTrace,
} from "./AgentTraces";
import { ApprovalRequest } from "./ApprovalRequest";
import { GenerativeUiBlock } from "./GenerativeUiBlock";
import { MessageActions } from "./MessageActions";
import { MessageAttachments, useResponseImages } from "./MessageAttachments";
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
  const renderImage = useResponseImages(missionId, threadId, images);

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
  const [expanded, setExpanded] = useState(false);

  if (entry.status === "withdrawn")
    return (
      <TranscriptRow indent={indent}>
        <p className="offscreen-entry text-sm text-muted-foreground">
          {entry.title
            ? `“${entry.title}” couldn't be shown.`
            : "This interface couldn't be shown."}
        </p>
      </TranscriptRow>
    );

  return (
    <TranscriptRow indent={indent} align="edge">
      <div className="offscreen-entry flex w-full min-w-0 items-start gap-2.5">
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
          {continued ? null : (
            <p className="text-xs font-normal text-muted-foreground">
              {entry.title || "Interface"}
            </p>
          )}
          <Elevated offset={2} shadowLevel={2} className="relative w-full min-w-0 rounded-2xl p-3">
            <div className={expanded ? "" : "max-h-112 overflow-y-auto"}>
              <GenerativeUiBlock
                title={entry.title}
                program={entry.program}
                streaming={entry.status === "streaming"}
                onPrompt={onPrompt}
              />
            </div>
          </Elevated>
          {entry.status === "shown" && (
            <Button variant="ghost" size="sm" onClick={() => setExpanded((open) => !open)}>
              {expanded ? "Collapse" : "Expand"}
            </Button>
          )}
        </div>
      </div>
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
  const [open, setOpen] = useState(false);

  if (notice.level === "error")
    return (
      <TranscriptRow indent={indent} align="edge">
        <Alert variant="destructive">
          <IconExclamationTriangle aria-hidden="true" />
          <AlertDescription>
            <p className="whitespace-pre-wrap break-words">{notice.text}</p>
          </AlertDescription>
        </Alert>
      </TranscriptRow>
    );

  if (notice.fromChef)
    return (
      <TranscriptRow indent={indent}>
        <p className="flex items-start gap-2 text-sm text-muted-foreground">
          <IconCircleInfo aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 break-words">{notice.text}</span>
        </p>
      </TranscriptRow>
    );

  const { source, body } = noticeParts(notice.text);
  const kind = notice.level === "warning" ? "a warning" : "a note";

  return (
    <TranscriptRow indent={indent}>
      <Collapsible open={open} onOpenChange={setOpen} role="status">
        <Marker render={<CollapsibleTrigger />}>
          <MarkerIcon>
            {notice.level === "warning" ? <IconExclamationTriangle /> : <IconCircleInfo />}
          </MarkerIcon>
          <MarkerContent>
            {source ?? "An extension"} reported {kind}
          </MarkerContent>
          <MarkerIcon>{open ? <IconChevronDownSmall /> : <IconChevronRightSmall />}</MarkerIcon>
        </Marker>
        <CollapsibleContent>
          <Marker>
            <MarkerIcon />
            <MarkerContent className="whitespace-pre-wrap">{body}</MarkerContent>
          </Marker>
        </CollapsibleContent>
      </Collapsible>
    </TranscriptRow>
  );
});

const sender = (message: ThreadMessage) =>
  message.role === "user" && message.author.type !== "person" ? "assistant" : message.role;

const TranscriptMessage = memo(function TranscriptMessage({
  message,
  missionId,
  threadId,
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
}: {
  bots: ReadonlyArray<Pick<Bot, "id" | "avatar">>;
  message: ThreadMessage;
  missionId: string | null;
  threadId: string;
  label: string;
  showAuthor: boolean;
  continued: boolean;
  avatar: AgentAvatarId | null;
  live: boolean;
  streaming: boolean;
  repositories: Project["repositories"];
  rewindBlocked: string | null;
  forkBlocked: string | null;
  onReply: ((message: ThreadMessage) => void) | undefined;
  onRewind: ((message: ThreadMessage) => Promise<boolean>) | undefined;
  onFork: ((message: ThreadMessage) => Promise<void>) | undefined;
}) {
  return (
    <Message
      from={sender(message)}
      label={label}
      author={
        showAuthor
          ? {
              name: label,
              heading:
                message.role === "user" && message.author.type === "bot" ? (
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
                  mood={live ? "working" : undefined}
                  className="size-5.5"
                />
              ) : (
                <span className="grid size-5.5 place-items-center rounded-full bg-muted text-muted-foreground">
                  <span className="text-xs font-semibold">{label.slice(0, 1).toUpperCase()}</span>
                </span>
              ),
            }
          : undefined
      }
      context={
        <>
          {message.context && (
            <MessageAttachments
              missionId={missionId}
              threadId={threadId}
              attachments={message.context.attachments}
            />
          )}
        </>
      }
      actions={
        message.role === "assistant" && live ? null : (
          <>
            <MessageActions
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
          </>
        )
      }
    >
      {message.role === "assistant" ? (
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
          {!message.text && (
            <p className="text-muted-foreground">
              {live ? (
                <ThinkingShimmer>Waiting for the agent…</ThinkingShimmer>
              ) : (
                "No response text was returned."
              )}
            </p>
          )}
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
  const switches = interlocutorSwitches(thread.entries, agentLabel, bots, answererAt);

  const responseIssue = Match.value(thread.status).pipe(
    Match.when("failed", () => "Response failed"),
    Match.when("interrupted", () => "Response interrupted"),
    Match.orElse(() => undefined),
  );

  return (
    <div className="relative h-full">
      <TranscriptFind key={threadId} viewportRef={viewportRef} leaveLiveEdge={leaveLiveEdge} />
      <MessageScroller
        className="h-full"
        navigation="rail"
        contentClassName="mx-auto flex w-full max-w-3xl flex-col gap-6 pt-1 pb-10"
        smooth={false}
        onFollowChange={onFollowChange}
        viewportRef={viewportRef}
        leaveLiveEdgeRef={leaveLiveEdge}
        viewportProps={{
          role: "region",
          "aria-label": "Conversation transcript",
          tabIndex: 0,
        }}
        contentProps={{
          role: "log",
          "aria-label": "Messages",
          "aria-live": "polite",
          "aria-relevant": "additions text",
          "aria-busy":
            thread.loading || thread.status === "preparing" || thread.status === "running",
        }}
      >
        {start}
        {transcriptBlocks(thread.entries, handOffItem).map((block) => {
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
          const indent = indentAt(index);

          const switched = switches.get(entry.id);
          const rendered = Match.value(entry).pipe(
            Match.discriminatorsExhaustive("kind")({
              activity: (activity) => {
                if (activity.steps.length === 0) return null;
                const answered = activityAnsweredBy(activity, answererAt(index));

                return (
                  <PrimaryRunTrace
                    key={activity.id}
                    activity={answered}
                    agentLabel={agentLabel}
                    bots={bots}
                    indent={activity.agent ? transcriptIndent(activity.agent) : indent}
                  />
                );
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

                return message.role === "assistant" && !message.text && live ? null : (
                  <TranscriptMessage
                    key={message.id}
                    message={message}
                    missionId={missionId}
                    threadId={threadId}
                    label={authorLabel(message)}
                    showAuthor={
                      message.author.type === "bot" ||
                      (message.author.type === "person" && message.author.name !== null)
                    }
                    continued={continuesBurst(thread.entries[index - 1], message)}
                    avatar={
                      message.author.type === "person" || message.author.type === "chef"
                        ? null
                        : agentAvatarFor(message.author, bots)
                    }
                    bots={bots}
                    live={live}
                    streaming={live && !message.responseError && !thread.loading && !thread.error}
                    repositories={repositories}
                    rewindBlocked={rewindBlocker(
                      account,
                      {
                        entries: thread.entries,
                        active,
                        connected: !connectionLost,
                      },
                      message,
                    )}
                    forkBlocked={forkBlocker(account, { active, connected: !connectionLost })}
                    onReply={onReply}
                    onRewind={onRewind}
                    onFork={onFork}
                  />
                );
              },
            }),
          );

          return switched && rendered ? (
            <Fragment key={entry.id}>
              <InterlocutorDivider agent={switched} />
              {rendered}
            </Fragment>
          ) : (
            rendered
          );
        })}
        {thread.loading && (
          <div className="flex items-center justify-center">
            <ThinkingShimmer>Restoring conversation…</ThinkingShimmer>
          </div>
        )}
        {!thread.loading &&
          !thread.error &&
          !active &&
          thread.entries.length === 0 &&
          (empty ?? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>
                  <h2>No messages yet</h2>
                </EmptyTitle>
                <EmptyDescription>Send a message to continue this conversation.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ))}
        {thread.statusMessage &&
          thread.status !== "awaiting-approval" &&
          !responseIssue &&
          !thread.error && (
            <TranscriptRow indent={latestIndent}>
              {thread.status === "preparing" ? (
                <p className="flex min-h-7 items-center gap-1.5 text-sm break-words text-muted-foreground transition duration-200 ease-out starting:opacity-0 motion-safe:starting:translate-y-0.5 motion-safe:starting:blur-xs motion-reduce:transition-opacity">
                  <Spinner aria-hidden="true" role={undefined} className="size-3.5" />
                  <ThinkingShimmer>{thread.statusMessage}</ThinkingShimmer>
                </p>
              ) : (
                <p className="text-sm break-words">{thread.statusMessage}</p>
              )}
            </TranscriptRow>
          )}
        {!connectionLost && !thread.loading && (responseIssue || thread.error) && (
          <TranscriptRow indent={latestIndent} align="edge">
            <Alert variant="destructive">
              <IconExclamationTriangle aria-hidden="true" />
              <AlertTitle>
                <h2>{thread.error ? "Conversation history unavailable" : responseIssue}</h2>
              </AlertTitle>
              <AlertDescription>
                <p>
                  {thread.error
                    ? "Retry loading the transcript before sending another message."
                    : thread.status === "interrupted"
                      ? "The response was interrupted. Send a message to continue."
                      : "Review the error details, then send a message when ready."}
                </p>
                {(thread.statusMessage || thread.error) && (
                  <details>
                    <summary className="cursor-pointer focus-visible:outline-2 focus-visible:outline-ring">
                      Error details
                    </summary>
                    <ScrollArea
                      className="mt-2 flex max-h-40 flex-col break-words"
                      viewportProps={{
                        role: "region",
                        "aria-label": "Technical error details",
                      }}
                    >
                      {thread.statusMessage && (
                        <pre className="font-mono whitespace-pre-wrap break-words">
                          {thread.statusMessage}
                        </pre>
                      )}
                      {thread.error && thread.error !== thread.statusMessage && (
                        <pre className="font-mono whitespace-pre-wrap break-words">
                          {thread.error}
                        </pre>
                      )}
                    </ScrollArea>
                  </details>
                )}
                {thread.error && (
                  <Button type="button" variant="outline" size="sm" onClick={thread.retry}>
                    Retry thread
                  </Button>
                )}
              </AlertDescription>
            </Alert>
          </TranscriptRow>
        )}
        {thread.approvals.map((approval) => (
          <TranscriptRow key={approval.approvalId} indent={latestIndent} align="edge">
            <ApprovalRequest missionId={missionId} threadId={threadId} approval={approval} />
          </TranscriptRow>
        ))}
      </MessageScroller>
    </div>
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

function continuesBurst(
  previous: ThreadProjection["entries"][number] | undefined,
  message: ThreadMessage,
): boolean {
  if (message.role !== "assistant" || previous?.kind !== "message") return false;
  if (previous.role !== "assistant" || !previous.text || previous.turn !== message.turn)
    return false;

  return sameAuthor(previous.author, message.author);
}

function activityAnsweredBy<A extends { agent: AgentReference | null }>(
  activity: A,
  rootAgent: AgentReference | null,
): A {
  return activity.agent || !rootAgent ? activity : { ...activity, agent: rootAgent };
}

function interlocutorOf(
  entry: ThreadProjection["entries"][number],
  piLabel: string,
  bots: ReadonlyArray<Pick<Bot, "id" | "avatar">>,
  rootAgent: AgentReference | null,
): AgentIdentity | null {
  if (entry.kind === "activity")
    return entry.steps.length === 0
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
  const { name } = agent;

  return (
    <div
      role="separator"
      aria-label={`Now talking with ${name}`}
      className="flex items-center gap-3"
    >
      <Separator className="flex-1" aria-hidden="true" />
      <span className="shrink-0 text-xs text-muted-foreground">
        Now talking with{" "}
        <span className="font-medium text-foreground">
          <AgentName agent={agent} />
        </span>
      </span>
      <Separator className="flex-1" aria-hidden="true" />
    </div>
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
