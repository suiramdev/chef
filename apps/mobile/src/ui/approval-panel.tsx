import type { ThreadProjection } from "@chef/client-runtime/thread-projection";
import type { Command } from "@chef/protocol";
import { Option as Maybe, Schema } from "effect";
import { type ComponentRef, type ReactNode, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";

import { themed } from "../lib/theme";
import { useSend } from "../model/remote";
import { Button } from "./controls";
import { Field } from "./field";
import { Icon } from "./icon";
import { Txt } from "./text";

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

function Option({
  label,
  description,
  chosen,
  multiple,
  onPress,
}: {
  readonly label: string;
  readonly description?: string;
  readonly chosen: boolean;
  readonly multiple: boolean;
  readonly onPress: () => void;
}) {
  const styles = useStyles();

  return (
    <Pressable
      accessibilityRole={multiple ? "checkbox" : "radio"}
      accessibilityState={{ checked: chosen }}
      onPress={onPress}
      style={({ pressed }) => [styles.option, (chosen || pressed) && styles.optionChosen]}
    >
      <View
        style={[
          styles.mark,
          multiple && styles.markSquare,
          chosen && (multiple ? styles.markOn : styles.markDot),
        ]}
      >
        {chosen && multiple ? <Icon icon="check" size={13} tone="primaryForeground" /> : null}
      </View>
      <View style={styles.fill}>
        <Txt variant="item">{label}</Txt>
        {description ? (
          <Txt variant="caption" tone="mutedForeground">
            {description}
          </Txt>
        ) : null}
      </View>
    </Pressable>
  );
}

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
  const styles = useStyles();
  const { multiSelect: multiple, options } = question;
  const labels = options.map((option) => option.label);
  const picked = answers.filter((answer) => labels.includes(answer));
  const other = answers.filter((answer) => !labels.includes(answer)).join(", ");
  const [writing, setWriting] = useState(other !== "" || options.length === 0);
  const kept = multiple ? picked : [];

  return (
    <View>
      <Txt variant="title" accessibilityRole="header" style={styles.words}>
        {question.question}
      </Txt>
      {options.map(({ label, description }) => {
        const chosen = answers.includes(label);

        return (
          <Option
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
        <Option
          label="Other"
          chosen={writing}
          multiple={multiple}
          onPress={() => {
            setWriting(!(multiple && writing));
            onAnswer(kept);
          }}
        />
      ) : null}
      {writing ? (
        <View style={styles.other} onLayout={onWriting}>
          <Field
            accessibilityLabel="Other answer"
            placeholder="Your answer"
            autoFocus={options.length > 0 && other === ""}
            value={other}
            onChangeText={(text) => onAnswer(text ? [...kept, text] : kept)}
          />
        </View>
      ) : null}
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
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const [answers, setAnswers] = useState<Answers>({});
  const [step, setStep] = useState(0);
  const [folded, setFolded] = useState(false);
  const [details, setDetails] = useState(false);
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

  const always = asks ? undefined : approval.alwaysAllow;
  const title = asks
    ? `${agent} has ${questions.length > 1 ? `${questions.length} questions` : "a question"}`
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
    };

    await send(command, "thread-ack", { tag: decision === "deny" ? "deny" : scope });
  };

  return (
    <View style={styles.panel}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[title, progress].filter(Boolean).join(", ")}
        accessibilityHint={folded ? "Shows the request" : "Hides the request to read the chat"}
        accessibilityState={{ expanded: !folded }}
        onPress={() => setFolded((hidden) => !hidden)}
        style={styles.head}
      >
        {avatar}
        <Txt
          variant={asks && !folded ? "caption" : "label"}
          tone={asks && !folded ? "mutedForeground" : "foreground"}
          numberOfLines={1}
          style={styles.fill}
        >
          {title}
        </Txt>
        {progress ? (
          <Txt variant="caption" tone="mutedForeground">
            {progress}
          </Txt>
        ) : null}
        <Icon icon={folded ? "chevron-up" : "disclosure"} size={18} tone="mutedForeground" />
      </Pressable>
      {folded ? null : (
        <>
          <ScrollView
            key={step}
            ref={scroller}
            style={{ maxHeight: height * 0.48 }}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            alwaysBounceVertical={false}
          >
            {question ? (
              <Question
                question={question}
                answers={answers[question.question] ?? []}
                onWriting={() => scroller.current?.scrollToEnd({ animated: true })}
                onAnswer={(next) =>
                  setAnswers((current) => ({ ...current, [question.question]: next }))
                }
              />
            ) : (
              <View style={styles.request}>
                <Txt variant="caption" tone="mutedForeground">
                  {input?.description ?? `${agent} is waiting for you`}
                </Txt>
                {approval.reason ? (
                  <View style={styles.reason}>
                    <Icon icon="warning" size={16} tone="removed" />
                    <Txt variant="caption" tone="removed" style={styles.fill}>
                      {approval.reason}
                    </Txt>
                  </View>
                ) : null}
                {target ? (
                  <Txt variant="mono" selectable style={styles.target}>
                    {target}
                  </Txt>
                ) : null}
                {always ? (
                  <Txt variant="caption" tone="mutedForeground">
                    Always allow remembers {always.label.replaceAll("`", "")}.
                  </Txt>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: details }}
                  hitSlop={{ top: 6, bottom: 8 }}
                  onPress={() => setDetails((shown) => !shown)}
                  style={styles.toggle}
                >
                  <Txt variant="label" tone="mutedForeground">
                    Request details
                  </Txt>
                  <Icon
                    icon={details ? "disclosure" : "forward"}
                    size={15}
                    tone="mutedForeground"
                  />
                </Pressable>
                {details ? (
                  <Txt variant="mono" selectable style={styles.target}>
                    {approval.input}
                  </Txt>
                ) : null}
              </View>
            )}
          </ScrollView>
          <View style={styles.actions}>
            <Button
              label="Deny"
              size="compact"
              tone="secondary"
              busy={pending === "deny"}
              disabled={busy}
              onPress={() => void respond("deny")}
            />
            {step > 0 ? (
              <Button
                label="Back"
                size="compact"
                tone="secondary"
                disabled={busy}
                onPress={() => setStep(step - 1)}
              />
            ) : null}
            {always ? (
              <Button
                label="Always allow"
                size="compact"
                tone="secondary"
                busy={pending === "always"}
                disabled={busy}
                onPress={() => void respond("allow", "always")}
              />
            ) : null}
            <Button
              label={
                asks
                  ? last
                    ? questions.length > 1
                      ? "Send answers"
                      : "Send answer"
                    : "Next"
                  : "Allow once"
              }
              size="compact"
              busy={pending === "once"}
              disabled={busy || (question !== undefined && !isAnswered(answers[question.question]))}
              onPress={() => (last ? void respond("allow") : setStep(step + 1))}
              style={styles.main}
            />
          </View>
        </>
      )}
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    fill: { flex: 1, minWidth: 0 },
    panel: { borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.background },
    head: {
      minHeight: 44,
      paddingHorizontal: 16,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    content: { paddingBottom: 8 },
    words: { paddingHorizontal: 16, paddingBottom: 6 },
    request: { paddingHorizontal: 16, gap: 8 },
    reason: { flexDirection: "row", gap: 7 },
    target: {
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderRadius: 10,
      overflow: "hidden",
      backgroundColor: colors.active,
    },
    toggle: { minHeight: 30, flexDirection: "row", alignItems: "center", gap: 4 },
    option: {
      minHeight: 44,
      marginHorizontal: 8,
      paddingVertical: 7,
      paddingHorizontal: 8,
      borderRadius: 12,
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
    },
    optionChosen: { backgroundColor: colors.active },
    other: { paddingHorizontal: 16, paddingTop: 4 },
    mark: {
      width: 20,
      height: 20,
      borderRadius: 10,
      borderWidth: 1.5,
      borderColor: colors.mutedForeground,
      alignItems: "center",
      justifyContent: "center",
    },
    markSquare: { borderRadius: 6 },
    markDot: { borderWidth: 6, borderColor: colors.foreground },
    markOn: { backgroundColor: colors.foreground, borderColor: colors.foreground },
    actions: {
      paddingTop: 6,
      paddingHorizontal: 16,
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
    },
    main: { flexGrow: 1 },
  }),
);
