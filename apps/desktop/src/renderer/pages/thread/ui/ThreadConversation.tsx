import { IconExclamationTriangle } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconExclamationTriangle";
import type { ConversationEvent, Project, Thread } from "@chef/domain";
import { AgentActivity, type AgentActivityItem } from "@chef/ui/agentui/agent-activity";
import { MessageScroller } from "@chef/ui/agentui/message-scroller";
import { StreamingResponse } from "@chef/ui/agentui/streaming-response";
import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@chef/ui/components/empty";
import { Input } from "@chef/ui/components/input";
import { Spinner } from "@chef/ui/components/spinner";
import { useNavigate } from "@tanstack/react-router";
import { Option, Schema } from "effect";
import { useEffect, useMemo, useRef, useState } from "react";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { useEnvironmentStore } from "../../../shared/model";
import { ConversationPrompt, mentionedRepositoryIds } from "../../../shared/ui/conversation-prompt";
import type {
  ConversationProjection,
  Delegation,
  PrimaryActivity,
} from "../model/conversation-projection";
import type { ConversationState } from "../model/use-conversation";
import { Message, ResponseMarkdown } from "./conversation-transcript";
import { ThreadPullRequests } from "./ThreadPullRequests";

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
          activity.status === "cancelled"
            ? "Stopped"
            : activity.status === "interrupted"
              ? "Interrupted"
              : `${unresolved} without a result`,
        ]
      : []),
  ].join(" · ");

  const items: AgentActivityItem[] = activity.tools.map((tool) => {
    const terminal = tool.status === "completed" || tool.status === "failed";
    const label = terminal
      ? tool.status === "failed"
        ? "Failed"
        : "Completed"
      : activity.status === "cancelled"
        ? "Stopped"
        : activity.status === "interrupted"
          ? "Interrupted"
          : activity.status === "failed" || activity.status === "completed"
            ? "Result unavailable"
            : tool.awaitingApproval
              ? "Waiting for your approval"
              : tool.status === "pending"
                ? "Receiving input"
                : "Running";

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

const limitWindows = {
  "five-hour": "Five-hour",
  "seven-day": "Seven-day",
  "seven-day-opus": "Seven-day Opus",
  "seven-day-sonnet": "Seven-day Sonnet",
  "seven-day-included-extra-usage": "Seven-day included extra usage",
  "extra-usage": "Extra usage",
};

const limitDateTimeFormatter = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
  timeZoneName: "short",
});

