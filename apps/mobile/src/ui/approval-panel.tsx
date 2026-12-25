import type { ThreadProjection } from "@chef/client-runtime/thread-projection";
import type { Command } from "@chef/protocol";
import { Option, Schema } from "effect";
import { type ReactNode, useState } from "react";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";

import { themed } from "../lib/theme";
import { useSend } from "../model/remote";
import { Button } from "./controls";
import { Field } from "./field";
import { Icon } from "./icon";
import { Txt } from "./text";
import { toastError } from "./toast";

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

function Question({
  question,
  answers,
  onAnswer,
}: {
  readonly question: NonNullable<Approval["questions"]>[number];
  readonly answers: ReadonlyArray<string>;
  readonly onAnswer: (answers: ReadonlyArray<string>) => void;
}) {
  const styles = useStyles();
  const labels = question.options.map((option) => option.label);
  const other = answers.filter((answer) => !labels.includes(answer)).join(", ");

  return (
    <View style={styles.question}>
      <Txt variant="title">{question.question}</Txt>
      {question.options.map((option) => {
        const chosen = answers.includes(option.label);

        return (
          <Pressable
            key={option.label}
            accessibilityRole={question.multiSelect ? "checkbox" : "radio"}
            accessibilityState={{ checked: chosen }}
            onPress={() =>
              onAnswer(
                question.multiSelect
                  ? chosen
                    ? answers.filter((answer) => answer !== option.label)
                    : [...answers, option.label]
                  : [option.label],
              )
            }
            style={[styles.option, chosen && styles.optionChosen]}
          >
            <View
              style={[
                styles.mark,
                question.multiSelect && styles.markSquare,
                chosen && (question.multiSelect ? styles.markOn : styles.markDot),
              ]}
            >
              {chosen && question.multiSelect ? (
                <Icon icon="check" size={14} tone="primaryForeground" />
              ) : null}
            </View>
            <View style={styles.fill}>
              <Txt variant="item">{option.label}</Txt>
              {option.description ? (
                <Txt variant="caption" tone="mutedForeground">
                  {option.description}
                </Txt>
              ) : null}
            </View>
          </Pressable>
        );
      })}
      <Field
        placeholder="Other answer"
        value={other}
        onChangeText={(text) => onAnswer(text ? [text] : [])}
      />
    </View>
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
  readonly agent: string;
  readonly avatar: ReactNode;
  readonly waiting: number;
}) {
  const styles = useStyles();
  const { height } = useWindowDimensions();
  const { pending, busy, send } = useSend(environmentKey);
  const [answers, setAnswers] = useState<Answers>({});
  const [details, setDetails] = useState(false);
  const questions = approval.questions ?? [];
  const asks = questions.length > 0;
  const input = Option.getOrUndefined(Schema.decodeUnknownOption(ToolInput)(approval.input));
  const target =
    input?.command ??
    input?.file_path ??
    input?.path ??
    input?.url ??
    input?.pattern ??
    input?.query ??
    input?.task;

  const always = asks ? undefined : approval.alwaysAllow;

  const respond = async (decision: "allow" | "deny", scope: "once" | "always" = "once") => {
    const missing = questions.some(
      ({ question }) => !answers[question]?.some((answer) => answer.trim()),
    );

    if (decision === "allow" && missing) {
      toastError("Answer each question before continuing, or deny this request.");

      return;
    }

    const command: Command = {
      type: "respond-approval",
      missionId,
      threadId,
      approvalId: approval.approvalId,
      decision,
      scope,
      answers: asks
        ? Object.fromEntries(
            Object.entries(answers).map(([question, values]) => [question, values.join(", ")]),
          )
        : undefined,
    };

    await send(command, "thread-ack", { tag: decision === "deny" ? "deny" : scope });
  };

  return (
    <View style={styles.panel}>
      <ScrollView
        style={{ maxHeight: height * 0.52 }}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        alwaysBounceVertical={false}
      >
        <View style={styles.head}>
          {avatar}
          <View style={styles.fill}>
            <Txt
              variant={asks ? "caption" : "title"}
              tone={asks ? "mutedForeground" : "foreground"}
            >
              {asks
                ? `${agent} has a question`
                : (titles[approval.toolName] ?? `Use ${approval.toolName}`)}
            </Txt>
            {asks ? null : (
              <Txt variant="caption" tone="mutedForeground">
                {input?.description ?? `${agent} is waiting for you`}
              </Txt>
            )}
          </View>
          {waiting > 1 ? (
            <Txt variant="caption" tone="mutedForeground">
              1 of {waiting}
            </Txt>
          ) : null}
        </View>
        {approval.reason && !asks ? (
          <View style={styles.reason}>
            <Icon icon="warning" size={16} tone="removed" />
            <Txt variant="caption" tone="removed" style={styles.fill}>
              {approval.reason}
            </Txt>
          </View>
        ) : null}
        {target && !asks ? (
          <Txt variant="mono" selectable style={styles.target}>
            {target}
          </Txt>
        ) : null}
        {questions.map((question) => (
          <Question
            key={question.question}
            question={question}
            answers={answers[question.question] ?? []}
            onAnswer={(next) =>
              setAnswers((current) => ({ ...current, [question.question]: next }))
            }
          />
        ))}
        {asks ? null : (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: details }}
            hitSlop={10}
            onPress={() => setDetails((open) => !open)}
            style={styles.toggle}
          >
            <Txt variant="label">Request details</Txt>
            <Icon icon={details ? "disclosure" : "forward"} size={15} />
          </Pressable>
        )}
        {details ? (
          <Txt variant="mono" selectable style={styles.target}>
            {approval.input}
          </Txt>
        ) : null}
        {always ? (
          <Txt variant="caption" tone="mutedForeground">
            Always allow remembers {always.label.replaceAll("`", "")}.
          </Txt>
        ) : null}
      </ScrollView>
      <View style={styles.actions}>
        <Button
          label={asks ? (questions.length > 1 ? "Send answers" : "Send answer") : "Allow once"}
          busy={pending === "once"}
          disabled={busy}
          onPress={() => void respond("allow")}
        />
        <View style={styles.pair}>
          <Button
            label="Deny"
            tone="secondary"
            busy={pending === "deny"}
            disabled={busy}
            onPress={() => void respond("deny")}
            style={styles.fill}
          />
          {always ? (
            <Button
              label="Always allow"
              tone="secondary"
              busy={pending === "always"}
              disabled={busy}
              onPress={() => void respond("allow", "always")}
              style={styles.fill}
            />
          ) : null}
        </View>
      </View>
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    fill: { flex: 1, minWidth: 0 },
    panel: { borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.background },
    content: { padding: 16, gap: 12 },
    head: { flexDirection: "row", alignItems: "center", gap: 10 },
    reason: { flexDirection: "row", gap: 7 },
    target: { padding: 12, borderRadius: 12, overflow: "hidden", backgroundColor: colors.active },
    toggle: { flexDirection: "row", alignItems: "center", gap: 4 },
    question: { gap: 10 },
    option: {
      flexDirection: "row",
      gap: 12,
      paddingVertical: 12,
      paddingHorizontal: 14,
      borderRadius: 14,
      borderWidth: 1.5,
      borderColor: colors.border,
      backgroundColor: colors.card,
    },
    optionChosen: { borderColor: colors.foreground },
    mark: {
      width: 20,
      height: 20,
      marginTop: 1,
      borderRadius: 10,
      borderWidth: 1.5,
      borderColor: colors.mutedForeground,
      alignItems: "center",
      justifyContent: "center",
    },
    markSquare: { borderRadius: 6 },
    markDot: { borderWidth: 6, borderColor: colors.foreground },
    markOn: { backgroundColor: colors.foreground, borderColor: colors.foreground },
    actions: { paddingHorizontal: 16, gap: 10 },
    pair: { flexDirection: "row", gap: 10 },
  }),
);
