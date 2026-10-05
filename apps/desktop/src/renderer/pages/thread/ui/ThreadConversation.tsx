import type { ConversationEvent, Project, Session, Thread } from "@chef/domain";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import { Input } from "@chef/ui/components/input";
import { Link } from "@tanstack/react-router";
import { Option, Schema } from "effect";
import { useEffect, useRef, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { ConversationPrompt, mentionedRepositoryIds } from "../../../shared/ui/conversation-prompt";
import {
  Message,
  MessageScroller,
  StreamingResponse,
} from "../../../shared/ui/conversation-transcript";
import { useConversation, type Delegation } from "../model/use-conversation";
import { ThreadChanges } from "./ThreadChanges";
import { ThreadPullRequests } from "./ThreadPullRequests";
import { ThreadTerminals } from "./ThreadTerminal";

type Approval = Extract<ConversationEvent, { type: "approval-requested" }>;

const statusLabels = {
  preparing: "Preparing workspace…",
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

const delegationStatusLabels: Record<Delegation["status"], string> = {
  preparing: "Starting",
  running: "Running",
  "awaiting-approval": "Waiting for your approval",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Stopped",
  interrupted: "Interrupted",
};

/** A child Run the agent delegated through Chef: its task, granted tools, status and output. */
function DelegatedRun({ delegation }: { delegation: Delegation }) {
  return (
    <section
      aria-label="Delegated task"
      className="space-y-2 rounded-xl border border-border bg-card p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Delegated task</h2>
        <Badge variant={delegation.status === "failed" ? "destructive" : "secondary"}>
          {delegationStatusLabels[delegation.status]}
        </Badge>
      </div>
      <p className="text-sm whitespace-pre-wrap break-words">{delegation.task}</p>
      <p className="text-xs text-muted-foreground">{`Tools: ${delegation.tools.join(", ")}`}</p>
      {delegation.text && (
        <StreamingResponse
          text={delegation.text}
          streaming={delegation.status === "running" || delegation.status === "awaiting-approval"}
        />
      )}
      {delegation.statusMessage && (
        <p
          role={delegation.status === "failed" ? "alert" : undefined}
          className="text-sm break-words text-muted-foreground"
        >
          {delegation.statusMessage}
        </p>
      )}
    </section>
  );
}

export function ThreadConversation({
  thread,
  project,
  sessions,
}: {
  thread: Thread;
  project: Project;
  sessions: ReadonlyArray<Session>;
}) {
  const conversation = useConversation(thread.id);
  const [prompt, setPrompt] = useState("");
  const [sending, setSending] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [changesOpen, setChangesOpen] = useState(false);
  const [error, setError] = useState<string>();
  const mounted = useRef(true);
  const submitting = useRef(false);
  const input = useRef<HTMLTextAreaElement | null>(null);
  const restoreFocus = useRef(false);
  const active = ["preparing", "running", "awaiting-approval"].includes(conversation.status);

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

  async function stop() {
    setStopping(true);
    setError(undefined);

    try {
      await desktop.cancelRun(thread.id);
    } catch (failure) {
      if (mounted.current) setError(userMessage(failure));
    } finally {
      if (mounted.current) setStopping(false);
    }
  }

  return (
    <section
      className="mx-auto flex h-full min-h-0 w-full max-w-4xl shrink-0 flex-col px-6 py-4"
      aria-label="Thread conversation"
    >
      <header className="flex flex-wrap items-start justify-between gap-3 border-b pb-3">
        <div className="min-w-0 space-y-1">
          <h1 className="text-lg font-semibold break-words">{thread.name}</h1>
          <p className="text-xs text-muted-foreground">
            <Link
              to="/settings/projects/$projectId"
              params={{ projectId: project.id }}
              className="underline underline-offset-4"
            >
              {project.name}
            </Link>
            {` · ${thread.harnessId} · ${thread.mode === "worktree" ? "New worktree" : "Existing checkout"}`}
          </p>
        </div>
        {active && !conversation.loading && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={stopping}
            onClick={() => void stop()}
          >
            {stopping ? "Stopping agent…" : "Stop agent"}
          </Button>
        )}
      </header>
      {thread.workspaces.length > 0 && (
        <div className="shrink-0 border-b py-3">
          <ThreadPullRequests thread={thread} project={project} />
        </div>
      )}
      <div className="flex min-h-48 flex-1 flex-col">
        <MessageScroller
          busy={
            conversation.loading ||
            conversation.status === "preparing" ||
            conversation.status === "running"
          }
        >
          {conversation.entries.map((entry) =>
            entry.kind === "delegation" ? (
              <DelegatedRun key={entry.id} delegation={entry} />
            ) : (
              <Message
                key={entry.id}
                from={entry.role}
                label={entry.role === "user" ? "You" : (thread.harnessId ?? "Agent")}
              >
                {entry.role === "assistant" ? (
                  <StreamingResponse text={entry.text} streaming={active && !entry.complete} />
                ) : (
                  <p className="text-sm leading-6 whitespace-pre-wrap break-words">{entry.text}</p>
                )}
              </Message>
            ),
          )}
          {conversation.loading && (
            <p role="status" className="text-sm text-muted-foreground">
              Restoring conversation…
            </p>
          )}
          {!conversation.loading && conversation.entries.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No messages yet. Send a message to continue this conversation.
            </p>
          )}
          {conversation.approvals.map((approval) => (
            <ApprovalRequest key={approval.approvalId} threadId={thread.id} approval={approval} />
          ))}
        </MessageScroller>
      </div>
      <div className="shrink-0 space-y-3 border-t pt-3">
        <p role="status" className="text-xs text-muted-foreground">
          {conversation.loading
            ? "Loading conversation history…"
            : statusLabels[conversation.status]}
        </p>
        {conversation.statusMessage && (
          <p
            role={
              conversation.status === "failed" || conversation.status === "interrupted"
                ? "alert"
                : undefined
            }
            className="text-sm break-words"
          >
            {conversation.statusMessage}
            {conversation.status === "failed" || conversation.status === "interrupted"
              ? " Check your harness sign-in and workspace, then send a message to try again."
              : ""}
          </p>
        )}
        {conversation.error && (
          <div className="space-y-2">
            <p role="alert" className="text-sm text-destructive">
              {conversation.error}
            </p>
            <Button type="button" variant="outline" size="sm" onClick={conversation.retry}>
              Retry conversation
            </Button>
          </div>
        )}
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
        />
      </div>
      <details
        open={changesOpen}
        onToggle={(event) => setChangesOpen(event.currentTarget.open)}
        className="shrink-0 space-y-3 border-t pt-3"
      >
        <summary className="cursor-pointer text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring">
          Changes
        </summary>
        {changesOpen && <ThreadChanges thread={thread} project={project} />}
      </details>
      <details
        open={terminalOpen}
        onToggle={(event) => setTerminalOpen(event.currentTarget.open)}
        className="shrink-0 space-y-3 border-t pt-3"
      >
        <summary className="cursor-pointer text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring">
          Terminal
        </summary>
        {terminalOpen && <ThreadTerminals thread={thread} project={project} sessions={sessions} />}
      </details>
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

  return (
    <section
      aria-label="Agent approval"
      className="space-y-3 rounded-xl border border-border bg-card p-4"
    >
      <h2 className="text-sm font-semibold">
        {approval.questions?.length
          ? "The agent has a question"
          : delegation
            ? "Approve a delegated task"
            : "Agent approval required"}
      </h2>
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
        <p className="text-sm break-words">{approval.toolName}</p>
      )}
      <details>
        <summary className="cursor-pointer text-sm focus-visible:outline-2 focus-visible:outline-ring">
          Review request details
        </summary>
        <pre className="mt-2 max-h-64 overflow-auto text-xs whitespace-pre-wrap break-all">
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
      <div className="flex flex-wrap gap-2">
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
