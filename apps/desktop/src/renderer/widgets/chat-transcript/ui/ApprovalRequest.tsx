import type { ThreadEvent } from "@chef/domain";
import { Effect, Option, Schema } from "effect";
import { useEffect, useRef, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";
import {
  type ApprovalKind,
  ApprovalQuestionView,
  ApprovalRequestView,
  QuestionChoiceView,
  QuestionOptionView,
} from "./ApprovalRequestView";
import { CredentialForm } from "./CredentialForm";

export type ApprovalAsk = Pick<
  Extract<ThreadEvent, { type: "approval-requested" }>,
  "approvalId" | "toolName" | "input" | "questions" | "credentials" | "alwaysAllow" | "reason"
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

const tools: Array<{ names: string[]; title: string; kind: ApprovalKind }> = [
  { names: ["Bash"], title: "Run command", kind: "command" },
  { names: ["Edit", "Write"], title: "Edit file", kind: "edit" },
  { names: ["Read"], title: "Read file", kind: "read" },
  { names: ["Grep", "Glob"], title: "Search files", kind: "search" },
];

function QuestionOptions({
  id,
  question,
  answers,
  disabled,
  firstRef,
  numbered,
  onAnswer,
}: {
  id: string;
  question: NonNullable<ApprovalAsk["questions"]>[number];
  answers: ReadonlyArray<string>;
  disabled: boolean;
  firstRef(element: HTMLElement | null): void;
  numbered: boolean;
  onAnswer(answers: string[]): void;
}) {
  if (question.options.length === 0) return null;

  const rows = question.options.map((option, position) => (
    <QuestionOptionView
      key={option.label}
      id={`${id}-${position}`}
      label={option.label}
      description={option.description}
      multiple={question.multiSelect}
      checked={answers.includes(option.label)}
      disabled={disabled}
      controlRef={position === 0 ? firstRef : undefined}
      shortcut={numbered && position < 9 ? String(position + 1) : undefined}
      onCheckedChange={(checked) =>
        onAnswer(
          checked
            ? [...answers, option.label]
            : answers.filter((answer) => answer !== option.label),
        )
      }
    />
  ));

  if (question.multiSelect) return rows;

  return (
    <QuestionChoiceView
      question={question.question}
      value={question.options.find((option) => answers.includes(option.label))?.label ?? null}
      disabled={disabled}
      onValueChange={(answer) => onAnswer([answer])}
    >
      {rows}
    </QuestionChoiceView>
  );
}

type ApprovalRequestProps = {
  missionId: string | null;
  threadId: string;
  approval: ApprovalAsk;
  bare?: boolean;
};

export function ApprovalRequest(props: ApprovalRequestProps) {
  const { credentials, approvalId } = props.approval;

  return credentials ? (
    <CredentialForm
      missionId={props.missionId}
      threadId={props.threadId}
      approvalId={approvalId}
      request={credentials}
      bare={props.bare}
    />
  ) : (
    <ActionRequest {...props} />
  );
}

function ActionRequest({ missionId, threadId, approval, bare = false }: ApprovalRequestProps) {
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [pending, setPending] = useState<"deny" | "once" | "always">();
  const [error, setError] = useState<string>();
  const fields = useRef<Array<HTMLElement | null>>([]);
  const errorId = `approval-${approval.approvalId}-error`;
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

  const questions = approval.questions ?? [];
  const delegation =
    approval.toolName === "delegate"
      ? Option.getOrUndefined(Schema.decodeUnknownOption(DelegationInput)(approval.input))
      : undefined;

  const toolInput = Option.getOrUndefined(Schema.decodeUnknownOption(ToolInput)(approval.input));
  const known = tools.find((tool) => tool.names.includes(approval.toolName));
  const { title, kind }: { title: string; kind: ApprovalKind } = questions.length
    ? { title: "The agent has a question", kind: "question" }
    : delegation
      ? { title: "Approve a delegated mission", kind: "mission" }
      : (known ?? { title: `Use ${approval.toolName}`, kind: "tool" });

  const target =
    toolInput?.command ??
    toolInput?.file_path ??
    toolInput?.path ??
    toolInput?.url ??
    toolInput?.pattern ??
    toolInput?.query;

  const alwaysAllow = questions.length ? undefined : approval.alwaysAllow;

  return (
    <ApprovalRequestView
      approvalId={approval.approvalId}
      kind={kind}
      title={title}
      delegatedTools={
        delegation &&
        (delegation.tools
          ? `Tools: ${delegation.tools.join(", ") || "none"}`
          : "Tools: Read, Grep, Glob (read-only, the default)")
      }
      description={
        questions.length
          ? undefined
          : (toolInput?.description ?? (bare ? undefined : known ? approval.toolName : "Tool call"))
      }
      reason={questions.length ? undefined : approval.reason}
      task={delegation?.task}
      target={target}
      input={approval.input}
      alwaysLabel={alwaysAllow?.label}
      answering={questions.length > 0}
      bare={bare}
      pending={pending}
      error={error}
      onAllow={() => void respond("allow")}
      onAlwaysAllow={() => void respond("allow", "always")}
      onDeny={() => void respond("deny")}
    >
      {questions.map((question, index) => (
        <ApprovalQuestionView
          key={`${index}:${question.question}`}
          question={question.question}
          titled={bare && questions.length === 1}
          errorId={error ? errorId : undefined}
          busy={busy}
          otherAnswer={(answers[question.question] ?? [])
            .filter((answer) => !question.options.some((option) => option.label === answer))
            .join(", ")}
          otherRef={(element) => {
            if (question.options.length === 0) fields.current[index] = element;
          }}
          onOtherAnswerChange={(answer) =>
            setAnswers((current) => ({
              ...current,
              [question.question]: answer ? [answer] : [],
            }))
          }
        >
          <QuestionOptions
            id={`question-${approval.approvalId}-${index}`}
            question={question}
            answers={answers[question.question] ?? []}
            disabled={busy}
            numbered={bare && questions.length === 1}
            firstRef={(element) => {
              if (question.options.length > 0) fields.current[index] = element;
            }}
            onAnswer={(next) =>
              setAnswers((current) => ({ ...current, [question.question]: next }))
            }
          />
        </ApprovalQuestionView>
      ))}
    </ApprovalRequestView>
  );
}
