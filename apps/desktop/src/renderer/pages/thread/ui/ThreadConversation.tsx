import { IconExclamationTriangle } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconExclamationTriangle";
import { replyExcerptLimit, type MessageImage, type Project, type Thread } from "@chef/domain";
import { AgentActivity, type AgentActivityItem } from "@chef/ui/agentui/agent-activity";
import { MessageScroller } from "@chef/ui/agentui/message-scroller";
import { StreamingResponse } from "@chef/ui/agentui/streaming-response";
import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import { ComposerControlSeparator } from "@chef/ui/components/composer";
import type { ComposerEditorValue } from "@chef/ui/components/composer-editor";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@chef/ui/components/empty";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Spinner } from "@chef/ui/components/spinner";
import { Link } from "@tanstack/react-router";
import { Effect, Match } from "effect";
import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { toast } from "sonner";

import { ApprovalModeControl } from "../../../features/select-approval-mode";
import {
  hasTraits,
  ModelSelector,
  supportedTraits,
  TraitsControl,
  useAccountModels,
  type ModelTraits,
} from "../../../features/select-model";
import { PlanModeControl } from "../../../features/toggle-plan-mode";
import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { ellipsize } from "../../../shared/lib/ellipsize";
import {
  engineEnforcesApprovals,
  engineSupports,
  type EngineAccount,
} from "../../../shared/lib/engine-capabilities";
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
import type {
  ConversationMessage,
  Delegation,
  PrimaryActivity,
} from "../model/conversation-projection";
import { useCookingPhrase } from "../model/cooking-phrases";
import { promptDelivery } from "../model/prompt-delivery";
import { rewindBlocker } from "../model/rewind";
import type { ConversationState } from "../model/use-conversation";
import { ApprovalRequest } from "./ApprovalRequest";
import { Message } from "./conversation-transcript";
import { CookingPan } from "./CookingPan";
import { MessageActions } from "./MessageActions";
import { MessageAttachments, useResponseImages } from "./MessageAttachments";
import { QueuedPrompts, steerUnsupported } from "./QueuedPrompts";
import { delegationEntryId, RunningSubagents } from "./RunningSubagents";
import { unmentionedAttachments, UserMessageText } from "./UserMessageText";

export const statusLabels = {
  idle: "No active agent Run",
  preparing: "Preparing project context…",
  running: "Agent responding…",
  "awaiting-approval": "Waiting for your approval",
  completed: "Response complete",
  failed: "Agent failed",
  cancelled: "Agent stopped",
  interrupted: "Agent interrupted",
};

const delegationStatusLabels: Record<Delegation["status"], string> = {
  preparing: "Starting",
  running: "Running",
  "awaiting-approval": "Waiting for your approval",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Stopped",
  interrupted: "Interrupted",
};

const isActive = (status: Delegation["status"] | "idle") =>
  ["preparing", "running", "awaiting-approval"].includes(status);

