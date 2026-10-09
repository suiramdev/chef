import { IconExclamationTriangle } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconExclamationTriangle";
import type { ConversationEvent, Project, Thread } from "@chef/domain";
import { AgentActivity, type AgentActivityItem } from "@chef/ui/agentui/agent-activity";
import { MessageScroller } from "@chef/ui/agentui/message-scroller";
import { StreamingResponse } from "@chef/ui/agentui/streaming-response";
import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import { ComposerControlSeparator } from "@chef/ui/components/composer";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@chef/ui/components/empty";
import { Input } from "@chef/ui/components/input";
import { Spinner } from "@chef/ui/components/spinner";
import { Link } from "@tanstack/react-router";
import { Effect, Match, Option, Schema } from "effect";
import { useEffect, useRef, useState } from "react";

import {
  hasTraits,
  ModelSelector,
  supportedTraits,
  TraitsControl,
  useAccountModels,
  type ModelTraits,
} from "../../../features/select-model";
import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import {
  emptyComposerValue,
  projectIndependentValue,
  PromptComposer,
  promptContext,
  PromptSubmit,
  type ComposerAttachment,
  type PromptComposerHandle,
} from "../../../shared/ui/prompt-composer";
import type { Delegation, PrimaryActivity } from "../model/conversation-projection";
import type { ConversationState } from "../model/use-conversation";
import { Message, ResponseMarkdown } from "./conversation-transcript";
import { MessageAttachments } from "./MessageAttachments";
import { ThreadPullRequests } from "./ThreadPullRequests";
import { UserMessageText } from "./UserMessageText";

type Approval = Extract<ConversationEvent, { type: "approval-requested" }>;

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

const DelegationInput = Schema.parseJson(
  Schema.Struct({ task: Schema.String, tools: Schema.optional(Schema.Array(Schema.String)) }),
);

const ToolInput = Schema.parseJson(
  Schema.Struct({
    command: Schema.optional(Schema.String),
    description: Schema.optional(Schema.String),
    file_path: Schema.optional(Schema.String),
  }),
);

const delegationStatusLabels: Record<Delegation["status"], string> = {
  preparing: "Starting",
  running: "Running",
  "awaiting-approval": "Waiting for your approval",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Stopped",
  interrupted: "Interrupted",
};

function DelegatedRun({ delegation }: { delegation: Delegation }) {
  const active = ["preparing", "running", "awaiting-approval"].includes(delegation.status);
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
    <section aria-label="Delegated task" className="min-w-0">
      <AgentActivity
        items={items}
        status={active ? "working" : "complete"}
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
              <pre
                role="region"
                aria-label="Delegated task error details"
                tabIndex={0}
                className="mt-2 max-h-40 overflow-auto rounded-md border border-border bg-muted p-2 font-mono text-xs leading-5 whitespace-pre-wrap break-words focus-visible:outline-2 focus-visible:outline-ring"
              >
                {delegation.statusMessage}
              </pre>
            </details>
          </div>
        ) : (
          <p className="mt-2 text-sm break-words text-muted-foreground">
            {delegation.statusMessage}
          </p>
        ))}
    </section>
  );
}

