import { IconAgent } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconAgent";
import { IconBubbleQuestion } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBubbleQuestion";
import { IconChevronRightSmall } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronRightSmall";
import { IconConsole } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconConsole";
import { IconFileText } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFileText";
import { IconGlobe } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconGlobe";
import { IconMagnifyingGlass } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconMagnifyingGlass";
import { IconPencilLine } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPencilLine";
import { IconPlan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlan";
import { IconShield } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconShield";
import type { ConversationEvent } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { Input } from "@chef/ui/components/input";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Spinner } from "@chef/ui/components/spinner";
import { Effect, Option, Schema } from "effect";
import { useEffect, useRef, useState, type ComponentType, type KeyboardEvent } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { ResponseMarkdown } from "../../../shared/ui/markdown";

type Approval = Extract<ConversationEvent, { type: "approval-requested" }>;

const DelegationInput = Schema.fromJsonString(
  Schema.Struct({ task: Schema.String, tools: Schema.optional(Schema.Array(Schema.String)) }),
);

const ToolInput = Schema.fromJsonString(
  Schema.Struct({
    command: Schema.optional(Schema.String),
    description: Schema.optional(Schema.String),
    file_path: Schema.optional(Schema.String),
    url: Schema.optional(Schema.String),
    pattern: Schema.optional(Schema.String),
    query: Schema.optional(Schema.String),
  }),
);

type Icon = ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" }>;

const tools: Array<{ names: string[]; title: string; icon: Icon }> = [
  { names: ["Bash", "BashOutput", "KillShell"], title: "Run command", icon: IconConsole },
  {
    names: ["Edit", "MultiEdit", "Write", "NotebookEdit"],
    title: "Edit file",
    icon: IconPencilLine,
  },
  { names: ["Read"], title: "Read file", icon: IconFileText },
  { names: ["Grep", "Glob"], title: "Search files", icon: IconMagnifyingGlass },
  { names: ["WebFetch"], title: "Fetch web page", icon: IconGlobe },
  { names: ["WebSearch"], title: "Search the web", icon: IconGlobe },
];

function LabelText({ text }: { text: string }) {
  return text.split("`").map((part, index) =>
    index % 2 ? (
      <code key={index} className="font-mono text-foreground">
        {part}
      </code>
    ) : (
      part
    ),
  );
}

