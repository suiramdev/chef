import { agentLine } from "@chef/client-runtime/agent-line";
import type { ThreadProjection } from "@chef/client-runtime/thread-projection";
import type { CredentialAudience, CredentialRequest } from "@chef/domain";
import type { Command } from "@chef/protocol";
import { Option as Maybe, Schema } from "effect";
import { type ComponentRef, type ReactNode, useRef, useState } from "react";
import type { ScrollView } from "react-native";

import { useSend } from "../model/remote";
import {
  ApprovalOptionView,
  ApprovalPanelView,
  CredentialFieldsView,
  CredentialFieldView,
  QuestionView,
  ToolRequestView,
} from "./approval-panel-view";

export type Approval = ThreadProjection["approvals"][number];

const ToolInput = Schema.fromJsonString(
  Schema.Struct({
    command: Schema.optional(Schema.String),
    description: Schema.optional(Schema.String),
    file_path: Schema.optional(Schema.String),
    path: Schema.optional(Schema.String),
    url: Schema.optional(Schema.String),
    pattern: Schema.optional(Schema.String),
    query: Schema.optional(Schema.String),
    task: Schema.optional(Schema.String),
  }),
);

const titles: Readonly<Record<string, string>> = {
  Bash: "Run command",
  Edit: "Edit file",
  Write: "Edit file",
  Read: "Read file",
  Grep: "Search files",
  Glob: "Search files",
  delegate: "Approve a delegated mission",
};

type Answers = Readonly<Record<string, ReadonlyArray<string>>>;

const isAnswered = (answers: ReadonlyArray<string> | undefined) =>
  answers?.some((answer) => answer.trim()) ?? false;

function Question({
  question,
  answers,
  onAnswer,
  onWriting,
}: {
  readonly question: NonNullable<Approval["questions"]>[number];
  readonly answers: ReadonlyArray<string>;
  readonly onAnswer: (answers: ReadonlyArray<string>) => void;
  readonly onWriting: () => void;
}) {
  const { multiSelect: multiple, options } = question;
  const labels = options.map((option) => option.label);
  const picked = answers.filter((answer) => labels.includes(answer));
  const other = answers.filter((answer) => !labels.includes(answer)).join(", ");
  const [writing, setWriting] = useState(other !== "" || options.length === 0);
  const kept = multiple ? picked : [];

  return (
    <QuestionView
      question={question.question}
      other={other}
      writing={writing}
      autoFocus={options.length > 0 && other === ""}
      onOther={(text) => onAnswer(text ? [...kept, text] : kept)}
      onWriting={onWriting}
    >
      {options.map(({ label, description }) => {
        const chosen = answers.includes(label);

        return (
          <ApprovalOptionView
            key={label}
            label={label}
            description={description}
            chosen={chosen}
            multiple={multiple}
            onPress={() => {
              if (!multiple) setWriting(false);
              onAnswer(
                multiple
                  ? chosen
                    ? answers.filter((answer) => answer !== label)
                    : [...answers, label]
                  : [label],
              );
            }}
          />
        );
      })}
      {options.length > 0 ? (
        <ApprovalOptionView
          label="Other"
          chosen={writing}
          multiple={multiple}
          onPress={() => {
            setWriting(!(multiple && writing));
            onAnswer(kept);
          }}
        />
      ) : null}
    </QuestionView>
  );
}

const audiences: ReadonlyArray<{ value: CredentialAudience; label: string }> = [
  { value: "agent", label: "This agent only" },
  { value: "all", label: "All agents" },
];

function CredentialFields({
  request,
  values,
  audience,
  busy,
  onChange,
  onAudience,
}: {
  readonly request: CredentialRequest;
  readonly values: Readonly<Record<string, string>>;
  readonly audience: CredentialAudience;
  readonly busy: boolean;
  readonly onChange: (name: string, value: string) => void;
  readonly onAudience: (audience: CredentialAudience) => void;
}) {
  return (
    <CredentialFieldsView
      reason={request.reason}
      fields={request.fields.map(({ name, label, saved }) => (
        <CredentialFieldView
          key={name}
          label={label}
          saved={saved}
          value={values[name] ?? ""}
          busy={busy}
          onChange={(value) => onChange(name, value)}
        />
      ))}
    >
      {audiences.map(({ value, label }) => (
        <ApprovalOptionView
          key={value}
          label={label}
          chosen={audience === value}
          multiple={false}
          onPress={() => onAudience(value)}
        />
      ))}
    </CredentialFieldsView>
  );
}