function restoredPrompt(
  message: ConversationMessage,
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

function DelegatedRun({ delegation }: { delegation: Delegation }) {
  const active = isActive(delegation.status);
  const label = `Delegated task · ${delegationStatusLabels[delegation.status]}`;
  const items: AgentActivityItem[] = [
    {
      id: `${delegation.id}-task`,
      type: "text",
      content: (
        <div className="space-y-2">
          <p className="whitespace-pre-wrap break-words">{delegation.task}</p>
          <p>{`Tools: ${delegation.tools.join(", ")}`}</p>
        </div>
      ),
    },
  ];

  if (delegation.text)
    items.push({
      id: `${delegation.id}-output`,
      type: "text",
      content: <ResponseMarkdown text={delegation.text} />,
    });

  return (
    <section
      id={delegationEntryId(delegation.id)}
      tabIndex={-1}
      aria-label="Delegated task"
      className="min-w-0 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <AgentActivity
        items={items}
        status={active ? "working" : "complete"}
        expandWhileWorking={false}
        activeLabel={label}
        summary={label}
      />
      {delegation.statusMessage &&
        (delegation.status === "failed" || delegation.status === "interrupted" ? (
          <div className="mt-2 space-y-2">
            <p role="alert" className="text-xs text-muted-foreground">
              {delegation.status === "failed"
                ? "The delegated task failed."
                : "The delegated task was interrupted."}
            </p>
            <details>
              <summary className="cursor-pointer text-xs text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring">
                Error details
              </summary>
              <div className="mt-2 overflow-hidden rounded-md border border-border bg-muted">
                <ScrollArea
                  className="flex max-h-40 flex-col"
                  viewportProps={{ role: "region", "aria-label": "Delegated task error details" }}
                >
                  <pre className="p-2 font-mono text-xs leading-5 whitespace-pre-wrap break-words">
                    {delegation.statusMessage}
                  </pre>
                </ScrollArea>
              </div>
            </details>
          </div>
        ) : (
          <p className="mt-2 text-sm break-words text-muted-foreground">
            {isActive(delegation.status) ? (
              <ThinkingShimmer>{delegation.statusMessage}</ThinkingShimmer>
            ) : (
              delegation.statusMessage
            )}
          </p>
        ))}
    </section>
  );
}

function PrimaryRunActivity({ activity }: { activity: PrimaryActivity }) {
  const active =
    !activity.settled && ["preparing", "running", "awaiting-approval"].includes(activity.status);

  const completed = activity.tools.filter((tool) => tool.status === "completed").length;
  const failed = activity.tools.filter((tool) => tool.status === "failed").length;
  const unresolved = activity.tools.length - completed - failed;
  const count = `${activity.tools.length} ${activity.tools.length === 1 ? "tool" : "tools"}`;
  const phrase = useCookingPhrase(activity.runId, active, activity.steps.length);
  const summary =
    activity.tools.length === 0
      ? "Thought process"
      : [
          count,
          ...(completed ? [`${completed} completed`] : []),
          ...(failed ? [`${failed} failed`] : []),
          ...(unresolved
            ? [
                Match.value(activity.status).pipe(
                  Match.when("cancelled", () => "Stopped"),
                  Match.when("interrupted", () => "Interrupted"),
                  Match.orElse(() => `${unresolved} without a result`),
                ),
              ]
            : []),
        ].join(" · ");

  const tools = new Map(activity.tools.map((tool) => [tool.callId, tool]));

  const items = activity.steps.flatMap((step): AgentActivityItem[] => {
    if (step.kind === "narration")
      return [{ id: step.id, type: "text", content: <ResponseMarkdown text={step.text} /> }];

    if (step.kind === "thinking")
      return [
        {
          id: step.id,
          type: "text",
          content: (
            <div className="space-y-0.5">
              <p className="text-xs font-medium">Thinking</p>
              <p className="whitespace-pre-wrap break-words italic">{step.text}</p>
            </div>
          ),
        },
      ];

    const tool = tools.get(step.callId);

    if (!tool) return [];

    const terminal = tool.status === "completed" || tool.status === "failed";
    const label = terminal
      ? tool.status === "failed"
        ? "Failed"
        : "Completed"
      : Match.value(activity.status).pipe(
          Match.when("cancelled", () => "Stopped"),
          Match.when("interrupted", () => "Interrupted"),
          Match.whenOr("failed", "completed", () => "Result unavailable"),
          Match.orElse(() =>
            tool.awaitingApproval
              ? "Waiting for your approval"
              : tool.status === "pending"
                ? "Receiving input"
                : "Running",
          ),
        );

    const detail = [
      tool.operation.command,
      tool.operation.path,
      tool.operation.pattern ? `Search: ${tool.operation.pattern}` : undefined,
    ]
      .filter(Boolean)
      .join("\n");

    return [
      {
        id: tool.callId,
        type: "step",
        status:
          tool.status === "completed" ? "complete" : active && !terminal ? "active" : "pending",
        label: (
          <div className="min-w-0">
            <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="break-words">{tool.toolName}</span>
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                {tool.status === "failed" && (
                  <IconExclamationTriangle aria-hidden="true" className="size-3.5" />
                )}
                {label}
              </span>
            </span>
            {detail && (
              <p className="font-mono text-xs whitespace-pre-wrap break-words text-muted-foreground">
                {detail}
              </p>
            )}
          </div>
        ),
      },
    ];
  });

  return (
    <section aria-label="Agent activity" className="min-w-0">
      <AgentActivity
        items={items}
        status={active ? "working" : "complete"}
        expandWhileWorking={false}
        maxHeight={208}
        activeLabel={statusLabels["awaiting-approval"]}
        renderWorkingStatus={
          activity.status === "awaiting-approval"
            ? undefined
            : () => (
                <span className="inline-flex items-center gap-1.5">
                  <CookingPan className="text-muted-foreground" />
                  <span
                    key={phrase}
                    aria-hidden="true"
                    className="inline-flex transition duration-200 ease-out starting:opacity-0 motion-safe:starting:translate-y-0.5 motion-safe:starting:blur-xs motion-reduce:transition-opacity"
                  >
                    <ThinkingShimmer>{phrase}</ThinkingShimmer>
                  </span>
                  <span className="sr-only">Agent working</span>
                  {activity.tools.length > 0 && (
                    <ThinkingShimmer className="tabular-nums">· {count}</ThinkingShimmer>
                  )}
                </span>
              )
        }
        summary={summary}
      />
    </section>
  );
}

function AssistantMarkdown({
  threadId,
  images,
  text,
  streaming,
}: {
  threadId: string;
  images: ReadonlyArray<MessageImage>;
  text: string;
  streaming: boolean;
}) {
  const renderImage = useResponseImages(threadId, images);

  return <ResponseMarkdown text={text} streaming={streaming} renderImage={renderImage} />;
}

const ConversationTranscript = memo(function ConversationTranscript({
  thread,
  conversationId,
  project,
  conversation,
  active,
  connectionLost,
  pullRequests,
  account,
  onReply,
  onRewind,
  onFollowChange,
  viewportRef,
}: {
  thread: Thread;
  conversationId: string;
  project: Project;
  conversation: ConversationState;
  active: boolean;
  connectionLost: boolean;
  pullRequests?: ReactNode;
  account: EngineAccount | undefined;
  onReply(message: ConversationMessage): void;
  onRewind(message: ConversationMessage): Promise<boolean>;
  onFollowChange(following: boolean): void;
  viewportRef: RefObject<HTMLElement | null>;
}) {
  const responseIssue = Match.value(conversation.status).pipe(
    Match.when("failed", () => "Response failed"),
    Match.when("interrupted", () => "Response interrupted"),
    Match.orElse(() => undefined),
  );

  return (
    <MessageScroller
      className="h-full"
      navigation="rail"
      contentClassName="mx-auto w-full max-w-3xl space-y-7 pt-1 pb-10"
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
        "aria-busy":
          conversation.loading ||
          conversation.status === "preparing" ||
          conversation.status === "running",
      }}
    >
      {pullRequests}
      {conversation.entries.map((entry) =>
        Match.value(entry).pipe(
          Match.discriminatorsExhaustive("kind")({
            activity: (activity) =>
              activity.steps.length > 0 ? (
                <PrimaryRunActivity key={activity.id} activity={activity} />
              ) : null,
            delegation: (delegation) => (
              <DelegatedRun key={delegation.id} delegation={delegation} />
            ),
            message: (message) =>
              message.role === "assistant" &&
              !message.text &&
              active &&
              !message.complete ? null : (
                <Message
                  key={message.id}
                  from={message.role}
                  label={message.role === "user" ? "You" : (thread.harnessId ?? "Agent")}
                  context={
                    message.context && (
                      <MessageAttachments
                        threadId={thread.id}
                        attachments={unmentionedAttachments(message.context)}
                      />
                    )
                  }
                  actions={
                    message.role === "assistant" && active && !message.complete ? null : (
                      <MessageActions
                        text={message.text}
                        createdAt={message.createdAt}
                        align={message.role === "user" ? "end" : "start"}
                        onReply={message.text.trim() ? () => onReply(message) : undefined}
                        rewind={{
                          role: message.role,
                          disabledReason: rewindBlocker(
                            account,
                            {
                              entries: conversation.entries,
                              active,
                              connected: !connectionLost,
                            },
                            message,
                          ),
                          onRewind: () => onRewind(message),
                        }}
                      />
                    )
                  }
                >
                  {message.role === "assistant" ? (
                    <StreamingResponse
                      status={
                        message.responseError
                          ? "error"
                          : active && !message.complete
                            ? "streaming"
                            : "complete"
                      }
                      announce={false}
                      showActions={false}
                    >
                      <AssistantMarkdown
                        threadId={thread.id}
                        images={message.images}
                        text={message.text}
                        streaming={
                          active &&
                          !message.complete &&
                          !message.responseError &&
                          !conversation.loading &&
                          !conversation.error
                        }
                      />
                      {!message.text && (
                        <p className="text-muted-foreground">
                          {active && !message.complete ? (
                            <ThinkingShimmer>Waiting for the agent…</ThinkingShimmer>
                          ) : (
                            "No response text was returned."
                          )}
                        </p>
                      )}
                    </StreamingResponse>
                  ) : (
                    <UserMessageText
                      threadId={thread.id}
                      attachments={message.context?.attachments ?? []}
                      text={message.text}
                      mentions={message.context?.mentions ?? []}
                      repositories={project.repositories}
                    />
                  )}
                </Message>
              ),
          }),
        ),
      )}
      {conversation.loading && (
        <div className="flex items-center justify-center">
          <ThinkingShimmer>Restoring conversation…</ThinkingShimmer>
        </div>
      )}
      {!conversation.loading &&
        !conversation.error &&
        !active &&
        conversation.entries.length === 0 && (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>
                <h2>No messages yet</h2>
              </EmptyTitle>
              <EmptyDescription>Send a message to continue this conversation.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      {conversation.statusMessage &&
        conversation.status !== "awaiting-approval" &&
        !responseIssue &&
        !conversation.error &&
        (conversation.status === "preparing" ? (
          <p className="flex min-h-7 items-center gap-1.5 text-sm break-words text-muted-foreground transition duration-200 ease-out starting:opacity-0 motion-safe:starting:translate-y-0.5 motion-safe:starting:blur-xs motion-reduce:transition-opacity">
            <CookingPan />
            <ThinkingShimmer>{conversation.statusMessage}</ThinkingShimmer>
          </p>
        ) : (
          <p className="text-sm break-words">{conversation.statusMessage}</p>
        ))}
      {!connectionLost && !conversation.loading && (responseIssue || conversation.error) && (
        <Alert variant="destructive">
          <IconExclamationTriangle aria-hidden="true" />
          <AlertTitle>
            <h2>{conversation.error ? "Conversation history unavailable" : responseIssue}</h2>
          </AlertTitle>
          <AlertDescription>
            <p>
              {conversation.error
                ? "Retry loading the transcript before sending another message."
                : conversation.status === "interrupted"
                  ? "The response was interrupted. Send a message to continue."
                  : "Review the error details, then send a message when ready."}
            </p>
            {(conversation.statusMessage || conversation.error) && (
              <details>
                <summary className="cursor-pointer focus-visible:outline-2 focus-visible:outline-ring">
                  Error details
                </summary>
                <ScrollArea
                  className="mt-2 flex max-h-40 flex-col break-words"
                  viewportProps={{ role: "region", "aria-label": "Technical error details" }}
                >
                  {conversation.statusMessage && (
                    <pre className="font-mono whitespace-pre-wrap break-words">
                      {conversation.statusMessage}
                    </pre>
                  )}
                  {conversation.error && conversation.error !== conversation.statusMessage && (
                    <pre className="font-mono whitespace-pre-wrap break-words">
                      {conversation.error}
                    </pre>
                  )}
                </ScrollArea>
              </details>
            )}
            {conversation.error && (
              <Button type="button" variant="outline" size="sm" onClick={conversation.retry}>
                Retry conversation
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
      {conversation.approvals.map((approval) => (
        <ApprovalRequest
          key={approval.approvalId}
          threadId={thread.id}
          conversationId={conversationId}
          approval={approval}
        />
      ))}
    </MessageScroller>
  );
});

export function ThreadConversation({
  thread,
  conversationId,
  project,
  conversation,
  pullRequests,
  stop,
  stopping,
  stopReason,
  stopError,
}: {
  thread: Thread;
  conversationId: string;
  project: Project;
  conversation: ConversationState;
  pullRequests?: ReactNode;
  stop: () => void;
  stopping: boolean;
  stopReason?: string;
  stopError?: string;
}) {
  const { view, connectionLost } = useDesktopState();
  const account =
    view.status === "ready"
      ? view.snapshot.agentAccounts.find((item) => item.id === thread.agentAccountId)
      : undefined;

  const accountDisabled = account?.enabled === false;
  const [prompt, setPrompt] = useState(emptyComposerValue);
  const [attachments, setAttachments] = useState<ReadonlyArray<ComposerAttachment>>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [enabling, setEnabling] = useState(false);
  const [enableError, setEnableError] = useState<string>();
  const mounted = useRef(true);
  const submitting = useRef(false);
  const input = useRef<PromptComposerHandle>(null);
  const restoreFocus = useRef(false);
  const focusComposer = useRef(false);
  const shownThreadId = useRef(thread.id);
  const viewport = useRef<HTMLElement>(null);
  const [following, setFollowing] = useState(true);
  const [selection, setSelection] = useState<{ model: string | null; traits: ModelTraits }>({
    model: thread.model,
    traits: { effort: thread.effort, fastMode: thread.fastMode },
  });

  const [approvalMode, setApprovalMode] = useState(thread.approvalMode);
  const [planMode, setPlanMode] = useState(thread.planMode);

  const catalog = useAccountModels(thread.agentAccountId);
  const selectedModel =
    selection.model === null
      ? catalog.default.model
      : catalog.all.find((item) => item.id === selection.model);

  const active = isActive(conversation.status);
  const canSteer = engineSupports(account, "turns.steer");
  const busyDelivery =
    view.status === "ready" ? view.snapshot.conversationSettings.busyDelivery : "queue";

  const queue =
    view.status === "ready"
      ? view.snapshot.promptQueues.find((item) => item.conversationId === conversationId)
      : undefined;

  const runningDelegations = conversation.entries.filter(
    (entry): entry is Delegation => entry.kind === "delegation" && isActive(entry.status),
  );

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

  const harness = thread.harnessId ?? "Agent";
  const reply = useCallback(
    (message: ConversationMessage) => {
      const mention = messageMention(
        {
          type: "message",
          messageId: message.messageId,
          role: message.role,
          excerpt: ellipsize(message.text.trim(), replyExcerptLimit),
        },
        message.role === "user" ? "you" : harness,
      );

      focusComposer.current = true;
      setPrompt((current) => {
        if (current.mentions.some((item) => item.mention.key === mention.key)) return current;

        const lead = current.text && !/\s$/.test(current.text) ? `${current.text} ` : current.text;

        return {
          text: `${lead}${mention.text} `,
          mentions: [
            ...current.mentions,
            { start: lead.length, end: lead.length + mention.text.length, mention },
          ],
        };
      });
    },
    [harness],
  );

  const threadId = thread.id;
  const repositories = project.repositories;

  useEffect(() => {
    shownThreadId.current = threadId;
  }, [threadId]);

  const rewind = useCallback(
    async (message: ConversationMessage) => {
      const rewound = await Effect.runPromise(
        Effect.tryPromise({
          try: () => desktop.rewindThread(threadId, conversationId, message.messageId),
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

      if (mounted.current && shownThreadId.current === threadId && message.role === "user") {
        focusComposer.current = true;
        setError(undefined);
        setPrompt(restoredPrompt(message, repositories));
      }

      return true;
    },
    [threadId, conversationId, repositories],
  );

  useEffect(() => {
    setSelection({
      model: thread.model,
      traits: { effort: thread.effort, fastMode: thread.fastMode },
    });
  }, [thread.model, thread.effort, thread.fastMode]);

  useEffect(() => {
    setApprovalMode(thread.approvalMode);
  }, [thread.approvalMode]);

  useEffect(() => {
    setPlanMode(thread.planMode);
  }, [thread.planMode]);

  useEffect(() => {
    setPrompt(projectIndependentValue);
    setAttachments([]);
    setNotice(undefined);
  }, [thread.id]);

  async function enableAccount() {
    if (enabling || !account) return;
    setEnabling(true);
    setEnableError(undefined);

    await Effect.runPromise(
      Effect.tryPromise({
        try: () =>
          desktop.request({
            type: "set-agent-account-enabled",
            agentAccountId: account.id,
            enabled: true,
          }),
        catch: (cause) => cause,
      }).pipe(
        Effect.catch((cause) =>
          Effect.sync(() => {
            if (mounted.current) setEnableError(userMessage(cause));
          }),
        ),
        Effect.ensuring(
          Effect.sync(() => {
            if (mounted.current) {
              setEnabling(false);
              input.current?.focus();
            }
          }),
        ),
      ),
    );
  }

  async function send() {
    if (submitting.current || conversation.loading || conversation.error || accountDisabled) return;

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
            threadId: thread.id,
            conversationId,
            prompt: prompt.text,
            context: promptContext(prompt, attachments),
            model: selection.model,
            effort: selection.traits.effort,
            fastMode: selection.traits.fastMode,
            approvalMode: engineEnforcesApprovals(account) ? approvalMode : "auto",
            planMode: planMode && engineSupports(account, "approvals.planMode"),
            delivery: promptDelivery(active, busyDelivery, canSteer),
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
      aria-label="Thread conversation"
    >
      <div className="relative min-h-0 flex-1">
        <ConversationTranscript
          thread={thread}
          conversationId={conversationId}
          project={project}
          conversation={conversation}
          active={active}
          connectionLost={connectionLost}
          pullRequests={pullRequests}
          account={account}
          onReply={reply}
          onRewind={rewind}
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
          {accountDisabled && (
            <div className="mb-2 space-y-2">
              <p role="status" className="text-xs text-muted-foreground">
                This account is disabled in Chef. Enable it to send another message.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={enabling || connectionLost}
                  onClick={() => void enableAccount()}
                >
                  {enabling && <Spinner />}Enable account
                </Button>
                <Link to="/settings/accounts" className="text-xs underline underline-offset-4">
                  Provider settings
                </Link>
              </div>
              {enableError && (
                <p role="alert" className="text-sm text-destructive">
                  {enableError}
                </p>
              )}
            </div>
          )}
          {stopError && !connectionLost && (
            <Alert variant="destructive" className="mb-2">
              <AlertTitle>Unable to stop the agent</AlertTitle>
              <AlertDescription>
                {stopError} Reconnect if needed, then try Stop agent again.
              </AlertDescription>
            </Alert>
          )}
          {runningDelegations.length > 0 && <RunningSubagents delegations={runningDelegations} />}
          {notice && (
            <p role="status" className="mb-2 px-1 text-xs text-muted-foreground">
              {notice}
            </p>
          )}
          <QueuedPrompts
            threadId={thread.id}
            conversationId={conversationId}
            queue={queue}
            repositories={project.repositories}
            active={active}
            canSteer={canSteer}
            disabled={connectionLost || accountDisabled}
          />
          <PromptComposer
            ref={input}
            value={prompt}
            onValueChange={setPrompt}
            attachments={attachments}
            onAttachmentsChange={setAttachments}
            projectId={project.id}
            threadId={thread.id}
            agentAccountId={thread.agentAccountId}
            repositories={project.repositories}
            onSubmit={() => void send()}
            formLabel="Send message"
            label="Message"
            placeholder="Ask a follow-up…"
            disabled={sending || !!conversation.error}
            blocked={conversation.loading || accountDisabled}
            error={error}
            controls={
              <>
                <ModelSelector
                  value={
                    thread.agentAccountId
                      ? { agentAccountId: thread.agentAccountId, model: selection.model }
                      : null
                  }
                  onValueChange={(choice, entry) =>
                    setSelection((current) => ({
                      model: choice.model,
                      traits: supportedTraits(entry, current.traits),
                    }))
                  }
                  lockedAccountId={thread.agentAccountId}
                  placeholder="Account unavailable"
                  disabled={sending || !thread.agentAccountId}
                />
                {hasTraits(selectedModel) && (
                  <>
                    <ComposerControlSeparator />
                    <TraitsControl
                      model={selectedModel}
                      value={selection.traits}
                      defaultEffort={selection.model === null ? catalog.default.effort : null}
                      onValueChange={(traits) =>
                        setSelection((current) => ({ ...current, traits }))
                      }
                      disabled={sending}
                    />
                  </>
                )}
                {engineEnforcesApprovals(account) && (
                  <ApprovalModeControl
                    value={approvalMode}
                    onValueChange={setApprovalMode}
                    disabled={sending}
                  />
                )}
                {engineSupports(account, "approvals.planMode") && (
                  <PlanModeControl
                    value={planMode}
                    onValueChange={setPlanMode}
                    disabled={sending}
                  />
                )}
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
                      disabled={sending || !!conversation.error || accountDisabled}
                    />
                  )}
                  <PromptSubmit
                    mode="stop"
                    label="Stop agent"
                    busy={stopping}
                    disabled={Boolean(stopReason)}
                    aria-describedby={stopReason ? `stop-reason-${conversationId}` : undefined}
                    onStop={() => void stop()}
                  />
                  {stopReason && (
                    <span id={`stop-reason-${conversationId}`} className="sr-only">
                      {stopReason}
                    </span>
                  )}
                </>
              ) : (
                <PromptSubmit
                  label="Send message"
                  busy={sending || conversation.loading}
                  disabled={
                    sending || conversation.loading || !!conversation.error || accountDisabled
                  }
                />
              )
            }
          />
        </div>
      </div>
    </section>
  );
}