export function ApprovalRequest({
  threadId,
  conversationId,
  approval,
}: {
  threadId: string;
  conversationId: string;
  approval: Approval;
}) {
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [pending, setPending] = useState<"deny" | "once" | "always">();
  const [error, setError] = useState<string>();
  const fields = useRef<Array<HTMLInputElement | null>>([]);
  const errorId = `approval-${approval.approvalId}-error`;
  const rememberId = `approval-${approval.approvalId}-remember`;
  const mounted = useRef(true);
  const busy = pending !== undefined;
  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  async function respond(decision: "allow" | "deny", scope: "once" | "always" = "once") {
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

    setPending(decision === "deny" ? "deny" : scope);
    setError(undefined);

    await Effect.runPromise(
      Effect.tryPromise({
        try: () =>
          desktop.respondApproval({
            type: "respond-approval",
            threadId,
            conversationId,
            approvalId: approval.approvalId,
            decision,
            scope,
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
        Effect.catch((failure) =>
          Effect.sync(() => {
            if (mounted.current) {
              setPending(undefined);
              setError(`${userMessage(failure)} Try the approval again.`);
            }
          }),
        ),
      ),
    );
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.target !== event.currentTarget || event.nativeEvent.isComposing) return;
    if (event.key === "Enter" && !event.shiftKey && !event.metaKey && !event.ctrlKey) {
      event.preventDefault();
      void respond("allow");
    } else if (event.key === "Escape") {
      event.preventDefault();
      void respond("deny");
    }
  }

  const questions = approval.questions ?? [];
  const plan = approval.plan;
  const delegation =
    approval.toolName === "mcp__chef__delegate"
      ? Option.getOrUndefined(Schema.decodeUnknownOption(DelegationInput)(approval.input))
      : undefined;

  const toolInput = Option.getOrUndefined(Schema.decodeUnknownOption(ToolInput)(approval.input));
  const known = tools.find((tool) => tool.names.includes(approval.toolName));
  const { title, icon: ToolIcon } = questions.length
    ? { title: "The agent has a question", icon: IconBubbleQuestion }
    : plan !== undefined
      ? { title: "Review the plan", icon: IconPlan }
      : delegation
        ? { title: "Approve a delegated task", icon: IconAgent }
        : (known ?? { title: `Use ${approval.toolName}`, icon: IconShield });

  const target =
    toolInput?.command ??
    toolInput?.file_path ??
    toolInput?.url ??
    toolInput?.pattern ??
    toolInput?.query;

  const alwaysAllow = questions.length ? undefined : approval.alwaysAllow;

  return (
    <section
      id={`approval-${approval.approvalId}`}
      tabIndex={-1}
      aria-label="Agent approval"
      aria-busy={busy}
      onKeyDown={onKeyDown}
      className="space-y-3 rounded-2xl bg-card p-3 shadow-md ring-1 ring-foreground/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <header className="flex items-start gap-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
          <ToolIcon aria-hidden="true" className="size-4" />
        </span>
        <div className="min-w-0 flex-1 pt-px">
          <h2 className="text-sm leading-5 font-semibold">{title}</h2>
          {plan !== undefined ? (
            <p className="text-xs leading-5 text-muted-foreground">
              Approve to turn off plan mode and let the agent carry it out.
            </p>
          ) : delegation ? (
            <p className="text-xs leading-5 text-muted-foreground">
              {delegation.tools
                ? `Tools: ${delegation.tools.join(", ") || "none"}`
                : "Tools: Read, Grep, Glob (read-only, the default)"}
            </p>
          ) : (
            !questions.length && (
              <p className="text-xs leading-5 break-words text-muted-foreground">
                {toolInput?.description ?? (known ? approval.toolName : "Tool call")}
              </p>
            )
          )}
        </div>
      </header>
      {plan !== undefined ? (
        <div className="overflow-hidden rounded-sm bg-muted">
          <ScrollArea
            className="flex max-h-96 flex-col"
            viewportProps={{ role: "region", "aria-label": "Proposed plan" }}
          >
            <div className="px-3 py-2 text-sm">
              {plan.trim() ? (
                <ResponseMarkdown text={plan} />
              ) : (
                <p className="text-muted-foreground">
                  The agent didn't include the plan text. Check Request details before approving.
                </p>
              )}
            </div>
          </ScrollArea>
        </div>
      ) : delegation ? (
        <p className="rounded-sm bg-muted px-2.5 py-2 text-sm leading-6 whitespace-pre-wrap break-words">
          {delegation.task}
        </p>
      ) : (
        target && (
          <div className="overflow-hidden rounded-sm bg-muted">
            <ScrollArea className="flex max-h-40 flex-col">
              <pre className="px-2.5 py-2 font-mono text-xs leading-5 whitespace-pre-wrap break-all">
                {target}
              </pre>
            </ScrollArea>
          </div>
        )
      )}
      {questions.map((question, index) => (
        <fieldset
          key={`${index}:${question.question}`}
          disabled={busy}
          className="space-y-2"
          aria-describedby={error ? errorId : undefined}
        >
          <legend className="mb-2 text-sm font-medium">{question.question}</legend>
          {question.options.map((option) => (
            <label key={option.label} className="flex items-start gap-2 text-sm">
              <input
                type={question.multiSelect ? "checkbox" : "radio"}
                name={`question-${approval.approvalId}-${index}`}
                value={option.label}
                className="mt-1"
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
          <label className="block space-y-1 text-sm">
            <span className="text-xs text-muted-foreground">Other answer</span>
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
      <Collapsible>
        <CollapsibleTrigger
          render={<Button type="button" variant="ghost" size="xs" className="-ml-1.5" />}
        >
          <IconChevronRightSmall
            aria-hidden="true"
            data-icon="inline-start"
            className="transition-transform duration-150 ease-out in-data-panel-open:rotate-90 motion-reduce:transition-none"
          />
          Request details
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="mt-1.5 overflow-hidden rounded-sm bg-muted">
            <ScrollArea className="flex max-h-64 flex-col">
              <pre className="px-2.5 py-2 font-mono text-xs leading-5 whitespace-pre-wrap break-words">
                {approval.input}
              </pre>
            </ScrollArea>
          </div>
        </CollapsibleContent>
      </Collapsible>
      {error && (
        <p id={errorId} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <footer className="flex flex-wrap items-center gap-2">
        {alwaysAllow && (
          <p id={rememberId} className="min-w-0 flex-1 text-xs leading-5 text-muted-foreground">
            Always allow remembers <LabelText text={alwaysAllow.label} />
          </p>
        )}
        <div className="ml-auto flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => void respond("deny")}
          >
            {pending === "deny" && <Spinner />}
            {plan !== undefined ? "Keep planning" : "Deny"}
          </Button>
          {alwaysAllow && (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              aria-describedby={rememberId}
              onClick={() => void respond("allow", "always")}
            >
              {pending === "always" && <Spinner />}Always allow
            </Button>
          )}
          <Button type="button" disabled={busy} onClick={() => void respond("allow")}>
            {pending === "once" && <Spinner />}
            {questions.length ? "Send answers" : plan !== undefined ? "Approve plan" : "Allow once"}
          </Button>
        </div>
      </footer>
    </section>
  );
}
