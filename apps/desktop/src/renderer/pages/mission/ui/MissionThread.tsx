import { IconArrowCornerDownRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowCornerDownRight";
import { IconChevronDownSmall } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronDownSmall";
import { IconChevronRightSmall } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronRightSmall";
import { IconCircleInfo } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleInfo";
import { IconExclamationTriangle } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconExclamationTriangle";
import {
  type AgentAvatarId,
  botAvailableIn,
  type Bot,
  chefAgentLabel,
  piAvatar,
  type Recipient,
  replyExcerptLimit,
  sameAuthor,
  threadApprovalMode,
  type MessageImage,
  type Project,
  type Mission,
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
import type { ComposerEditorValue } from "@chef/ui/components/composer-editor";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@chef/ui/components/empty";
import { Marker, MarkerContent, MarkerIcon } from "@chef/ui/components/marker";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Separator } from "@chef/ui/components/separator";
import { Spinner } from "@chef/ui/components/spinner";
import { Effect, Match } from "effect";
import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { toast } from "sonner";

import { TeaserFruit } from "../../../features/fruit-easter-egg";
import { ModelSelector, useAccountModels, type ModelTraits } from "../../../features/select-model";
import {
  availableRecipient,
  RecipientPicker,
  recipientNames,
  useMentionedRecipient,
} from "../../../features/select-recipient";
import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { ellipsize } from "../../../shared/lib/ellipsize";
import { engineSupports, type EngineAccount } from "../../../shared/lib/engine-capabilities";
import { AgentAvatarBadge, agentAvatarFor } from "../../../shared/ui/agent-avatar";
import { ResponseMarkdown } from "../../../shared/ui/markdown";
import {
  emptyComposerValue,
  projectIndependentValue,
  PromptComposer,
  promptContext,
  PromptSubmit,
  messageMention,
  sentMention,
  withoutMention,
  type ComposerAttachment,
  type PromptComposerHandle,
} from "../../../shared/ui/prompt-composer";
import { promptDelivery } from "../model/prompt-delivery";
import { pickedRecipient, replyRecipient } from "../model/recipients";
import { rewindBlocker } from "../model/rewind";
import type {
  ThreadMessage,
  ThreadNotice,
  Delegation,
  ThreadProjection,
  ThreadInterface,
} from "../model/thread-projection";
import type { ThreadState } from "../model/use-thread";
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
import { QueuedPrompts, steerUnsupported } from "./QueuedPrompts";
import { TaskList } from "./TaskList";
import { Message } from "./thread-transcript";
import { UserMessageText } from "./UserMessageText";

const isActive = (status: Delegation["status"] | "idle") =>
  ["preparing", "running", "awaiting-approval"].includes(status);

function restoredPrompt(
  message: ThreadMessage,
  repositories: Project["repositories"],
): ComposerEditorValue {
  const restored = (message.context?.mentions ?? []).flatMap(({ start, end, target }) =>
    start < end && end <= message.text.length
      ? [
          {
            target,
            item: {
              start,
              end,
              mention: sentMention(target, message.text.slice(start, end), repositories),
            },
          },
        ]
      : [],
  );

  return restored.reduce<ComposerEditorValue>(
    (value, { target, item }) =>
      target.type === "attachment" ? withoutMention(value, item.mention.key) : value,
    { text: message.text, mentions: restored.map(({ item }) => item) },
  );
}

const noRepositories: Project["repositories"] = [];

function AssistantMarkdown({
  missionId,
  images,
  text,
  streaming,
}: {
  missionId: string;
  images: ReadonlyArray<MessageImage>;
  text: string;
  streaming: boolean;
}) {
  const renderImage = useResponseImages(missionId, images);

  return <ResponseMarkdown text={text} streaming={streaming} renderImage={renderImage} />;
}

// SAFETY: an interface is Pi's, not a message: it sits in Pi's column with its avatar and name like a message, but in its own frame at the column's full width, since a chart or form needs the room a bubble lacks.
const TranscriptInterface = memo(function TranscriptInterface({
  entry,
  continued,
  onPrompt,
}: {
  entry: ThreadInterface;
  continued: boolean;
  onPrompt(prompt: string): void;
}) {
  const [expanded, setExpanded] = useState(false);

  if (entry.status === "withdrawn")
    return (
      <p className="offscreen-entry text-sm text-muted-foreground">
        {entry.title ? `“${entry.title}” couldn't be shown.` : "This interface couldn't be shown."}
      </p>
    );

  return (
    <div
      className={`offscreen-entry flex w-full min-w-0 items-start gap-2.5 ${continued ? "-mt-3" : ""}`}
    >
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
        {continued ? null : (
          <p className="text-xs font-normal text-muted-foreground">{entry.title || "Interface"}</p>
        )}
        <div className="relative w-full min-w-0 rounded-2xl border border-border bg-card p-3 shadow-xs">
          <div className={expanded ? "" : "max-h-112 overflow-y-auto"}>
            <GenerativeUiBlock
              title={entry.title}
              program={entry.program}
              streaming={entry.status === "streaming"}
              onPrompt={onPrompt}
            />
          </div>
        </div>
        {entry.status === "shown" && (
          <Button variant="ghost" size="sm" onClick={() => setExpanded((open) => !open)}>
            {expanded ? "Collapse" : "Expand"}
          </Button>
        )}
      </div>
    </div>
  );
});

function noticeParts(text: string): { source: string | null; body: string } {
  const match = /^([\w.@/-]+(?: [\w.@/-]+){0,2}): (.+)$/s.exec(text);

  const [, source, body] = match ?? [];

  return source && body ? { source, body } : { source: null, body: text };
}

const TranscriptNotice = memo(function TranscriptNotice({ notice }: { notice: ThreadNotice }) {
  const [open, setOpen] = useState(false);

  if (notice.level === "error")
    return (
      <Alert variant="destructive">
        <IconExclamationTriangle aria-hidden="true" />
        <AlertDescription>
          <p className="whitespace-pre-wrap break-words">{notice.text}</p>
        </AlertDescription>
      </Alert>
    );

  const { source, body } = noticeParts(notice.text);
  const kind = notice.level === "warning" ? "a warning" : "a note";

  return (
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
  );
});

// SAFETY: a prompt an agent wrote (a conversation's brief, a conversation's result) is styled as its author's, never as the user's own message.
const sender = (message: ThreadMessage) =>
  message.role === "user" && message.author.type !== "person" ? "assistant" : message.role;

// SAFETY: props stay identical for a settled message, so a streaming thread re-renders only the message that is still growing.
const TranscriptMessage = memo(function TranscriptMessage({
  message,
  missionId,
  label,
  showAuthor,
  continued,
  avatar,
  live,
  streaming,
  repositories,
  rewindBlocked,
  steeredInto,
  onReply,
  onRewind,
}: {
  message: ThreadMessage;
  missionId: string;
  label: string;
  showAuthor: boolean;
  continued: boolean;
  avatar: AgentAvatarId | null;
  live: boolean;
  streaming: boolean;
  repositories: Project["repositories"];
  rewindBlocked: string | null;
  steeredInto: string;
  onReply(message: ThreadMessage): void;
  onRewind(message: ThreadMessage): Promise<boolean>;
}) {
  return (
    <Message
      from={sender(message)}
      label={label}
      author={
        showAuthor
          ? {
              name: label,
              continued,
              avatar: avatar ? (
                <AgentAvatarBadge avatar={avatar} className="size-5.5" />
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
            <MessageAttachments missionId={missionId} attachments={message.context.attachments} />
          )}
        </>
      }
      actions={
        message.role === "assistant" && live ? null : (
          <>
            {message.steered && (
              <p className="flex items-center gap-1 text-xs text-muted-foreground">
                <IconArrowCornerDownRight aria-hidden="true" className="size-3.5" />
                {`Steered into ${steeredInto}'s reply`}
              </p>
            )}
            <MessageActions
              text={message.text}
              createdAt={message.createdAt}
              align={sender(message) === "user" ? "end" : "start"}
              onReply={message.text.trim() ? () => onReply(message) : undefined}
              rewind={{
                role: message.role,
                disabledReason: rewindBlocked,
                onRewind: () => onRewind(message),
              }}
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
          attachments={message.context?.attachments ?? []}
          text={message.text}
          mentions={message.context?.mentions ?? []}
          repositories={repositories}
        />
      )}
    </Message>
  );
});

const ThreadTranscript = memo(function ThreadTranscript({
  mission,
  threadId,
  project,
  thread,
  active,
  connectionLost,
  account,
  bots,
  onReply,
  onRewind,
  onPrompt,
  onFollowChange,
  viewportRef,
}: {
  bots: ReadonlyArray<Pick<Bot, "id" | "name" | "avatar">>;
  mission: Mission;
  threadId: string;
  project: Project | null;
  thread: ThreadState;
  active: boolean;
  connectionLost: boolean;
  account: EngineAccount | undefined;
  onReply(message: ThreadMessage): void;
  onRewind(message: ThreadMessage): Promise<boolean>;
  onPrompt(prompt: string): void;
  onFollowChange(following: boolean): void;
  viewportRef: RefObject<HTMLElement | null>;
}) {
  const agentLabel = chefAgentLabel;
  const authorLabel = (message: ThreadMessage) =>
    Match.value(message.author).pipe(
      Match.discriminatorsExhaustive("type")({
        person: (person) => person.name ?? "You",
        pi: () => agentLabel,
        bot: (bot) => bot.name,
      }),
    );

  const switches = interlocutorSwitches(thread.entries, agentLabel, bots);

  const responseIssue = Match.value(thread.status).pipe(
    Match.when("failed", () => "Response failed"),
    Match.when("interrupted", () => "Response interrupted"),
    Match.orElse(() => undefined),
  );

  // SAFETY: the transcript owns one 28px gap between entries. A message with actions already ends in its 28px hover-actions zone, so a trace right after it takes that zone as its gap; the chain of thought then sits 28px from the message above and the entry below.
  return (
    <MessageScroller
      className="h-full"
      navigation="rail"
      contentClassName="mx-auto flex w-full max-w-3xl flex-col gap-7 pt-1 pb-10 [&>[data-slot=message]:has([data-slot=message-actions])+[data-slot=run-trace]]:-mt-7"
      smooth={false}
      onFollowChange={onFollowChange}
      viewportRef={viewportRef}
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
        "aria-busy": thread.loading || thread.status === "preparing" || thread.status === "running",
      }}
    >
      {handOffBlocks(thread.entries).map((block) => {
        if (block.handOffs)
          return (
            <div key={block.handOffs.id} className="ps-8">
              <HandOffs items={block.handOffs.items} agentLabel={agentLabel} bots={bots} />
            </div>
          );

        const { entry, index } = block;

        const switched = switches.get(entry.id);
        const rendered = Match.value(entry).pipe(
          Match.discriminatorsExhaustive("kind")({
            activity: (activity) =>
              activity.steps.length > 0 ? (
                <PrimaryRunTrace
                  key={activity.id}
                  activity={activity}
                  agentLabel={agentLabel}
                  bots={bots}
                  previous={thread.entries[index - 1]?.id ?? null}
                />
              ) : null,
            delegation: () => null,
            interface: (entry) => (
              <TranscriptInterface
                key={entry.id}
                entry={entry}
                continued={followsPi(thread.entries[index - 1], entry)}
                onPrompt={onPrompt}
              />
            ),
            notice: (notice) => <TranscriptNotice key={notice.id} notice={notice} />,
            "started-mission": () => null,
            "started-conversation": () => null,
            tasks: (tasks) => <TaskList key={tasks.id} entry={tasks} />,
            message: (message) => {
              const live = active && !message.complete;

              return message.role === "assistant" && !message.text && live ? null : (
                <TranscriptMessage
                  key={message.id}
                  message={message}
                  missionId={mission.id}
                  label={authorLabel(message)}
                  showAuthor={
                    sender(message) === "assistant" ||
                    (message.author.type === "person" && message.author.name !== null)
                  }
                  continued={continuesBurst(thread.entries[index - 1], message)}
                  avatar={
                    message.author.type === "person" ? null : agentAvatarFor(message.author, bots)
                  }
                  live={live}
                  streaming={live && !message.responseError && !thread.loading && !thread.error}
                  repositories={project?.repositories ?? noRepositories}
                  steeredInto={steeredInto(thread.entries, index, agentLabel)}
                  rewindBlocked={rewindBlocker(
                    account,
                    {
                      entries: thread.entries,
                      active,
                      connected: !connectionLost,
                    },
                    message,
                  )}
                  onReply={onReply}
                  onRewind={onRewind}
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
      {!thread.loading && !thread.error && !active && thread.entries.length === 0 && (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>
              <h2>No messages yet</h2>
            </EmptyTitle>
            <EmptyDescription>Send a message to continue this conversation.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {thread.statusMessage &&
        thread.status !== "awaiting-approval" &&
        !responseIssue &&
        !thread.error &&
        (thread.status === "preparing" ? (
          <p className="flex min-h-7 items-center gap-1.5 ps-8 text-sm break-words text-muted-foreground transition duration-200 ease-out starting:opacity-0 motion-safe:starting:translate-y-0.5 motion-safe:starting:blur-xs motion-reduce:transition-opacity">
            <Spinner aria-hidden="true" role={undefined} className="size-3.5" />
            <ThinkingShimmer>{thread.statusMessage}</ThinkingShimmer>
          </p>
        ) : (
          <p className="text-sm break-words">{thread.statusMessage}</p>
        ))}
      {!connectionLost && !thread.loading && (responseIssue || thread.error) && (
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
                    <pre className="font-mono whitespace-pre-wrap break-words">{thread.error}</pre>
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
      )}
      {thread.approvals.map((approval) => (
        <ApprovalRequest
          key={approval.approvalId}
          missionId={mission.id}
          threadId={threadId}
          approval={approval}
        />
      ))}
    </MessageScroller>
  );
});

export function MissionThread({
  mission,
  threadId,
  project,
  thread,
  stop,
  stopping,
  stopReason,
  stopError,
}: {
  mission: Mission;
  threadId: string;
  project: Project | null;
  thread: ThreadState;
  stop: () => void;
  stopping: boolean;
  stopReason?: string;
  stopError?: string;
}) {
  const { view, connectionLost } = useDesktopState();
  const account =
    view.status === "ready"
      ? view.snapshot.agentAccounts.find((item) => item.id === mission.agentAccountId)
      : undefined;

  const [prompt, setPrompt] = useState(emptyComposerValue);
  const agents = useMemo(
    () =>
      view.status === "ready"
        ? view.snapshot.bots.filter((bot) => botAvailableIn(bot, project?.id ?? null))
        : [],
    [view, project?.id],
  );

  const lastPrompt = thread.entries.findLast(
    (entry): entry is ThreadMessage => entry.kind === "message" && entry.role === "user",
  );

  const lastPromptContext = lastPrompt?.context ?? null;
  const lastPromptKey = `${threadId}:${lastPrompt?.messageId ?? ""}`;
  const [recipient, setRecipient] = useState<Recipient>(() => pickedRecipient(lastPromptContext));

  const [recipientFollow, setRecipientFollow] = useState(lastPromptKey);

  if (recipientFollow !== lastPromptKey) {
    setRecipientFollow(lastPromptKey);
    setRecipient(pickedRecipient(lastPromptContext));
  }

  useMentionedRecipient(promptContext(prompt, []).mentions, setRecipient);

  const shownRecipient = availableRecipient(recipient, agents);
  const [recipientName] = recipientNames([shownRecipient], agents);
  const forBots = shownRecipient.type === "bot";
  const [attachments, setAttachments] = useState<ReadonlyArray<ComposerAttachment>>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const mounted = useRef(true);
  const submitting = useRef(false);
  const input = useRef<PromptComposerHandle>(null);
  const restoreFocus = useRef(false);
  const focusComposer = useRef(false);
  const shownMissionId = useRef(mission.id);
  const viewport = useRef<HTMLElement>(null);
  const [following, setFollowing] = useState(true);
  const [selection, setSelection] = useState<{
    model: string | null;
    traits: ModelTraits;
  }>({
    model: mission.model,
    traits: { effort: mission.effort, auto: mission.effortAuto ?? false },
  });

  const approvalMode =
    view.status === "ready"
      ? threadApprovalMode(view.snapshot.threadSettings)
      : mission.approvalMode;

  const catalog = useAccountModels(mission.agentAccountId);

  const active = isActive(thread.status);
  const canSteer = engineSupports(account, "turns.steer");
  const busyDelivery =
    view.status === "ready" ? view.snapshot.threadSettings.busyDelivery : "queue";

  const queue =
    view.status === "ready"
      ? view.snapshot.promptQueues.find((item) => item.threadId === threadId)
      : undefined;

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!sending && restoreFocus.current) {
      restoreFocus.current = false;
      input.current?.focus();
    }
  }, [sending]);

  useEffect(() => {
    if (!focusComposer.current) return;
    focusComposer.current = false;
    // SAFETY: the editor commits the new value in a batched update that skips DOM selection, so focusing in the same tick is dropped.
    const frame = requestAnimationFrame(() => input.current?.focusEnd());

    return () => cancelAnimationFrame(frame);
  }, [prompt]);

  const harness = chefAgentLabel;
  const reply = useCallback(
    (message: ThreadMessage) => {
      const mention = messageMention(
        {
          type: "message",
          messageId: message.messageId,
          role: message.role,
          excerpt: ellipsize(message.text.trim(), replyExcerptLimit),
        },
        message.role === "user" ? "you" : harness,
      );

      const continued = replyRecipient(message.author);

      if (continued) setRecipient(continued);
      focusComposer.current = true;
      setPrompt((current) => {
        if (current.mentions.some((item) => item.mention.key === mention.key)) return current;

        const lead = current.text && !/\s$/.test(current.text) ? `${current.text} ` : current.text;

        return {
          text: `${lead}${mention.text} `,
          mentions: [
            ...current.mentions,
            {
              start: lead.length,
              end: lead.length + mention.text.length,
              mention,
            },
          ],
        };
      });
    },
    [harness],
  );

  const missionId = mission.id;
  const repositories = project?.repositories ?? noRepositories;

  useEffect(() => {
    shownMissionId.current = missionId;
  }, [missionId]);

  const rewind = useCallback(
    async (message: ThreadMessage) => {
      const rewound = await Effect.runPromise(
        Effect.tryPromise({
          try: () => desktop.rewindThread(missionId, threadId, message.messageId),
          catch: (failure) => failure,
        }).pipe(
          Effect.as(true),
          Effect.catch((failure) =>
            Effect.sync(() => {
              toast.error(userMessage(failure));

              return false;
            }),
          ),
        ),
      );

      if (!rewound) return false;

      if (mounted.current && shownMissionId.current === missionId && message.role === "user") {
        focusComposer.current = true;
        setError(undefined);
        setPrompt(restoredPrompt(message, repositories));
      }

      return true;
    },
    [missionId, threadId, repositories],
  );

  useEffect(() => {
    setSelection({
      model: mission.model,
      traits: { effort: mission.effort, auto: mission.effortAuto ?? false },
    });
  }, [mission.model, mission.effort, mission.effortAuto]);

  useEffect(() => {
    setPrompt(projectIndependentValue);
    setAttachments([]);
    setNotice(undefined);
  }, [mission.id]);

  // SAFETY: a button or form in a generated interface sends its message with the composer's current model and delivery choices, leaving the composer's draft untouched.
  const sendInterfacePrompt = useRef<(text: string) => void>(() => {});

  useLayoutEffect(() => {
    sendInterfacePrompt.current = (text) => {
      if (thread.loading || thread.error) return;

      if (text.length > 16384) {
        toast.error("This action's message is longer than 16,384 characters, so it wasn't sent.");

        return;
      }

      void Effect.runPromise(
        Effect.tryPromise({
          try: () =>
            desktop.sendMessage({
              type: "send-message",
              missionId: mission.id,
              threadId,
              prompt: text,
              // SAFETY: only Pi's replies carry generated interfaces, so an interface's action answers Pi.
              context: { ...promptContext(emptyComposerValue, []), recipients: [{ type: "pi" }] },
              model: selection.model,
              effort: selection.traits.effort,
              effortAuto: selection.traits.auto && catalog.hasClassifier,
              approvalMode,
              delivery: promptDelivery(active, busyDelivery, canSteer),
            }),
          catch: (failure) => failure,
        }).pipe(
          Effect.asVoid,
          Effect.catch((failure) => Effect.sync(() => toast.error(userMessage(failure)))),
        ),
      );
    };
  });

  const sendFromInterface = useCallback((text: string) => sendInterfacePrompt.current(text), []);

  async function send() {
    if (submitting.current || thread.loading || thread.error) return;

    if (!prompt.text.trim()) {
      setError("Write a message before sending.");
      input.current?.focus();

      return;
    }

    if (prompt.text.length > 16384) {
      setError("Shorten your message to 16,384 characters or fewer.");
      input.current?.focus();

      return;
    }

    submitting.current = true;
    setSending(true);
    setError(undefined);
    setNotice(undefined);
    const steering = active && busyDelivery === "steer";

    await Effect.runPromise(
      Effect.tryPromise({
        try: () =>
          desktop.sendMessage({
            type: "send-message",
            missionId: mission.id,
            threadId,
            prompt: prompt.text,
            context: {
              ...promptContext(prompt, attachments),
              recipients: [shownRecipient],
            },
            model: selection.model,
            effort: selection.traits.effort,
            effortAuto: selection.traits.auto && catalog.hasClassifier,
            approvalMode,
            delivery: promptDelivery(active, busyDelivery, canSteer && !forBots),
          }),
        catch: (failure) => failure,
      }).pipe(
        Effect.map((delivery) => {
          if (mounted.current) {
            setPrompt(emptyComposerValue);
            setAttachments([]);

            if (steering && delivery === "queued")
              setNotice(
                canSteer
                  ? "The agent couldn't take your message yet, so it's queued."
                  : `${steerUnsupported} Your message is queued instead.`,
              );
          }
        }),
        Effect.catch((failure) =>
          Effect.sync(() => {
            if (mounted.current) setError(userMessage(failure));
          }),
        ),
        Effect.ensuring(
          Effect.sync(() => {
            submitting.current = false;

            if (mounted.current) {
              restoreFocus.current = true;
              setSending(false);
            }
          }),
        ),
      ),
    );
  }

  return (
    <section
      className="flex min-h-0 min-w-0 w-full flex-1 flex-col px-4"
      aria-label="Mission conversation"
    >
      <div className="relative min-h-0 flex-1">
        <ThreadTranscript
          mission={mission}
          threadId={threadId}
          project={project}
          thread={thread}
          active={active}
          connectionLost={connectionLost}
          account={account}
          bots={view.status === "ready" ? view.snapshot.bots : agents}
          onReply={reply}
          onRewind={rewind}
          onPrompt={sendFromInterface}
          onFollowChange={setFollowing}
          viewportRef={viewport}
        />
        {!following && (
          <div className="absolute bottom-2 left-1/2 -translate-x-1/2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                const node = viewport.current;
                node?.scrollTo({ top: node.scrollHeight, behavior: "instant" });
              }}
            >
              Jump to latest
            </Button>
          </div>
        )}
      </div>
      <div className="w-full shrink-0 px-10 pt-0.5 pb-3">
        <div className="mx-auto w-full max-w-3xl">
          {stopError && !connectionLost && (
            <Alert variant="destructive" className="mb-2">
              <AlertTitle>Unable to stop the agent</AlertTitle>
              <AlertDescription>
                {stopError} Reconnect if needed, then try Stop agent again.
              </AlertDescription>
            </Alert>
          )}
          {notice && (
            <p role="status" className="mb-2 px-1 text-xs text-muted-foreground">
              {notice}
            </p>
          )}
          <div className="relative">
            <QueuedPrompts
              missionId={mission.id}
              threadId={threadId}
              queue={queue}
              repositories={project?.repositories ?? noRepositories}
              active={active}
              canSteer={canSteer}
              disabled={connectionLost}
            />
            <TeaserFruit active={active} threadId={threadId} />
          </div>
          <div className="relative">
            <PromptComposer
              ref={input}
              value={prompt}
              onValueChange={setPrompt}
              attachments={attachments}
              onAttachmentsChange={setAttachments}
              projectId={project?.id ?? null}
              missionId={mission.id}
              agentAccountId={mission.agentAccountId}
              repositories={project?.repositories ?? noRepositories}
              onSubmit={() => void send()}
              formLabel="Send message"
              label="Message"
              placeholder={
                active
                  ? `${recipientName} is working. Messages queue; steer one in to change course.`
                  : `Message ${recipientName}… @ to address another agent`
              }
              disabled={sending || !!thread.error}
              blocked={thread.loading}
              error={error}
              controls={
                <>
                  <RecipientPicker
                    recipient={shownRecipient}
                    bots={agents}
                    disabled={sending}
                    onRecipientChange={setRecipient}
                  />
                  <ModelSelector
                    value={
                      mission.agentAccountId
                        ? {
                            agentAccountId: mission.agentAccountId,
                            model: selection.model,
                          }
                        : null
                    }
                    traits={selection.traits}
                    onValueChange={(choice, _entry, traits) =>
                      setSelection({ model: choice.model, traits })
                    }
                    lockedAccountId={mission.agentAccountId}
                    placeholder="Account unavailable"
                    disabled={sending || !mission.agentAccountId}
                  />
                </>
              }
              submit={
                active || stopping ? (
                  <>
                    {prompt.text.trim() && (
                      <PromptSubmit
                        label={
                          busyDelivery === "steer" && canSteer ? "Steer message" : "Queue message"
                        }
                        busy={sending}
                        disabled={sending || !!thread.error}
                      />
                    )}
                    <PromptSubmit
                      mode="stop"
                      label="Stop agent"
                      busy={stopping}
                      disabled={Boolean(stopReason)}
                      aria-describedby={stopReason ? `stop-reason-${threadId}` : undefined}
                      onStop={() => void stop()}
                    />
                    {stopReason && (
                      <span id={`stop-reason-${threadId}`} className="sr-only">
                        {stopReason}
                      </span>
                    )}
                  </>
                ) : (
                  <PromptSubmit
                    label="Send message"
                    busy={sending || thread.loading}
                    disabled={sending || thread.loading || !!thread.error}
                  />
                )
              }
            />
          </div>
        </div>
      </div>
    </section>
  );
}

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

function interlocutorOf(
  entry: ThreadProjection["entries"][number],
  piLabel: string,
  bots: ReadonlyArray<Pick<Bot, "id" | "avatar">>,
): AgentIdentity | null {
  if (entry.kind === "activity")
    return entry.steps.length === 0
      ? null
      : agentIdentity(entry.agent ?? { botId: null, name: piLabel }, piLabel, bots);

  if (entry.kind !== "message" || entry.role !== "assistant" || !entry.text) return null;

  return entry.author.type === "bot"
    ? agentIdentity({ botId: entry.author.botId, name: entry.author.name }, piLabel, bots)
    : { name: piLabel, avatar: piAvatar };
}

function interlocutorSwitches(
  entries: ThreadProjection["entries"],
  piLabel: string,
  bots: ReadonlyArray<Pick<Bot, "id" | "avatar">>,
): Map<string, AgentIdentity> {
  const switches = new Map<string, AgentIdentity>();
  let current: string | null = null;

  for (const entry of entries) {
    const interlocutor = interlocutorOf(entry, piLabel, bots);

    if (interlocutor === null) continue;
    // SAFETY: "No agent" is not announced; returning to it shows in the bubbles losing their author.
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

type TranscriptBlock =
  | { entry: ThreadProjection["entries"][number]; index: number; handOffs?: undefined }
  | { entry?: undefined; index: number; handOffs: { id: string; items: HandOffItem[] } };

// SAFETY: hand-offs that follow each other in the transcript read as one block of rows, one per conversation, delegated mission or started mission.
function handOffBlocks(entries: ThreadProjection["entries"]): TranscriptBlock[] {
  const blocks: TranscriptBlock[] = [];

  entries.forEach((entry, index) => {
    const item: HandOffItem | null = Match.value(entry).pipe(
      Match.when({ kind: "delegation" }, (delegation): HandOffItem => ({
        kind: "delegation",
        delegation,
      })),
      Match.when({ kind: "started-mission" }, (started): HandOffItem => ({
        kind: "mission",
        entry: started,
      })),
      Match.when({ kind: "started-conversation" }, (started): HandOffItem => ({
        kind: "conversation",
        entry: started,
      })),
      Match.orElse(() => null),
    );

    if (!item) return void blocks.push({ entry, index });
    const last = blocks.at(-1);

    if (last?.handOffs) last.handOffs.items.push(item);
    else blocks.push({ index, handOffs: { id: `hand-offs-${entry.id}`, items: [item] } });
  });

  return blocks;
}

// SAFETY: a steered message goes to the agent already answering, the author of the turn's latest reply, or Chef before it has written anything.
function steeredInto(
  entries: ThreadProjection["entries"],
  index: number,
  chefLabel: string,
): string {
  const message = entries[index];

  if (message?.kind !== "message" || !message.steered) return chefLabel;
  const reply = entries
    .slice(0, index)
    .findLast(
      (entry): entry is ThreadMessage =>
        entry.kind === "message" && entry.role === "assistant" && entry.turn === message.turn,
    );

  return reply?.author.type === "bot" ? reply.author.name : chefLabel;
}