function UsageLimitNotice({
  limit,
  canPrefill,
  onPrefill,
}: {
  limit: Extract<ConversationProjection["entries"][number], { kind: "limit" }>;
  canPrefill: boolean;
  onPrefill: () => void;
}) {
  const { report, phase } = limit;
  const visible =
    report.state !== "within-limit" ||
    (report.extraUsageState !== null && report.extraUsageState !== "within-limit");

  const resetLabel = useMemo(
    () =>
      visible && report.resetsAt ? limitDateTimeFormatter.format(new Date(report.resetsAt)) : null,
    [visible, report.resetsAt],
  );

  const extraResetLabel = useMemo(
    () =>
      visible && report.extraUsageResetsAt
        ? limitDateTimeFormatter.format(new Date(report.extraUsageResetsAt))
        : null,
    [visible, report.extraUsageResetsAt],
  );

  const reached = report.state === "reached" || report.extraUsageState === "reached";

  if (!visible) return null;

  const window = report.window ? limitWindows[report.window] : "Claude Code";

  return (
    <section role="status" aria-label="Usage limit" className="space-y-2 text-sm break-words">
      <h2 className="font-medium">
        {window} usage{" "}
        {report.state === "reached"
          ? "limit reached"
          : report.state === "approaching"
            ? "approaching its limit"
            : "within limit"}
      </h2>
      <p>
        {phase === "metadata"
          ? "Project preparation"
          : phase === "delegation"
            ? "Delegated task"
            : "Agent response"}
        {" · "}
        {report.resetsAt ? (
          <>
            Resets <time dateTime={report.resetsAt}>{resetLabel}</time>
          </>
        ) : (
          "Reset time not reported."
        )}
      </p>
      {(report.extraUsageState !== null || report.extraUsageResetsAt !== null) && (
        <p>
          Extra usage
          {report.extraUsageState !== null && (
            <>
              :{" "}
              {report.extraUsageState === "reached"
                ? "limit reached"
                : report.extraUsageState === "approaching"
                  ? "approaching its limit"
                  : "within limit"}
            </>
          )}
          .
          {report.extraUsageResetsAt && (
            <>
              {" "}
              Resets <time dateTime={report.extraUsageResetsAt}>{extraResetLabel}</time>.
            </>
          )}
        </p>
      )}
      {reached && (
        <>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!canPrefill}
            onClick={onPrefill}
          >
            New thread on another account
          </Button>
          <p className="text-xs text-muted-foreground">
            {canPrefill
              ? "Ready means signed in, not remaining usage. This Thread keeps its account."
              : "No other confirmed Claude subscription account is currently ready."}
          </p>
        </>
      )}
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
  const navigate = useNavigate();
  const { accountStatuses, loadAccounts } = useEnvironmentStore();
  const agentAccounts = view.status === "ready" ? view.snapshot.agentAccounts : [];
  const hasLimit = conversation.entries.some((entry) => entry.kind === "limit");
  const alternateAccount = agentAccounts.find((account) => {
    const load = accountStatuses[account.id];

    return (
      thread.harnessId === "claude" &&
      account.harnessId === "claude" &&
      account.id !== thread.agentAccountId &&
      !load?.loading &&
      !load?.error &&
      load?.status?.available &&
      load.status.authentication === "ready" &&
      load.status.authKind === "subscription"
    );
  });

  useEffect(() => {
    if (hasLimit) loadAccounts();
  }, [hasLimit, agentAccounts, loadAccounts]);

  const [prompt, setPrompt] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  const mounted = useRef(true);
  const submitting = useRef(false);
  const input = useRef<HTMLTextAreaElement | null>(null);
  const restoreFocus = useRef(false);
  const viewport = useRef<HTMLElement>(null);
  const [following, setFollowing] = useState(true);
  const active = ["preparing", "running", "awaiting-approval"].includes(conversation.status);
  const responseIssue =
    conversation.status === "failed"
      ? "Response failed"
      : conversation.status === "interrupted"
        ? "Response interrupted"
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

  async function send() {
    if (submitting.current || active || conversation.loading || conversation.error) return;
    if (!prompt.trim()) {
      setError("Write a message before sending.");
      input.current?.focus();

      return;
    }

    if (prompt.length > 16384) {
      setError("Shorten your message to 16,384 characters or fewer.");
      input.current?.focus();

      return;
    }

    submitting.current = true;
    setSending(true);
    setError(undefined);

    try {
      await desktop.sendMessage({
        type: "send-message",
        threadId: thread.id,
        prompt,
        repositoryIds: mentionedRepositoryIds(prompt, project.repositories),
      });

      if (mounted.current) setPrompt("");
    } catch (failure) {
      if (mounted.current) setError(userMessage(failure));
    } finally {
      submitting.current = false;

      if (mounted.current) {
        restoreFocus.current = true;
        setSending(false);
      }
    }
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
            entry.kind === "activity" ? (
              entry.tools.length > 0 ? (
                <PrimaryRunActivity key={entry.id} activity={entry} />
              ) : null
            ) : entry.kind === "delegation" ? (
              <DelegatedRun key={entry.id} delegation={entry} />
            ) : entry.kind === "limit" ? (
              <UsageLimitNotice
                key={entry.id}
                limit={entry}
                canPrefill={!!alternateAccount && !connectionLost}
                onPrefill={() => {
                  if (!alternateAccount || connectionLost) return;
                  void navigate({
                    to: "/",
                    search: { projectId: project.id, agentAccountId: alternateAccount.id },
                  });
                }}
              />
            ) : entry.role === "assistant" && !entry.text && active && !entry.complete ? null : (
              <Message
                key={entry.id}
                from={entry.role}
                label={entry.role === "user" ? "You" : (thread.harnessId ?? "Agent")}
              >
                {entry.role === "assistant" ? (
                  <StreamingResponse
                    status={
                      entry.responseError
                        ? "error"
                        : active && !entry.complete
                          ? "streaming"
                          : "complete"
                    }
                    announce={false}
                    showActions={false}
                  >
                    <ResponseMarkdown
                      text={entry.text}
                      streaming={
                        active &&
                        !entry.complete &&
                        !entry.responseError &&
                        !conversation.loading &&
                        !conversation.error
                      }
                    />
                    {!entry.text && (
                      <p className="text-muted-foreground">
                        {active && !entry.complete
                          ? "Waiting for the agent…"
                          : "No response text was returned."}
                      </p>
                    )}
                  </StreamingResponse>
                ) : (
                  <p className="text-sm leading-6 whitespace-pre-wrap break-words">{entry.text}</p>
                )}
              </Message>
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
      </div>
      <div className="mx-auto w-full max-w-3xl shrink-0 pt-0.5">
        <ConversationPrompt
          value={prompt}
          onValueChange={setPrompt}
          repositories={project.repositories}
          onSubmit={() => void send()}
          busy={sending || active || conversation.loading}
          disabled={sending || !!conversation.error}
          error={error}
          inputRef={(element) => {
            input.current = element;
          }}
          submitLabel="Send message"
        >
          {!following && (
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
          )}
        </ConversationPrompt>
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

    try {
      await desktop.respondApproval({
        type: "respond-approval",
        threadId,
        approvalId: approval.approvalId,
        decision,
        answers: approval.questions
          ? Object.fromEntries(
              Object.entries(answers).map(([question, values]) => [question, values.join(", ")]),
            )
          : undefined,
      });
    } catch (failure) {
      if (mounted.current) {
        setBusy(false);
        setError(`${userMessage(failure)} Try the approval again.`);
      }
    }
  }

  // Delegation asks for the task and tools it would grant: both are shown before any decision.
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
