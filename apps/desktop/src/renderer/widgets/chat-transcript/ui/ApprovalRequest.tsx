import type { ThreadEvent } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import { Checkbox } from "@chef/ui/components/checkbox";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { Input } from "@chef/ui/components/input";
import { RadioGroup, RadioGroupItem } from "@chef/ui/components/radio-group";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Spinner } from "@chef/ui/components/spinner";
import { Elevated } from "@chef/ui/fluid/elevated";
import { IconAgent } from "@pixilui/icons/react/agent";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconFile } from "@pixilui/icons/react/file";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconGuardrail } from "@pixilui/icons/react/guardrail";
import { IconQuestion } from "@pixilui/icons/react/question";
import { IconSearch } from "@pixilui/icons/react/search";
import { IconTerminal } from "@pixilui/icons/react/terminal";
import { IconWarning } from "@pixilui/icons/react/warning";
import { Effect, Option, Schema } from "effect";
import { useEffect, useRef, useState, type ComponentType, type KeyboardEvent } from "react";

import { desktop, userMessage } from "../../../shared/api";

export type ApprovalAsk = Pick<
  Extract<ThreadEvent, { type: "approval-requested" }>,
  "approvalId" | "toolName" | "input" | "questions" | "alwaysAllow" | "reason"
>;

const DelegationInput = Schema.fromJsonString(
  Schema.Struct({ task: Schema.String, tools: Schema.optional(Schema.Array(Schema.String)) }),
);

const ToolInput = Schema.fromJsonString(
  Schema.Struct({
    command: Schema.optional(Schema.String),
    description: Schema.optional(Schema.String),
    file_path: Schema.optional(Schema.String),
    path: Schema.optional(Schema.String),
    url: Schema.optional(Schema.String),
    pattern: Schema.optional(Schema.String),
    query: Schema.optional(Schema.String),
  }),
);

type Icon = ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" }>;

const tools: Array<{ names: string[]; title: string; icon: Icon }> = [
  { names: ["Bash"], title: "Run command", icon: IconTerminal },
  { names: ["Edit", "Write"], title: "Edit file", icon: IconEdit },
  { names: ["Read"], title: "Read file", icon: IconFile },
  { names: ["Grep", "Glob"], title: "Search files", icon: IconSearch },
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

function QuestionOptions({
  id,
  question,
  answers,
  disabled,
  firstRef,
  onAnswer,
}: {
  id: string;
  question: NonNullable<ApprovalAsk["questions"]>[number];
  answers: ReadonlyArray<string>;
  disabled: boolean;
  firstRef(element: HTMLElement | null): void;
  onAnswer(answers: string[]): void;
}) {
  if (question.options.length === 0) return null;

  const rows = question.options.map((option, position) => {
    const labelId = `${id}-${position}`;
    const control = {
      ref: position === 0 ? firstRef : undefined,
      "aria-labelledby": labelId,
      className: "mt-0.5",
    };

    return (
      <label key={option.label} className="flex items-start gap-2 text-sm">
        {question.multiSelect ? (
          <Checkbox
            {...control}
            disabled={disabled}
            checked={answers.includes(option.label)}
            onCheckedChange={(checked) =>
              onAnswer(
                checked
                  ? [...answers, option.label]
                  : answers.filter((answer) => answer !== option.label),
              )
            }
          />
        ) : (
          <RadioGroupItem {...control} value={option.label} />
        )}
        <span id={labelId}>
          {option.label}
          {option.description && (
            <span className="block text-xs text-muted-foreground">{option.description}</span>
          )}
        </span>
      </label>
    );
  });

  if (question.multiSelect) return rows;

  return (
    <RadioGroup
      aria-label={question.question}
      disabled={disabled}
      value={question.options.find((option) => answers.includes(option.label))?.label ?? null}
      onValueChange={(answer: string | null) => {
        if (answer !== null) onAnswer([answer]);
      }}
    >
      {rows}
    </RadioGroup>
  );
}

export function ApprovalRequest({
  missionId,
  threadId,
  approval,
}: {
  missionId: string | null;
  threadId: string;
  approval: ApprovalAsk;
}) {
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [pending, setPending] = useState<"deny" | "once" | "always">();
  const [error, setError] = useState<string>();
  const fields = useRef<Array<HTMLElement | null>>([]);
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
            missionId,
            threadId,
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
  const delegation =
    approval.toolName === "delegate"
      ? Option.getOrUndefined(Schema.decodeUnknownOption(DelegationInput)(approval.input))
      : undefined;

  const toolInput = Option.getOrUndefined(Schema.decodeUnknownOption(ToolInput)(approval.input));
  const known = tools.find((tool) => tool.names.includes(approval.toolName));
  const { title, icon: ToolIcon } = questions.length
    ? { title: "The agent has a question", icon: IconQuestion }
    : delegation
      ? { title: "Approve a delegated mission", icon: IconAgent }
      : (known ?? { title: `Use ${approval.toolName}`, icon: IconGuardrail });

  const target =
    toolInput?.command ??
    toolInput?.file_path ??
    toolInput?.path ??
    toolInput?.url ??
    toolInput?.pattern ??
    toolInput?.query;

  const alwaysAllow = questions.length ? undefined : approval.alwaysAllow;

  return (
    <Elevated
      offset={2}
      render={
        <section
          id={`approval-${approval.approvalId}`}
          tabIndex={-1}
          aria-label="Agent approval"
          aria-busy={busy}
          onKeyDown={onKeyDown}
        />
      }
      className="space-y-3 rounded-2xl p-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <header className="flex items-start gap-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
          <ToolIcon aria-hidden="true" className="size-4" />
        </span>
        <div className="min-w-0 flex-1 pt-px">
          <h2 className="text-sm leading-5 font-semibold">{title}</h2>
          {delegation ? (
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
      {approval.reason && !questions.length && (
        <p className="flex items-start gap-1.5 text-xs leading-5 text-destructive">
          <IconWarning aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          <span>
            <span className="sr-only">Why Chef asks: </span>
            {approval.reason}
          </span>
        </p>
      )}
      {delegation ? (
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
          <QuestionOptions
            id={`question-${approval.approvalId}-${index}`}
            question={question}
            answers={answers[question.question] ?? []}
            disabled={busy}
            firstRef={(element) => {
              if (question.options.length > 0) fields.current[index] = element;
            }}
            onAnswer={(next) =>
              setAnswers((current) => ({ ...current, [question.question]: next }))
            }
          />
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
          <IconForward aria-hidden="true" data-icon="inline-start" />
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
            {pending === "deny" && <Spinner />}Deny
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
            {questions.length ? "Send answers" : "Allow once"}
          </Button>
        </div>
      </footer>
    </Elevated>
  );
}