function PrimaryRunActivity({ activity }: { activity: PrimaryActivity }) {
  const active = ["preparing", "running", "awaiting-approval"].includes(activity.status);
  const completed = activity.tools.filter((tool) => tool.status === "completed").length;
  const failed = activity.tools.filter((tool) => tool.status === "failed").length;
  const unresolved = activity.tools.length - completed - failed;
  const count = `${activity.tools.length} ${activity.tools.length === 1 ? "tool" : "tools"}`;
  const summary = [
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

  const items: AgentActivityItem[] = activity.tools.map((tool) => {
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

    return {
      id: tool.callId,
      type: "step",
      status: tool.status === "completed" ? "complete" : active && !terminal ? "active" : "pending",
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
    };
  });

  return (
    <section aria-label="Agent activity" className="min-w-0">
      <AgentActivity
        items={items}
        status={active ? "working" : "complete"}
        maxHeight={208}
        activeLabel={
          activity.status === "awaiting-approval"
            ? statusLabels["awaiting-approval"]
            : `Agent working · ${count}`
        }
        summary={summary}
      />
    </section>
  );
}

export function ThreadConversation({
  thread,
  project,
  conversation,
}: {
  thread: Thread;
  project: Project;
  conversation: ConversationState;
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
  const [enabling, setEnabling] = useState(false);
  const [enableError, setEnableError] = useState<string>();
  const mounted = useRef(true);
  const submitting = useRef(false);
  const input = useRef<PromptComposerHandle>(null);
  const restoreFocus = useRef(false);
  const viewport = useRef<HTMLElement>(null);
  const [following, setFollowing] = useState(true);
  const [selection, setSelection] = useState<{ model: string | null; traits: ModelTraits }>({
    model: thread.model,
    traits: { effort: thread.effort, fastMode: thread.fastMode },
  });

  const catalog = useAccountModels(thread.agentAccountId);
  const selectedModel =
    selection.model === null
      ? catalog.default.model
      : catalog.all.find((item) => item.id === selection.model);

  const [stopping, setStopping] = useState(false);
  const [stopError, setStopError] = useState<string>();
  const cancelling = useRef(false);
  const active = ["preparing", "running", "awaiting-approval"].includes(conversation.status);
  const stopReason = connectionLost
    ? "Reconnect before stopping the agent."
    : conversation.loading
      ? "Restore conversation history before stopping the agent."
      : conversation.error
        ? "Restore the connection and conversation history before stopping the agent."
        : stopping
          ? "Waiting for the agent to stop."
          : undefined;

  const responseIssue = Match.value(conversation.status).pipe(
    Match.when("failed", () => "Response failed"),
    Match.when("interrupted", () => "Response interrupted"),
    Match.orElse(() => undefined),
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
    setSelection({
      model: thread.model,
      traits: { effort: thread.effort, fastMode: thread.fastMode },
    });
  }, [thread.model, thread.effort, thread.fastMode]);

  useEffect(() => {
    setPrompt(projectIndependentValue);
    setAttachments([]);
  }, [thread.id]);

  async function stop() {
    if (
      !active ||
      connectionLost ||
      conversation.loading ||
      conversation.error ||
      cancelling.current
    )
      return;

    cancelling.current = true;
    setStopping(true);
    setStopError(undefined);

    await Effect.runPromise(
      Effect.tryPromise({
        try: () => desktop.cancelRun(thread.id),
        catch: (failure) => failure,
      }).pipe(
        Effect.catchAll((failure) =>
          Effect.sync(() => {
            if (mounted.current) setStopError(userMessage(failure));
          }),
        ),
        Effect.ensuring(
          Effect.sync(() => {
            cancelling.current = false;

            if (mounted.current) setStopping(false);
          }),
        ),
      ),
    );
  }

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
        Effect.catchAll((cause) =>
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
    if (
      submitting.current ||
      active ||
      conversation.loading ||
      conversation.error ||
      accountDisabled
    )
      return;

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

    await Effect.runPromise(
      Effect.tryPromise({
        try: () =>
          desktop.sendMessage({
            type: "send-message",
            threadId: thread.id,
            prompt: prompt.text,
            context: promptContext(prompt, attachments),
            model: selection.model,
            effort: selection.traits.effort,
            fastMode: selection.traits.fastMode,
          }),
        catch: (failure) => failure,
      }).pipe(
        Effect.andThen(() => {
          if (mounted.current) {
            setPrompt(emptyComposerValue);
            setAttachments([]);
          }
        }),
        Effect.catchAll((failure) =>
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
        <MessageScroller
          className="h-full"
          navigation="rail"
          contentClassName="mx-auto w-full max-w-3xl space-y-7 py-1"
          smooth={false}
          onFollowChange={setFollowing}
          viewportRef={viewport}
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
          {thread.workspaces.length > 0 && <ThreadPullRequests thread={thread} project={project} />}
          {conversation.entries.map((entry) =>
            Match.value(entry).pipe(
              Match.discriminatorsExhaustive("kind")({
                activity: (activity) =>
                  activity.tools.length > 0 ? (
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
                            attachments={message.context.attachments}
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
                          <ResponseMarkdown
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
                              {active && !message.complete
                                ? "Waiting for the agent…"
                                : "No response text was returned."}
                            </p>
                          )}
                        </StreamingResponse>
                      ) : (
                        <UserMessageText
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
            <div className="flex items-center justify-center gap-2">
              <span className="motion-reduce:hidden">
                <Spinner aria-hidden="true" />
              </span>
              Restoring conversation…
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
          {conversation.statusMessage && !responseIssue && !conversation.error && (
            <p className="text-sm break-words">{conversation.statusMessage}</p>
          )}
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
                    <div
                      role="region"
                      aria-label="Technical error details"
                      tabIndex={0}
                      className="mt-2 max-h-40 overflow-y-auto overscroll-contain break-words focus-visible:outline-2 focus-visible:outline-ring"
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
                    </div>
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
            <ApprovalRequest key={approval.approvalId} threadId={thread.id} approval={approval} />
          ))}
        </MessageScroller>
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
      <div className="mx-auto w-full max-w-3xl shrink-0 pt-0.5 pb-3">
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
          blocked={active || conversation.loading || accountDisabled}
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
                    onValueChange={(traits) => setSelection((current) => ({ ...current, traits }))}
                    disabled={sending}
                  />
                </>
              )}
            </>
          }
          submit={
            active || stopping ? (
              <>
                <PromptSubmit
                  mode="stop"
                  label="Stop agent"
                  busy={stopping}
                  disabled={Boolean(stopReason)}
                  aria-describedby={stopReason ? `stop-reason-${thread.id}` : undefined}
                  onStop={() => void stop()}
                />
                {stopReason && (
                  <span id={`stop-reason-${thread.id}`} className="sr-only">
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
    </section>
  );
}

function ApprovalRequest({ threadId, approval }: { threadId: string; approval: Approval }) {
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const fields = useRef<Array<HTMLInputElement | null>>([]);
  const errorId = `approval-${approval.approvalId}-error`;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  async function respond(decision: "allow" | "deny") {
    if (busy) return;
    const missing =
      approval.questions?.findIndex(
        (question) => !answers[question.question]?.some((answer) => answer.trim()),
      ) ?? -1;

    if (decision === "allow" && missing >= 0) {
      setError("Answer each question before continuing, or deny this request.");
      fields.current[missing]?.focus();

      return;
    }

    setBusy(true);
    setError(undefined);

    await Effect.runPromise(
      Effect.tryPromise({
        try: () =>
          desktop.respondApproval({
            type: "respond-approval",
            threadId,
            approvalId: approval.approvalId,
            decision,
            answers: approval.questions
              ? Object.fromEntries(
                  Object.entries(answers).map(([question, values]) => [
                    question,
                    values.join(", "),
                  ]),
                )
              : undefined,
          }),
        catch: (failure) => failure,
      }).pipe(
        Effect.catchAll((failure) =>
          Effect.sync(() => {
            if (mounted.current) {
              setBusy(false);
              setError(`${userMessage(failure)} Try the approval again.`);
            }
          }),
        ),
      ),
    );
  }

  const delegation =
    approval.toolName === "mcp__chef__delegate"
      ? Option.getOrUndefined(Schema.decodeUnknownOption(DelegationInput)(approval.input))
      : undefined;

  const toolInput = Option.getOrUndefined(Schema.decodeUnknownOption(ToolInput)(approval.input));

  return (
    <section
      id={`approval-${approval.approvalId}`}
      tabIndex={-1}
      aria-label="Agent approval"
      aria-busy={busy}
      className="space-y-4 rounded-2xl border border-border bg-card p-4 focus-visible:outline-2 focus-visible:outline-ring"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">
          {approval.questions?.length
            ? "The agent has a question"
            : delegation
              ? "Approve a delegated task"
              : "Allow this tool to run?"}
        </h2>
        <Badge variant="secondary">{busy ? "Sending decision…" : "Approval required"}</Badge>
      </div>
      {delegation ? (
        <div className="space-y-1">
          <p className="text-sm whitespace-pre-wrap break-words">{delegation.task}</p>
          <p className="text-xs text-muted-foreground">
            {delegation.tools
              ? `Tools: ${delegation.tools.join(", ") || "none"}`
              : "Tools: Read, Grep, Glob (read-only, the default)"}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="font-mono text-xs break-words text-muted-foreground">{approval.toolName}</p>
          {toolInput?.description && (
            <p className="text-sm leading-6 break-words">{toolInput.description}</p>
          )}
          {(toolInput?.command || toolInput?.file_path) && (
            <pre className="rounded-lg bg-muted p-3 font-mono text-xs leading-6 whitespace-pre-wrap break-words">
              {toolInput.command ?? toolInput.file_path}
            </pre>
          )}
        </div>
      )}
      <details>
        <summary className="cursor-pointer text-sm focus-visible:outline-2 focus-visible:outline-ring">
          Review request details
        </summary>
        <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-muted p-3 text-xs leading-6 whitespace-pre-wrap break-words">
          {approval.input}
        </pre>
      </details>
      {(approval.questions ?? []).map((question, index) => (
        <fieldset
          key={`${index}:${question.question}`}
          disabled={busy}
          className="space-y-2"
          aria-describedby={error ? errorId : undefined}
        >
          <legend className="text-sm font-medium">{question.question}</legend>
          {question.options.map((option) => (
            <label key={option.label} className="flex items-start gap-2 text-sm">
              <input
                type={question.multiSelect ? "checkbox" : "radio"}
                name={`question-${approval.approvalId}-${index}`}
                value={option.label}
                ref={(element) => {
                  if (option === question.options[0]) fields.current[index] = element;
                }}
                checked={answers[question.question]?.includes(option.label) ?? false}
                onChange={(event) => {
                  setAnswers((current) => ({
                    ...current,
                    [question.question]: question.multiSelect
                      ? event.target.checked
                        ? [...(current[question.question] ?? []), option.label]
                        : (current[question.question] ?? []).filter(
                            (value) => value !== option.label,
                          )
                      : [option.label],
                  }));
                }}
              />
              <span>
                {option.label}
                {option.description && (
                  <span className="block text-xs text-muted-foreground">{option.description}</span>
                )}
              </span>
            </label>
          ))}
          <label className="block text-sm">
            Other answer
            <Input
              type="text"
              value={(answers[question.question] ?? [])
                .filter((answer) => !question.options.some((option) => option.label === answer))
                .join(", ")}
              ref={(element) => {
                if (question.options.length === 0) fields.current[index] = element;
              }}
              onChange={(event) =>
                setAnswers((current) => ({
                  ...current,
                  [question.question]: event.target.value ? [event.target.value] : [],
                }))
              }
            />
          </label>
        </fieldset>
      ))}
      {error && (
        <p id={errorId} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-3">
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => void respond("deny")}
        >
          Deny request
        </Button>
        <Button type="button" disabled={busy} onClick={() => void respond("allow")}>
          {busy
            ? "Sending decision…"
            : approval.questions?.length
              ? "Send answers"
              : "Allow this request"}
        </Button>
      </div>
    </section>
  );
}