export function ApprovalPanel({
  environmentKey,
  missionId,
  threadId,
  approval,
  agent,
  avatar,
  waiting,
}: {
  readonly environmentKey: string;
  readonly missionId: string | null;
  readonly threadId: string;
  readonly approval: Approval;
  readonly agent: string | null;
  readonly avatar: ReactNode;
  readonly waiting: number;
}) {
  const { pending, busy, send } = useSend(environmentKey);
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const [answers, setAnswers] = useState<Answers>({});
  const [values, setValues] = useState<Readonly<Record<string, string>>>({});
  const [audience, setAudience] = useState<CredentialAudience>("agent");
  const [step, setStep] = useState(0);
  const [folded, setFolded] = useState(false);
  const [details, setDetails] = useState(false);
  const { credentials } = approval;
  const questions = approval.questions ?? [];
  const question = questions[step];
  const asks = questions.length > 0;
  const last = step >= questions.length - 1;
  const input = Maybe.getOrUndefined(Schema.decodeUnknownOption(ToolInput)(approval.input));
  const target =
    input?.command ??
    input?.file_path ??
    input?.path ??
    input?.url ??
    input?.pattern ??
    input?.query ??
    input?.task;

  const always = asks || credentials ? undefined : approval.alwaysAllow;
  const unfilled = credentials?.fields.some(({ name }) => !values[name]?.trim()) ?? false;
  const title = credentials
    ? agentLine(agent, `needs ${credentials.fields.length > 1 ? "credentials" : "a credential"}`)
    : asks
      ? agentLine(
          agent,
          `has ${questions.length > 1 ? `${questions.length} questions` : "a question"}`,
        )
      : (titles[approval.toolName] ?? `Use ${approval.toolName}`);

  const progress = [
    questions.length > 1 && !folded ? `${step + 1} of ${questions.length}` : null,
    waiting > 1 ? `${waiting} waiting` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const respond = async (decision: "allow" | "deny", scope: "once" | "always" = "once") => {
    const command: Command = {
      type: "respond-approval",
      missionId,
      threadId,
      approvalId: approval.approvalId,
      decision,
      scope,
      answers: asks
        ? Object.fromEntries(
            Object.entries(answers).map(([asked, values]) => [asked, values.join(", ")]),
          )
        : undefined,
      credentials: credentials && decision === "allow" ? { values, audience } : undefined,
    };

    await send(command, "thread-ack", { tag: decision === "deny" ? "deny" : scope });
  };

  return (
    <ApprovalPanelView
      title={title}
      progress={progress}
      avatar={avatar}
      quiet={asks}
      folded={folded}
      step={step}
      scrollerRef={scroller}
      pending={pending}
      busy={busy}
      incomplete={unfilled || (question !== undefined && !isAnswered(answers[question.question]))}
      confirmLabel={
        credentials
          ? "Save"
          : asks
            ? last
              ? questions.length > 1
                ? "Send answers"
                : "Send answer"
              : "Next"
            : "Allow once"
      }
      onFold={() => setFolded((hidden) => !hidden)}
      onDeny={() => void respond("deny")}
      onBack={step > 0 ? () => setStep(step - 1) : undefined}
      onAlways={always ? () => void respond("allow", "always") : undefined}
      onConfirm={() => (last ? void respond("allow") : setStep(step + 1))}
    >
      {credentials ? (
        <CredentialFields
          request={credentials}
          values={values}
          audience={audience}
          busy={busy}
          onChange={(name, value) => setValues((current) => ({ ...current, [name]: value }))}
          onAudience={setAudience}
        />
      ) : question ? (
        <Question
          question={question}
          answers={answers[question.question] ?? []}
          onWriting={() => scroller.current?.scrollToEnd({ animated: true })}
          onAnswer={(next) => setAnswers((current) => ({ ...current, [question.question]: next }))}
        />
      ) : (
        <ToolRequestView
          description={input?.description ?? agentLine(agent, "is waiting for you")}
          reason={approval.reason}
          target={target}
          always={always?.label.replaceAll("`", "")}
          input={approval.input}
          details={details}
          onDetails={() => setDetails((shown) => !shown)}
        />
      )}
    </ApprovalPanelView>
  );
}
